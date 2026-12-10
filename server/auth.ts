// Sign-in and staff accounts, shared by the Worker and the Vite dev server, stored in Supabase.
// The owner signs in with ADMIN_EMAIL / ADMIN_PASSWORD (Worker secrets, or .env in dev) and
// creates manager and salesperson accounts from Settings → People. A manager adds and runs their own
// salespeople (managerId), granting only campaigns the manager can see.
//
//   POST /api/auth/login     {email, password}   sets the session cookie
//   POST /api/auth/logout
//   GET  /api/auth/me                            the signed-in user, or 401
//   POST /api/auth/password  {current, next}     change your own password
//   GET  /api/users                              owner: full list; manager: the salespeople they may change, in full; others: names and roles only
//   POST /api/users                              owner: create; manager: create a salesperson under them
//   PATCH  /api/users/:id                        owner, or a manager for a salesperson under them or under no manager
//   DELETE /api/users/:id                        same as PATCH

import { EMAIL_ERROR, PHONE_ERROR, validEmail, validPhone } from './valid.ts'

export type Role = 'owner' | 'manager' | 'sales' | 'bdm'

/** The few key-value calls used; server/supabase.ts implements them on the public.kv table. */
export type Store = {
  get(key: string, type: 'json'): Promise<any>
  put(key: string, value: string, opts?: { expirationTtl?: number }): Promise<void>
  delete(key: string): Promise<void>
}

export type AuthEnv = { store: Store; ADMIN_EMAIL?: string; ADMIN_PASSWORD?: string; ADMIN_NAME?: string; PASSWORD_KEY?: string }

type Account = {
  id: string
  name: string
  email: string
  phone: string
  /** 'owner' here is a second owner account, alongside the ADMIN_EMAIL one. */
  role: 'owner' | 'manager' | 'sales' | 'bdm'
  /** Meta campaign ids this account may see (server/scope.ts). Missing on accounts made before this field. */
  campaigns?: string[]
  /** Salespeople only: the manager they report to, who may add, edit and switch off their account. */
  managerId?: string
  /** Salespeople shared by more than one manager: the other managers' ids. They see and run this salesperson too. */
  alsoManagers?: string[]
  active: boolean
  /** Ask for a new password at the next sign-in (set on create and on an owner reset). */
  mustChange: boolean
  salt: string
  hash: string
  /** The password, AES-GCM sealed with PASSWORD_KEY, so the owner and managers can look it up. Missing on passwords set before. */
  enc?: string
  /** Bumped on a password change or reset: older sessions stop working. */
  ver: number
  createdAt: string
  lastLogin: string | null
}

/** What the browser gets: never the salt or hash. */
export type PublicUser = Omit<Account, 'salt' | 'hash' | 'enc' | 'ver' | 'role'> & {
  role: Role
  /** Managers: their salespeople's names, which scope what they see (server/crm.ts, 'Their team'). */
  team?: string[]
}

const SESSION_DAYS = 30
const MAX_FAILS = 8
const COOKIE = 'sid'

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } })

const hex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('')
const randomHex = (bytes: number) => hex(crypto.getRandomValues(new Uint8Array(bytes)))

/** PBKDF2-SHA256. 100k rounds is the most Cloudflare Workers allow. */
async function hashPassword(password: string, salt: string) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: 100_000 },
    key,
    256,
  )
  return hex(bits)
}

/** Compares without leaking where the strings first differ. */
function same(a: string, b: string) {
  let diff = a.length ^ b.length
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0)
  return diff === 0
}

/** AES-GCM key from the PASSWORD_KEY secret (any string: it is hashed to 256 bits). */
const aesKey = async (secret: string) =>
  crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret)), 'AES-GCM', false, ['encrypt', 'decrypt'])
const unhex = (s: string) => new Uint8Array((s.match(/../g) ?? []).map((x) => parseInt(x, 16)))
/** "iv:ciphertext" in hex, or undefined with no PASSWORD_KEY set. */
export async function seal(secret: string | undefined, password: string) {
  if (!secret) return undefined
  const iv = crypto.getRandomValues(new Uint8Array(12))
  return `${hex(iv)}:${hex(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(secret), new TextEncoder().encode(password)))}`
}
export async function unseal(secret: string, enc: string) {
  const [iv, ct] = enc.split(':')
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unhex(iv) }, await aesKey(secret), unhex(ct)))
}

const strip = ({ salt: _s, hash: _h, enc: _e, ver: _v, ...u }: Account): PublicUser => u
/** The signed-in view of an account: a manager also carries the names of the salespeople under them. */
const withTeam = (a: Account, all: Account[]): PublicUser =>
  a.role === 'manager' ? { ...strip(a), team: all.filter((x) => x.role === 'sales' && reportsTo(x, a.id)).map((x) => x.name) } : strip(a)
/** Does this salesperson report to that manager, as their main manager or one of the others? */
const reportsTo = (a: Account, managerId: string) => a.managerId === managerId || !!a.alsoManagers?.includes(managerId)
const ownerUser = (env: AuthEnv): PublicUser => ({
  id: 'owner',
  name: env.ADMIN_NAME || 'Owner',
  email: (env.ADMIN_EMAIL ?? '').toLowerCase(),
  phone: '',
  role: 'owner',
  active: true,
  mustChange: false,
  createdAt: '',
  lastLogin: null,
})

// ponytail: every account in one key, read-modify-write. Fine for a team of tens edited by one owner;
// move to D1 if several people edit accounts at once.
export const loadAccounts = async (s: Store): Promise<Account[]> => (await s.get('users', 'json')) ?? []
const saveAccounts = (s: Store, a: Account[]) => s.put('users', JSON.stringify(a))

const cookieOf = (req: Request) =>
  req.headers
    .get('Cookie')
    ?.split(/;\s*/)
    .find((c) => c.startsWith(COOKIE + '='))
    ?.slice(COOKIE.length + 1)

const setCookie = (req: Request, token: string, maxAge: number) => {
  // Secure everywhere but plain-http localhost, where browsers would drop it.
  const secure = new URL(req.url).protocol === 'https:' ? '; Secure' : ''
  return `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`
}

/** The signed-in user for this request, or null. Switched-off accounts and reset passwords end their sessions. */
export async function sessionUser(req: Request, env: AuthEnv): Promise<PublicUser | null> {
  const token = cookieOf(req)
  if (!token || !/^[0-9a-f]{64}$/.test(token)) return null
  const s: { uid: string; ver: number } | null = await env.store.get(`session:${token}`, 'json')
  if (!s) return null
  if (s.uid === 'owner') return env.ADMIN_EMAIL && env.ADMIN_PASSWORD ? ownerUser(env) : null
  const all = await loadAccounts(env.store)
  const a = all.find((x) => x.id === s.uid)
  return a && a.active && a.ver === s.ver ? withTeam(a, all) : null
}

async function startSession(req: Request, env: AuthEnv, uid: string, ver: number, user: PublicUser) {
  const token = randomHex(32)
  await env.store.put(`session:${token}`, JSON.stringify({ uid, ver }), { expirationTtl: SESSION_DAYS * 86400 })
  return json(200, { user }, { 'Set-Cookie': setCookie(req, token, SESSION_DAYS * 86400) })
}


async function body(req: Request): Promise<Record<string, unknown>> {
  try {
    const b = await req.json()
    return b && typeof b === 'object' ? (b as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
const ids = (v: unknown) => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && /^\d+$/.test(x)))] : [])

/** Handles /api/auth/* and /api/users*. Returns null for any other path. */
export async function handleAuth(req: Request, env: AuthEnv): Promise<Response | null> {
  const { pathname } = new URL(req.url)
  if (!pathname.startsWith('/api/auth/') && !pathname.startsWith('/api/users')) return null
  const { store } = env

  if (pathname === '/api/auth/login' && req.method === 'POST') {
    const b = await body(req)
    const email = str(b.email).toLowerCase()
    const password = typeof b.password === 'string' ? b.password : ''
    if (!env.ADMIN_EMAIL || !env.ADMIN_PASSWORD)
      return json(503, { error: 'Sign-in is not set up yet: ADMIN_EMAIL and ADMIN_PASSWORD are missing on the server.' })
    // Slow down password guessing: after MAX_FAILS wrong tries an email is locked for 15 minutes.
    const failKey = `fail:${email}`
    const fails: number = (await store.get(failKey, 'json')) ?? 0
    if (fails >= MAX_FAILS) return json(429, { error: 'Too many wrong tries. Wait 15 minutes and try again.' })
    const wrong = async () => {
      await store.put(failKey, String(fails + 1), { expirationTtl: 900 })
      return json(401, { error: 'Wrong email or password.' })
    }

    if (same(email, env.ADMIN_EMAIL.toLowerCase())) {
      if (!same(password, env.ADMIN_PASSWORD)) return wrong()
      await store.delete(failKey)
      return startSession(req, env, 'owner', 0, ownerUser(env))
    }
    const accounts = await loadAccounts(store)
    const a = accounts.find((x) => x.email === email)
    if (!a || !same(await hashPassword(password, a.salt), a.hash)) return wrong()
    if (!a.active) return json(403, { error: 'This account is switched off. Ask the owner to turn it back on.' })
    await store.delete(failKey)
    a.lastLogin = new Date().toISOString()
    await saveAccounts(store, accounts)
    return startSession(req, env, a.id, a.ver, withTeam(a, accounts))
  }

  if (pathname === '/api/auth/logout' && req.method === 'POST') {
    const token = cookieOf(req)
    if (token) await store.delete(`session:${token}`)
    return json(200, { ok: true }, { 'Set-Cookie': setCookie(req, '', 0) })
  }

  const me = await sessionUser(req, env)
  if (!me) return json(401, { error: 'Please sign in.' })

  if (pathname === '/api/auth/me') return json(200, { user: me })

  if (pathname === '/api/auth/password' && req.method === 'POST') {
    if (me.id === 'owner') return json(400, { error: 'The owner password is the ADMIN_PASSWORD secret on the server.' })
    const b = await body(req)
    const next = typeof b.next === 'string' ? b.next : ''
    if (next.length < 8) return json(400, { error: 'Use at least 8 characters.' })
    const accounts = await loadAccounts(store)
    const a = accounts.find((x) => x.id === me.id)!
    if (!same(await hashPassword(typeof b.current === 'string' ? b.current : '', a.salt), a.hash))
      return json(401, { error: 'Your current password is wrong.' })
    a.salt = randomHex(16)
    a.hash = await hashPassword(next, a.salt)
    a.enc = await seal(env.PASSWORD_KEY, next)
    a.mustChange = false
    a.ver++
    await saveAccounts(store, accounts)
    // The bump ended this session too: start a fresh one so they stay signed in.
    return startSession(req, env, a.id, a.ver, withTeam(a, accounts))
  }

  // ---- /api/users ----
  const accounts = await loadAccounts(store)
  const isOwner = me.role === 'owner'
  /**
   * Accounts this user may see in full and change: every one for the owner; for a manager, salespeople under them
   * and salespeople under no manager (editing one does not move it under them).
   */
  const runs = (a: Account) => isOwner || (me.role === 'manager' && a.role === 'sales' && (!a.managerId || reportsTo(a, me.id)))
  if (pathname === '/api/users' && req.method === 'GET') {
    // Everyone else needs names to assign leads and tasks, nothing more.
    const users: unknown[] = accounts.filter((a) => runs(a) || a.active).map((a) => (runs(a) ? strip(a) : { id: a.id, name: a.name, role: a.role, active: a.active }))
    // The ADMIN_EMAIL owner is not an account: list it for everyone else too, by name and role.
    if (me.id !== 'owner') users.unshift({ id: 'owner', name: env.ADMIN_NAME || 'Owner', role: 'owner', active: true })
    return json(200, { users })
  }
  if (!isOwner && me.role !== 'manager') return json(403, { error: 'Only the owner or a manager can change accounts.' })
  // A manager grants only campaigns they can see themselves.
  const grantable = (v: unknown) => (isOwner ? ids(v) : ids(v).filter((c) => me.campaigns?.includes(c)))
  const managerOf = (v: unknown) => accounts.find((m) => m.id === v && m.role === 'manager')?.id
  /** The other managers a salesperson reports to: real managers only, never the main one. */
  const others = (v: unknown, main?: string) => (Array.isArray(v) ? [...new Set(v.map(managerOf).filter((x): x is string => !!x && x !== main))] : [])

  if (pathname === '/api/users' && req.method === 'POST') {
    const b = await body(req)
    const name = str(b.name)
    const email = str(b.email).toLowerCase()
    const password = typeof b.password === 'string' ? b.password : ''
    const role = b.role === 'manager' || b.role === 'sales' || b.role === 'bdm' || (isOwner && b.role === 'owner') ? (b.role as Account['role']) : null
    if (!name) return json(400, { error: 'Enter a name.' })
    if (!validEmail(email)) return json(400, { error: EMAIL_ERROR })
    if (str(b.phone) && !validPhone(str(b.phone))) return json(400, { error: PHONE_ERROR })
    if (!role) return json(400, { error: 'Pick Owner, Manager, Salesperson or BDM.' })
    if (!isOwner && role !== 'sales') return json(403, { error: 'Managers can add salespeople only.' })
    if (password.length < 8) return json(400, { error: 'Password needs at least 8 characters.' })
    if (email === env.ADMIN_EMAIL?.toLowerCase() || accounts.some((a) => a.email === email))
      return json(409, { error: 'Someone already uses this email.' })
    const salt = randomHex(16)
    const a: Account = {
      id: randomHex(8),
      name,
      email,
      phone: str(b.phone),
      role,
      campaigns: grantable(b.campaigns),
      managerId: role !== 'sales' ? undefined : isOwner ? managerOf(b.managerId) : me.id,
      alsoManagers: role === 'sales' && isOwner && managerOf(b.managerId) ? others(b.alsoManagers, managerOf(b.managerId)) : undefined,
      active: b.active !== false,
      mustChange: b.mustChange !== false,
      salt,
      hash: await hashPassword(password, salt),
      enc: await seal(env.PASSWORD_KEY, password),
      ver: 1,
      createdAt: new Date().toISOString(),
      lastLogin: null,
    }
    await saveAccounts(store, [...accounts, a])
    return json(201, { user: strip(a) })
  }

  // View a password: the owner any account's; a manager their own and their salespeople's.
  const pwOf = pathname.match(/^\/api\/users\/([0-9a-f]+)\/password$/)?.[1]
  if (pwOf && req.method === 'GET') {
    const t = accounts.find((x) => x.id === pwOf)
    if (!t || !(runs(t) || t.id === me.id)) return json(404, { error: 'No such account.' })
    if (!env.PASSWORD_KEY) return json(503, { error: 'Viewing passwords is not set up: PASSWORD_KEY is missing on the server.' })
    if (!t.enc) return json(404, { error: 'This password was set before passwords could be viewed. Reset it to see it.' })
    try {
      return json(200, { password: await unseal(env.PASSWORD_KEY, t.enc) })
    } catch {
      return json(500, { error: 'This password cannot be read: PASSWORD_KEY changed since it was set. Reset it.' })
    }
  }

  const id = pathname.match(/^\/api\/users\/([0-9a-f]+)$/)?.[1]
  const a = id ? accounts.find((x) => x.id === id) : undefined
  if (!a) return json(404, { error: 'No such account.' })
  if (!runs(a)) return json(403, { error: 'You can change only your own salespeople.' })

  if (req.method === 'PATCH') {
    const b = await body(req)
    if ('name' in b) {
      if (!str(b.name)) return json(400, { error: 'Enter a name.' })
      a.name = str(b.name)
    }
    if ('phone' in b) {
      if (str(b.phone) && !validPhone(str(b.phone))) return json(400, { error: PHONE_ERROR })
      a.phone = str(b.phone)
    }
    if (isOwner && (b.role === 'owner' || b.role === 'manager' || b.role === 'sales' || b.role === 'bdm')) a.role = b.role
    if (isOwner && 'managerId' in b) a.managerId = managerOf(b.managerId)
    if (isOwner && ('alsoManagers' in b || 'managerId' in b)) a.alsoManagers = a.managerId ? others(b.alsoManagers ?? a.alsoManagers, a.managerId) : []
    if (a.role !== 'sales') delete a.managerId
    if (a.role !== 'sales' || !a.alsoManagers?.length) delete a.alsoManagers
    // A manager's edit keeps any campaigns the owner granted that the manager cannot see.
    if ('campaigns' in b) a.campaigns = [...(isOwner ? [] : (a.campaigns ?? []).filter((c) => !me.campaigns?.includes(c))), ...grantable(b.campaigns)]
    if (typeof b.mustChange === 'boolean') a.mustChange = b.mustChange
    if (typeof b.active === 'boolean') a.active = b.active
    if (typeof b.password === 'string' && b.password) {
      if (b.password.length < 8) return json(400, { error: 'Password needs at least 8 characters.' })
      a.salt = randomHex(16)
      a.hash = await hashPassword(b.password, a.salt)
      a.enc = await seal(env.PASSWORD_KEY, b.password)
      a.ver++
    }
    await saveAccounts(store, accounts)
    return json(200, { user: strip(a) })
  }

  if (req.method === 'DELETE') {
    await saveAccounts(store, accounts.filter((x) => x.id !== a.id))
    return json(200, { ok: true })
  }

  return json(405, { error: 'Method not allowed.' })
}
