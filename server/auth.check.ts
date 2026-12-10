// Run: node --experimental-strip-types server/auth.check.ts
// Who may add and change accounts: the owner anyone; a manager only salespeople under them,
// with campaigns the manager can see.
import assert from 'node:assert/strict'
import { handleAuth, type AuthEnv } from './auth.ts'

const kv = new Map<string, string>()
const env: AuthEnv = {
  ADMIN_EMAIL: 'owner@x.in',
  ADMIN_PASSWORD: 'owner-pass',
  PASSWORD_KEY: 'test-key',
  store: {
    get: async (k) => (kv.has(k) ? JSON.parse(kv.get(k)!) : null),
    put: async (k, v) => void kv.set(k, v),
    delete: async (k) => void kv.delete(k),
  },
}

const call = async (cookie: string, method: string, path: string, body?: unknown) => {
  const r = (await handleAuth(new Request(`http://localhost${path}`, { method, headers: { Cookie: cookie }, body: body && JSON.stringify(body) }), env))!
  return { status: r.status, body: await r.json(), cookie: (r.headers.get('Set-Cookie') ?? '').split(';')[0] }
}
const login = async (email: string, password: string) => (await call('', 'POST', '/api/auth/login', { email, password })).cookie
const person = (name: string, role: string, campaigns: string[] = [], extra = {}) =>
  ({ name, email: `${name.toLowerCase()}@x.in`, role, campaigns, password: 'password1', mustChange: false, ...extra })

const owner = await login('owner@x.in', 'owner-pass')
const mgr = (await call(owner, 'POST', '/api/users', person('Mira', 'manager', ['1', '2']))).body.user
const other = (await call(owner, 'POST', '/api/users', person('Omar', 'manager', ['3']))).body.user
const m = await login('mira@x.in', 'password1')

// A manager adds a salesperson under them, with only campaigns they see themselves.
const priya = await call(m, 'POST', '/api/users', person('Priya', 'sales', ['1', '3']))
assert.equal(priya.status, 201)
assert.equal(priya.body.user.managerId, mgr.id)
assert.deepEqual(priya.body.user.campaigns, ['1'])
assert.equal((await call(m, 'POST', '/api/users', person('Max', 'manager'))).status, 403)
assert.equal((await call(m, 'POST', '/api/users', person('Bea', 'bdm'))).status, 403)

// The owner can put a salesperson under a manager, or under none.
const sam = (await call(owner, 'POST', '/api/users', person('Sam', 'sales', ['3'], { managerId: other.id }))).body.user
assert.equal(sam.managerId, other.id)
assert.equal((await call(owner, 'POST', '/api/users', person('Zed', 'sales', [], { managerId: 'nobody' }))).body.user.managerId, undefined)

// A manager edits, switches off and resets only their own; cannot change role or move them to another manager.
const p = priya.body.user.id
assert.equal((await call(m, 'PATCH', `/api/users/${p}`, { role: 'manager', managerId: other.id, active: false })).status, 200)
const after = (await call(owner, 'GET', '/api/users')).body.users.find((u: { id: string }) => u.id === p)
assert.deepEqual([after.role, after.managerId, after.active], ['sales', mgr.id, false])
assert.equal((await call(m, 'PATCH', `/api/users/${sam.id}`, { active: false })).status, 403)
assert.equal((await call(m, 'PATCH', `/api/users/${other.id}`, { active: false })).status, 403)
assert.equal((await call(m, 'DELETE', `/api/users/${sam.id}`)).status, 403)

// A salesperson under no manager (such as one the owner added earlier) is editable by any manager, and stays unassigned.
const zed = (await call(owner, 'GET', '/api/users')).body.users.find((u: { name: string }) => u.name === 'Zed')
assert.equal((await call(m, 'PATCH', `/api/users/${zed.id}`, { phone: '+91 1' })).status, 400)
const z = await call(m, 'PATCH', `/api/users/${zed.id}`, { name: 'Zed Shah', phone: '+91 98250 12345' })
assert.deepEqual([z.status, z.body.user.name, z.body.user.managerId], [200, 'Zed Shah', undefined])

// A manager's campaign edit keeps what the owner granted beyond the manager's own.
await call(owner, 'PATCH', `/api/users/${p}`, { campaigns: ['1', '3'] })
assert.deepEqual((await call(m, 'PATCH', `/api/users/${p}`, { campaigns: ['2'] })).body.user.campaigns, ['3', '2'])

// A manager sees their own salespeople in full (switched off too), everyone else by name only.
const seen = (await call(m, 'GET', '/api/users')).body.users as { id: string; email?: string }[]
assert.ok(seen.find((u) => u.id === p)?.email)
assert.equal(seen.find((u) => u.id === sam.id)?.email, undefined)

// Salespeople change nothing; the manager can delete their own.
const s = await login('sam@x.in', 'password1')
assert.equal((await call(s, 'POST', '/api/users', person('Kid', 'sales'))).status, 403)
assert.equal((await call(m, 'DELETE', `/api/users/${p}`)).status, 200)

// A salesperson shared by two managers is in both teams, and either manager may run them.
const jay = (await call(owner, 'POST', '/api/users', person('Jay', 'sales', [], { managerId: mgr.id, alsoManagers: [other.id, mgr.id, 'nobody'] }))).body.user
assert.deepEqual(jay.alsoManagers, [other.id])
const o = await login('omar@x.in', 'password1')
assert.ok((await call(o, 'GET', '/api/auth/me')).body.user.team.includes('Jay'))
assert.ok((await call(m, 'GET', '/api/auth/me')).body.user.team.includes('Jay'))
assert.equal((await call(o, 'PATCH', `/api/users/${jay.id}`, { phone: '9825012345' })).status, 200)
// Taking the main manager away clears the others too.
assert.equal((await call(owner, 'PATCH', `/api/users/${jay.id}`, { managerId: '' })).body.user.alsoManagers, undefined)

// Passwords can be looked up: the owner any, a manager their own and their salespeople's, nobody else's.
assert.equal((await call(owner, 'GET', `/api/users/${jay.id}/password`)).body.password, 'password1')
assert.equal((await call(m, 'GET', `/api/users/${mgr.id}/password`)).body.password, 'password1')
assert.equal((await call(m, 'GET', `/api/users/${sam.id}/password`)).status, 404)
assert.equal((await call(m, 'GET', `/api/users/${other.id}/password`)).status, 404)
assert.equal((await call(s, 'GET', `/api/users/${sam.id}/password`)).status, 403)
await call(owner, 'PATCH', `/api/users/${jay.id}`, { password: 'newpass99' })
assert.equal((await call(owner, 'GET', `/api/users/${jay.id}/password`)).body.password, 'newpass99')
assert.equal((await call(owner, 'GET', '/api/users')).body.users.find((u: { id: string }) => u.id === jay.id).enc, undefined)

console.log('auth.check: all passed')
