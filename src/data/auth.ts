// Sign-in and staff accounts: the browser side of server/auth.ts.
import { MEMBERS, SALESPEOPLE } from './store'
import type { Role } from './types'

export type User = {
  id: string
  name: string
  email: string
  phone: string
  role: Role
  /** Meta campaign ids this person may see. Sent to the owner, and to a manager for their own salespeople. */
  campaigns?: string[]
  /** Salespeople: the manager they report to. Sent to the owner and to that manager only. */
  managerId?: string
  /** Salespeople shared by more than one manager: the other managers' ids. */
  alsoManagers?: string[]
  /** Managers, on their own session: the names of their salespeople. */
  team?: string[]
  active: boolean
  mustChange: boolean
  createdAt: string
  lastLogin: string | null
}

/** The signed-in user. main.tsx sets it before the app renders, so pages can read SESSION.user!. */
export const SESSION: { user: User | null } = { user: null }

async function call<T = any>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  })
  const out = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(out.error || `Server error (HTTP ${res.status})`)
  return out
}

export const fetchMe = (): Promise<User | null> =>
  fetch('/api/auth/me').then((r) => (r.ok ? r.json().then((b) => b.user) : null))
export const login = (email: string, password: string) => call('/api/auth/login', 'POST', { email, password })
export const logout = () => call('/api/auth/logout', 'POST').finally(() => location.reload())
export const changePassword = (current: string, next: string) => call('/api/auth/password', 'POST', { current, next })

export const listUsers = () => call<{ users: User[] }>('/api/users').then((b) => b.users)
export type UserInput = { name: string; email: string; phone: string; role: Role; campaigns: string[]; managerId?: string; alsoManagers?: string[]; password: string; active: boolean; mustChange: boolean }
export const createUser = (u: UserInput) => call<{ user: User }>('/api/users', 'POST', u).then((b) => b.user)
export const updateUser = (id: string, patch: Partial<UserInput>) =>
  call<{ user: User }>(`/api/users/${id}`, 'PATCH', patch).then((b) => b.user)
/** A staff password, for the owner (anyone) or a manager (self and their salespeople). Only passwords set since PASSWORD_KEY. */
export const viewPassword = (id: string) => call<{ password: string }>(`/api/users/${id}/password`).then((b) => b.password)
export const deleteUser = (id: string) => call(`/api/users/${id}`, 'DELETE')

const ROLE_NAME = { owner: 'Owner', manager: 'Manager', sales: 'Salesperson', bdm: 'BDM' } as const
export const roleName = (r: Role) => ROLE_NAME[r]

/**
 * Put the staff list into MEMBERS and SALESPEOPLE, which the assign-to dropdowns read. A salesperson's team is
 * their manager's name. A manager's SALESPEOPLE are their own team only.
 */
export function setMembers(users: { id?: string; name: string; role: Role; active: boolean; email?: string; managerId?: string; alsoManagers?: string[] }[]) {
  const nameOf = (id?: string) => users.find((m) => m.id === id && m.role === 'manager')?.name
  // A salesperson shared by several managers gets all their names: "Hardik, Priya".
  const teamOf = (u: { managerId?: string; alsoManagers?: string[] }) => [u.managerId, ...(u.alsoManagers ?? [])].map(nameOf).filter(Boolean).join(', ') || '—'
  MEMBERS.splice(0, MEMBERS.length, ...users.map((u) => ({ name: u.name, role: ROLE_NAME[u.role], team: u.role === 'sales' ? teamOf(u) : '—', email: u.email ?? '', active: u.active })))
  const me = SESSION.user
  const mine = (u: { name: string }) => me?.role !== 'manager' || !me.team || me.team.includes(u.name)
  SALESPEOPLE.splice(0, SALESPEOPLE.length, ...users.filter((u) => u.role === 'sales' && u.active && mine(u)).map((u) => u.name))
}

/** A temporary password: one of each kind up front so it passes any rule. Changed at first sign-in. */
export function strongPassword(length = 12) {
  const sets = ['ABCDEFGHJKLMNPQRSTUVWXYZ', 'abcdefghijkmnopqrstuvwxyz', '23456789', '@#$%&*']
  const all = sets.join('')
  const pick = (s: string) => s[crypto.getRandomValues(new Uint32Array(1))[0] % s.length]
  return [...sets.map(pick), ...Array.from({ length: length - sets.length }, () => pick(all))].join('')
}
