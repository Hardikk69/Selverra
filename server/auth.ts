// Sign-in and staff accounts, shared by the Worker (KV) and the Vite dev server (a JSON file).
// The owner signs in with ADMIN_EMAIL / ADMIN_PASSWORD (Worker secrets, or .env in dev) and
// creates manager and salesperson accounts from Settings → People.
//
//   POST /api/auth/login     {email, password}   sets the session cookie
//   POST /api/auth/logout
//   GET  /api/auth/me                            the signed-in user, or 401
//   POST /api/auth/password  {current, next}     change your own password
//   GET  /api/users                              owner: full list; others: names and roles only
//   POST /api/users                              owner: create
//   PATCH  /api/users/:id                        owner: edit, switch off, reset password
//   DELETE /api/users/:id                        owner: delete

export type Role = 'owner' | 'manager' | 'sales'

/** The few KV calls used; the dev server passes a file-backed stand-in. */
export type Store = {
  get(key: string, type: 'json'): Promise<any>
  put(key: string, value: string, opts?: { expirationTtl?: number }): Promise<void>
  delete(key: string): Promise<void>
}

export type AuthEnv = { store: Store; ADMIN_EMAIL?: string; ADMIN_PASSWORD?: string; ADMIN_NAME?: string }

type Account = {
  id: string
  name: string
  email: string
  phone: string
  role: 'manager' | 'sales'
  /** Meta campaign ids this account may see (server/scope.ts). Missing on accounts made before this field. */
  campaigns?: string[]
  active: boolean
  /** Ask for a new password at the next sign-in (set on create and on an owner reset). */
  mustChange: boolean
  salt: string
  hash: string
  /** Bumped on a password change or reset: older sessions stop working. */
  ver: number
  createdAt: string
  lastLogin: string | null
}

/** What the browser gets: never the salt or hash. */
export type PublicUser = Omit<Account, 'salt' | 'hash' | 'ver' | 'role'> & { role: Role }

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

const strip = ({ salt: _s, hash: _h, ver: _v, ...u }: Account): PublicUser => u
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

// ponytail: every account in one KV key, read-modify-write. Fine for a team of tens edited by one owner;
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
  const a = (await loadAccounts(env.store)).find((x) => x.id === s.uid)
  return a && a.active && a.ver === s.ver ? strip(a) : null
}

async function startSession(req: Request, env: AuthEnv, uid: string, ver: number, user: PublicUser) {
  const token = randomHex(32)
  await env.store.put(`session:${token}`, JSON.stringify({ uid, ver }), { expirationTtl: SESSION_DAYS * 86400 })
  return json(200, { user }, { 'Set-Cookie': setCookie(req, token, SESSION_DAYS * 86400) })
}

const validEmail = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)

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
    return startSession(req, env, a.id, a.ver, strip(a))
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
    if (me.role === 'owner') return json(400, { error: 'The owner password is the ADMIN_PASSWORD secret on the server.' })
    const b = await body(req)
    const next = typeof b.next === 'string' ? b.next : ''
    if (next.length < 8) return json(400, { error: 'Use at least 8 characters.' })
    const accounts = await loadAccounts(store)
    const a = accounts.find((x) => x.id === me.id)!
    if (!same(await hashPassword(typeof b.current === 'string' ? b.current : '', a.salt), a.hash))
      return json(401, { error: 'Your current password is wrong.' })
    a.salt = randomHex(16)
    a.hash = await hashPassword(next, a.salt)
    a.mustChange = false
    a.ver++
    await saveAccounts(store, accounts)
    // The bump ended this session too: start a fresh one so they stay signed in.
    return startSession(req, env, a.id, a.ver, strip(a))
  }

  // ---- /api/users ----
  const accounts = await loadAccounts(store)
  if (pathname === '/api/users' && req.method === 'GET') {
    if (me.role === 'owner') return json(200, { users: accounts.map(strip) })
    // Managers and salespeople need names to assign leads and tasks, nothing more.
    return json(200, { users: accounts.filter((a) => a.active).map(({ id, name, role, active }) => ({ id, name, role, active })) })
  }
  if (me.role !== 'owner') return json(403, { error: 'Only the owner can change accounts.' })

  if (pathname === '/api/users' && req.method === 'POST') {
    const b = await body(req)
    const name = str(b.name)
    const email = str(b.email).toLowerCase()
    const password = typeof b.password === 'string' ? b.password : ''
    const role = b.role === 'manager' ? 'manager' : b.role === 'sales' ? 'sales' : null
    if (!name) return json(400, { error: 'Enter a name.' })
    if (!validEmail(email)) return json(400, { error: 'Enter a valid email address.' })
    if (!role) return json(400, { error: 'Pick Manager or Salesperson.' })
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
      campaigns: ids(b.campaigns),
      active: b.active !== false,
      mustChange: b.mustChange !== false,
      salt,
      hash: await hashPassword(password, salt),
      ver: 1,
      createdAt: new Date().toISOString(),
      lastLogin: null,
    }
    await saveAccounts(store, [...accounts, a])
    return json(201, { user: strip(a) })
  }

  const id = pathname.match(/^\/api\/users\/([0-9a-f]+)$/)?.[1]
  const a = id ? accounts.find((x) => x.id === id) : undefined
  if (!a) return json(404, { error: 'No such account.' })

  if (req.method === 'PATCH') {
    const b = await body(req)
    if ('name' in b) {
      if (!str(b.name)) return json(400, { error: 'Enter a name.' })
      a.name = str(b.name)
    }
    if ('phone' in b) a.phone = str(b.phone)
    if (b.role === 'manager' || b.role === 'sales') a.role = b.role
    if ('campaigns' in b) a.campaigns = ids(b.campaigns)
    if (typeof b.mustChange === 'boolean') a.mustChange = b.mustChange
    if (typeof b.active === 'boolean') a.active = b.active
    if (typeof b.password === 'string' && b.password) {
      if (b.password.length < 8) return json(400, { error: 'Password needs at least 8 characters.' })
      a.salt = randomHex(16)
      a.hash = await hashPassword(b.password, a.salt)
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
