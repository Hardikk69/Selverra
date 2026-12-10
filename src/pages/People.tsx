// Settings → People: the owner creates manager and salesperson accounts (email + password),
// edits them, resets passwords and switches accounts off. A manager does the same for salespeople under them.
import { useEffect, useState, type FormEvent } from 'react'
import { ChevronDown } from 'lucide-react'
import { Modal } from '../components/LeadIO'
import { Avatar, Card, Pill, Toast } from '../components/ui'
import {
  createUser,
  deleteUser,
  listUsers,
  roleName,
  SESSION,
  setMembers,
  strongPassword,
  updateUser,
  viewPassword,
  type User,
  type UserInput,
} from '../data/auth'
import { avatar } from '../data/types'

const INPUT = 'min-h-10 w-full rounded-[10px] border border-[#DCD5D1] bg-surface px-2.5 text-[13px] text-ink'
const LABEL = 'flex flex-col gap-1 text-xs font-medium text-ink-mute'
const BTN = 'min-h-10 cursor-pointer rounded-[10px] border border-[#DCD5D1] bg-surface px-3.5 text-[13px] font-semibold text-ink-soft'
const PRIMARY = 'min-h-10 cursor-pointer rounded-[10px] border-0 bg-rail px-4 text-[13px] font-semibold text-white disabled:cursor-wait disabled:opacity-60'

const ROLE_PILL = { owner: 'bg-[#F3E8FF] text-[#6B21A8]', manager: 'bg-[#E6F3FA] text-[#0B5A80]', sales: 'bg-[#EDE8E5] text-[#4A4340]', bdm: 'bg-[#FEF3C7] text-[#7A4A06]' } as const

const ago = (iso: string | null) => {
  if (!iso) return 'Never'
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000)
  if (m < 2) return 'Just now'
  if (m < 60) return `${m} min ago`
  if (m < 1440) return `${Math.round(m / 60)} h ago`
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
}


/** The message to send a new person: where to go and how to sign in. */
const loginText = (email: string, password: string) =>
  `Your Selverra CRM login\nLink: ${location.origin}\nEmail: ${email}\nTemporary password: ${password}\nYou will choose your own password when you first sign in.`

export default function People() {
  const me = SESSION.user!
  const isOwner = me.role === 'owner'
  const canAdd = isOwner || me.role === 'manager'
  /**
   * Accounts this user may change: all for the owner; for a manager, salespeople under them or under no manager.
   * The server sends a manager the email of exactly those accounts.
   */
  const runs = (u: User) => u.id !== 'owner' && (isOwner || (me.role === 'manager' && u.role === 'sales' && !!u.email))
  const [users, setUsers] = useState<User[] | null>(null)
  const [error, setError] = useState('')
  const [q, setQ] = useState('')
  const [editing, setEditing] = useState<User | 'new' | null>(null)
  const [shared, setShared] = useState<{ email: string; password: string } | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const [closed, setClosed] = useState<Set<string>>(new Set())
  const toggleGroup = (k: string) => setClosed((c) => (c.has(k) ? (c.delete(k), new Set(c)) : new Set(c).add(k)))

  const load = () =>
    listUsers().then(
      (u) => {
        setUsers(u)
        setMembers(u)
      },
      (e: Error) => setError(e.message),
    )
  useEffect(() => void load(), [])

  const toggle = async (u: User) => {
    if (u.active && !confirm(`Switch off ${u.name}? They are signed out at once and cannot sign in until you switch them back on. Their leads stay as they are.`)) return
    await updateUser(u.id, { active: !u.active }).then(
      () => setToast(u.active ? `${u.name} is switched off.` : `${u.name} can sign in again.`),
      (e: Error) => setToast(e.message),
    )
    void load()
  }
  const remove = async (u: User) => {
    if (!confirm(`Delete ${u.name}'s account for good? Leads and tasks keep their name. To pause access instead, use Switch off.`)) return
    await deleteUser(u.id).then(
      () => setToast(`${u.name}'s account is deleted.`),
      (e: Error) => setToast(e.message),
    )
    void load()
  }

  if (error) return <Card className="text-[13px] text-bad">Could not load people: {error}</Card>
  if (!users) return <Card className="text-[13px] text-ink-mute">Loading people…</Card>

  const needle = q.trim().toLowerCase()
  const hit = (u: Pick<User, 'name' | 'email' | 'phone'>) => !needle || `${u.name} ${u.email ?? ''} ${u.phone ?? ''}`.toLowerCase().includes(needle)
  const count = (r: User['role']) => users.filter((u) => u.role === r && u.active).length
  const off = users.filter((u) => !u.active).length
  const owners = users.filter((u) => u.role === 'owner' && hit(u))

  // Everyone in one view, grouped: each manager with their salespeople, then BDMs, then salespeople with no manager.
  const mgrs = users.filter((u) => u.role === 'manager')
  const ids = new Set(mgrs.map((m) => m.id))
  type Group = { key: string; title: string; sub: string; head?: User; people: User[] }
  const groups = ([
    ...mgrs.map((m) => {
      const team = users.filter((u) => u.role === 'sales' && (u.managerId === m.id || !!u.alsoManagers?.includes(m.id)))
      return { key: m.id, title: m.id === me.id ? `${m.name} (you)` : m.name, sub: `Manager · ${team.length} ${team.length === 1 ? 'salesperson' : 'salespeople'}`, head: m, people: team }
    }),
    { key: 'bdm', title: 'BDMs', sub: 'HNI and Ultra HNI leads, plus events', people: users.filter((u) => u.role === 'bdm') },
    {
      key: 'none',
      title: 'Salespeople with no manager',
      sub: isOwner ? 'The owner runs them. Edit one to give them a manager.' : 'Not in any manager\'s team yet',
      people: users.filter((u) => u.role === 'sales' && !(u.managerId && ids.has(u.managerId))),
    },
  ] as Group[])
    .map((g) => ({ ...g, people: g.people.filter((u) => hit(u) || (!!g.head && hit(g.head))) }))
    .filter((g) => (g.head ? hit(g.head) || g.people.length : g.people.length))

  const cols = canAdd ? 5 : 4
  const row = (u: User, lead = false) => (
    <tr key={u.id} className={`border-t border-line-soft ${u.active ? '' : 'opacity-60'} ${lead ? 'bg-[#FBF9F8]' : ''}`}>
      <td className={`py-3 pr-3 ${lead ? 'pl-5' : 'pl-11'}`}>
        <Person u={u} />
      </td>
      <td className="px-3 py-3">
        <Pill tone={ROLE_PILL[u.role]}>{roleName(u.role)}</Pill>
      </td>
      <td className="px-3 py-3">
        <span className="flex flex-wrap items-center gap-1.5">
          <Pill tone={u.active ? 'bg-[#E7F5EC] text-[#1E6B3A]' : 'bg-[#EFEEED] text-[#52504D]'}>{u.active ? 'Active' : 'Switched off'}</Pill>
          {u.active && u.mustChange ? <Pill tone="bg-[#FEF3C7] text-[#92400E]">Not signed in yet</Pill> : null}
        </span>
      </td>
      <td className="px-3 py-3 text-ink-soft">{ago(u.lastLogin)}</td>
      {canAdd ? (
        <td className="px-5 py-3">
          {runs(u) ? (
            <span className="flex justify-end gap-1.5">
              <button type="button" className={`${BTN} min-h-8 px-2.5 text-xs`} onClick={() => setEditing(u)}>
                Edit
              </button>
              <button type="button" className={`${BTN} min-h-8 px-2.5 text-xs`} onClick={() => toggle(u)}>
                {u.active ? 'Switch off' : 'Switch on'}
              </button>
              <button type="button" aria-label={`Delete ${u.name}`} className={`${BTN} min-h-8 px-2.5 text-xs hover:border-bad hover:text-bad`} onClick={() => remove(u)}>
                Delete
              </button>
            </span>
          ) : null}
        </td>
      ) : null}
    </tr>
  )

  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {(
          [
            ['Owners', count('owner') + (me.id === 'owner' ? 1 : 0), ROLE_PILL.owner],
            ['Managers', count('manager'), ROLE_PILL.manager],
            ['Salespeople', count('sales'), ROLE_PILL.sales],
            ['BDMs', count('bdm'), ROLE_PILL.bdm],
          ] as const
        ).map(([label, n, tone]) => (
          <Card key={label} className="flex items-center justify-between gap-3">
            <span className="flex flex-col gap-1">
              <span className="text-xs font-medium text-ink-mute">{label}</span>
              <span className="text-2xl font-bold tabular-nums">{n}</span>
            </span>
            <span aria-hidden="true" className={`h-9 w-9 rounded-full ${tone}`} />
          </Card>
        ))}
      </div>

      <Card className="p-0!">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line-soft px-5 py-4">
          <span className="flex flex-wrap items-center gap-3">
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              aria-label="Search people"
              placeholder="Search name, email or phone"
              className={`${INPUT} max-w-[280px]`}
            />
            {off ? <span className="text-xs text-ink-mute">{off} switched off</span> : null}
          </span>
          {canAdd ? (
            <button type="button" className={PRIMARY} onClick={() => setEditing('new')}>
              {isOwner ? '+ Add person' : '+ Add salesperson'}
            </button>
          ) : (
            <span className="text-xs text-ink-mute">Only the owner or a manager can add or change accounts.</span>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] border-collapse text-[13px]">
            <thead>
              <tr className="bg-[#FAF8F7] text-left text-ink-mute">
                <th scope="col" className="px-5 py-2.5 font-medium">Person</th>
                <th scope="col" className="px-3 py-2.5 font-medium">Role</th>
                <th scope="col" className="px-3 py-2.5 font-medium">Status</th>
                <th scope="col" className="px-3 py-2.5 font-medium">Last sign-in</th>
                {canAdd ? <th scope="col" className="px-5 py-2.5 text-right font-medium">Actions</th> : null}
              </tr>
            </thead>
            {/* Owners: the server's ADMIN_EMAIL account (shown to itself), then owner accounts added here. */}
            {(me.id === 'owner' && hit(me)) || owners.length ? (
              <tbody>
                <GroupHead title="Owners" sub="See everything, set access" cols={cols} />
                {me.id === 'owner' && hit(me) ? (
                  <tr key="admin" className="border-t border-line-soft bg-[#FBF9F8]">
                    <td className="px-5 py-3">
                      <Person u={me} />
                    </td>
                    <td className="px-3 py-3">
                      <Pill tone={ROLE_PILL.owner}>Owner</Pill>
                    </td>
                    <td className="px-3 py-3">
                      <Pill tone="bg-[#E7F5EC] text-[#1E6B3A]">Active</Pill>
                    </td>
                    <td className="px-3 py-3 text-ink-soft">—</td>
                    {canAdd ? <td className="px-5 py-3 text-right text-xs text-ink-mute">Set on the server</td> : null}
                  </tr>
                ) : null}
                {owners.map((u) => row(u, true))}
              </tbody>
            ) : null}
            {groups.map((g) => (
              <tbody key={g.key}>
                <GroupHead title={g.title} sub={g.sub} cols={cols} open={!closed.has(g.key)} onToggle={() => toggleGroup(g.key)} />
                {g.head ? row(g.head, true) : null}
                {closed.has(g.key) ? null : g.people.map((u) => row(u))}
                {g.head && !g.people.length ? (
                  <tr className="border-t border-line-soft">
                    <td colSpan={cols} className="py-3 pl-11 text-xs text-ink-mute">
                      No salespeople in this team yet.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            ))}
            {users.length === 0 ? (
              <tbody>
                <tr>
                  <td colSpan={cols} className="px-5 py-8 text-center text-ink-mute">
                    No managers or salespeople yet. {canAdd ? 'Add the first one with the button above.' : ''}
                  </td>
                </tr>
              </tbody>
            ) : null}
          </table>
        </div>
      </Card>

      {editing ? (
        <PersonDialog
          user={editing === 'new' ? null : editing}
          managers={isOwner ? users.filter((u) => u.role === 'manager') : null}
          onClose={() => setEditing(null)}
          onSaved={(email, password, msg) => {
            setEditing(null)
            void load()
            if (password) setShared({ email, password })
            else setToast(msg)
          }}
        />
      ) : null}

      {shared ? <ShareDialog {...shared} onClose={() => setShared(null)} /> : null}
      {toast ? <Toast text={toast} onDismiss={() => setToast(null)} /> : null}
    </>
  )
}

/** A team's heading row inside the people table. */
function GroupHead({ title, sub, cols, open, onToggle }: { title: string; sub: string; cols: number; open?: boolean; onToggle?: () => void }) {
  const text = (
    <>
      <span className="text-[13px] font-semibold text-ink">{title}</span>
      <span className="ml-2 text-xs font-normal text-ink-mute">{sub}</span>
    </>
  )
  return (
    <tr className="border-t-2 border-line">
      <th scope="rowgroup" colSpan={cols} className="bg-surface px-5 pt-4 pb-2 text-left">
        {onToggle ? (
          <button type="button" aria-expanded={open} onClick={onToggle} className="flex cursor-pointer items-center gap-1.5 border-0 bg-transparent p-0 text-left">
            <ChevronDown aria-hidden="true" size={16} className={`text-ink-mute transition-transform ${open ? '' : '-rotate-90'}`} />
            {text}
          </button>
        ) : (
          text
        )}
      </th>
    </tr>
  )
}

function Person({ u }: { u: Pick<User, 'name' | 'email' | 'phone'> }) {
  const [initials, bg] = avatar(u.name)
  return (
    <span className="flex items-center gap-2.5">
      <Avatar initials={initials} bg={bg} />
      <span className="flex min-w-0 flex-col">
        <span className="font-semibold text-ink">{u.name}</span>
        {u.email ? <span className="text-xs text-ink-mute">{u.email}</span> : null}
        {u.phone ? <span className="text-xs text-ink-mute">{u.phone}</span> : null}
      </span>
    </span>
  )
}

/** Add or edit one account. A password set here is shown once afterwards, to send to the person. */
function PersonDialog({
  user,
  managers,
  onClose,
  onSaved,
}: {
  user: User | null
  /** The owner's pick of managers for "Reports to"; null for a manager, who adds salespeople under themselves. */
  managers: User[] | null
  onClose: () => void
  onSaved: (email: string, password: string, message: string) => void
}) {
  const [v, setV] = useState<UserInput>(() =>
    user
      ? { name: user.name, email: user.email, phone: user.phone, role: user.role, campaigns: user.campaigns ?? [], managerId: user.managerId ?? '', alsoManagers: user.alsoManagers ?? [], password: '', active: user.active, mustChange: user.mustChange }
      : { name: '', email: '', phone: '', role: 'sales', campaigns: [], managerId: '', alsoManagers: [], password: strongPassword(), active: true, mustChange: true },
  )
  const [show, setShow] = useState(!user)
  // The saved password, looked up when Show is pressed on an existing account with nothing typed.
  const [current, setCurrent] = useState<{ text: string; ok: boolean } | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const set = <K extends keyof UserInput>(k: K, x: UserInput[K]) => setV((p) => ({ ...p, [k]: x }))

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!user && v.password.length < 8) return setError('Password needs at least 8 characters.')
    setBusy(true)
    setError('')
    try {
      if (user) {
        const { email: _e, password, ...rest } = v
        // A reset password is temporary too: ask them to choose their own at the next sign-in.
        await updateUser(user.id, password ? { ...rest, password, mustChange: true } : rest)
        onSaved(user.email, password, `${v.name} is saved.`)
      } else {
        await createUser({ ...v, email: v.email.trim().toLowerCase() })
        onSaved(v.email.trim().toLowerCase(), v.password, '')
      }
    } catch (err) {
      setError((err as Error).message)
      setBusy(false)
    }
  }

  return (
    <Modal title={user ? `Edit ${user.name}` : managers ? 'Add a person' : 'Add a salesperson'} onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        {managers ? (
          <div role="radiogroup" aria-label="Role" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {(
              [
                ['owner', 'Owner', 'Sees everything and sets access, like you'],
                ['manager', 'Manager', 'Runs the sales team, assigns leads and tasks'],
                ['sales', 'Salesperson', 'Works their own leads, calls and visits'],
                ['bdm', 'BDM', 'HNI and Ultra HNI leads, plus events'],
              ] as const
            ).map(([id, label, hint]) => (
              <label
                key={id}
                className={`flex cursor-pointer flex-col gap-0.5 rounded-xl border p-3 ${v.role === id ? 'border-plum bg-[#FBF7F8] shadow-[0_0_0_1px_var(--color-plum)]' : 'border-line'}`}
              >
                <input type="radio" name="role" checked={v.role === id} onChange={() => set('role', id)} className="sr-only" />
                <span className="text-[13px] font-semibold text-ink">{label}</span>
                <span className="text-xs text-ink-mute">{hint}</span>
              </label>
            ))}
          </div>
        ) : null}

        {managers && v.role === 'sales' ? (
          <label className={LABEL}>
            Manager
            <select value={v.managerId} onChange={(e) => set('managerId', e.target.value)} className={INPUT}>
              <option value="">No manager (the owner runs them)</option>
              {managers.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
            <span className="text-[11px] font-normal">That manager tracks this salesperson's leads and tasks, and can edit their account. Managers see only their own salespeople.</span>
          </label>
        ) : null}

        {managers && v.role === 'sales' && v.managerId && managers.length > 1 ? (
          <fieldset className="m-0 flex flex-col gap-1.5 border-0 p-0">
            <legend className="mb-1 text-xs font-medium text-ink-mute">Also reports to (they see this salesperson's leads too)</legend>
            <span className="flex flex-wrap gap-x-4 gap-y-1.5">
              {managers
                .filter((m) => m.id !== v.managerId)
                .map((m) => {
                  const on = !!v.alsoManagers?.includes(m.id)
                  return (
                    <label key={m.id} className="flex cursor-pointer items-center gap-1.5 text-[13px] text-ink">
                      <input
                        type="checkbox"
                        checked={on}
                        onChange={() => set('alsoManagers', on ? (v.alsoManagers ?? []).filter((x) => x !== m.id) : [...(v.alsoManagers ?? []), m.id])}
                        className="h-4 w-4 accent-rail"
                      />
                      {m.name}
                    </label>
                  )
                })}
            </span>
          </fieldset>
        ) : null}

        <div className="grid gap-3 sm:grid-cols-2">
          <label className={LABEL}>
            Full name
            <input value={v.name} onChange={(e) => set('name', e.target.value)} required placeholder="e.g. Priya Shah" className={INPUT} />
          </label>
          <label className={LABEL}>
            Phone (optional)
            <input type="tel" value={v.phone} onChange={(e) => set('phone', e.target.value)} placeholder="+91 98765 43210" className={INPUT} />
          </label>
        </div>

        <label className={LABEL}>
          Email (they sign in with this)
          <input
            type="email"
            value={v.email}
            onChange={(e) => set('email', e.target.value)}
            required
            disabled={!!user}
            placeholder="priya@gmail.com"
            className={`${INPUT} disabled:bg-well disabled:text-ink-mute`}
          />
          {user ? <span className="text-[11px] text-ink-mute">The email cannot change. To use another one, add a new person.</span> : null}
        </label>

        <div className={LABEL}>
          <span className="flex items-center justify-between">
            {user ? 'New password (leave empty to keep the current one)' : 'Temporary password'}
            <button
              type="button"
              onClick={() => {
                set('password', strongPassword())
                setShow(true)
              }}
              className="cursor-pointer border-0 bg-transparent p-0 text-xs font-semibold text-plum"
            >
              Generate
            </button>
          </span>
          <span className="relative">
            <input
              type={show ? 'text' : 'password'}
              value={v.password}
              onChange={(e) => set('password', e.target.value)}
              required={!user}
              minLength={8}
              autoComplete="new-password"
              aria-label="Password"
              placeholder={user ? '••••••••' : 'At least 8 characters'}
              className={`${INPUT} pr-16 font-mono`}
            />
            <button
              type="button"
              onClick={() => {
                setShow(!show)
                if (user && !show && !v.password && !current)
                  viewPassword(user.id).then(
                    (text) => setCurrent({ text, ok: true }),
                    (e: Error) => setCurrent({ text: e.message, ok: false }),
                  )
              }}
              className="absolute top-1/2 right-2 min-h-8 -translate-y-1/2 cursor-pointer rounded-md border-0 bg-transparent px-2 text-xs font-semibold text-ink-soft"
            >
              {show ? 'Hide' : 'Show'}
            </button>
          </span>
          {show && current && !v.password ? (
            current.ok ? (
              <span className="flex items-center gap-2 text-[12px] font-normal text-ink-soft">
                Current password: <code className="rounded bg-well px-1.5 py-0.5 font-mono text-ink select-all">{current.text}</code>
                <button type="button" onClick={() => navigator.clipboard.writeText(current.text)} className="cursor-pointer border-0 bg-transparent p-0 text-xs font-semibold text-plum">
                  Copy
                </button>
              </span>
            ) : (
              <span role="alert" className="text-[12px] font-normal text-bad">
                {current.text}
              </span>
            )
          ) : null}
        </div>


        <div className="flex flex-col gap-2 border-t border-line-soft pt-3 text-[13px] text-ink">
          <label className="flex cursor-pointer items-center gap-2">
            <input type="checkbox" checked={v.active} onChange={(e) => set('active', e.target.checked)} className="h-4 w-4 accent-plum" />
            Can sign in
          </label>
          {!user ? (
            <label className="flex cursor-pointer items-center gap-2">
              <input type="checkbox" checked={v.mustChange} onChange={(e) => set('mustChange', e.target.checked)} className="h-4 w-4 accent-plum" />
              Ask them to choose their own password at first sign-in
            </label>
          ) : null}
        </div>

        {error ? <p role="alert" className="m-0 rounded-lg bg-[#FDE8E6] px-3 py-2 text-[13px] text-[#9A2A1C]">{error}</p> : null}

        <div className="flex justify-end gap-2 border-t border-line-soft pt-3">
          <button type="button" className={BTN} onClick={onClose}>
            Cancel
          </button>
          <button type="submit" disabled={busy} className={PRIMARY}>
            {busy ? 'Saving…' : user ? 'Save changes' : `Create ${v.role === 'manager' ? 'manager' : v.role === 'bdm' ? 'BDM' : 'salesperson'}`}
          </button>
        </div>
      </form>
    </Modal>
  )
}

/** Shown after a create or reset, to send the login to the person. */
function ShareDialog({ email, password, onClose }: { email: string; password: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false)
  const text = loginText(email, password)
  return (
    <Modal title="Send them their login" onClose={onClose}>
      <p className="m-0 text-[13px] text-ink-soft">
        Copy this and send it on WhatsApp or email. You can see the password again later from Edit → Show.
      </p>
      <pre className="m-0 rounded-xl bg-well p-4 font-mono text-[13px] whitespace-pre-wrap text-ink">{text}</pre>
      <div className="flex justify-end gap-2">
        <a
          href={`https://wa.me/?text=${encodeURIComponent(text)}`}
          target="_blank"
          rel="noreferrer"
          className={`${BTN} inline-flex items-center no-underline`}
        >
          Open WhatsApp
        </a>
        <button
          type="button"
          className={PRIMARY}
          onClick={() => navigator.clipboard.writeText(text).then(() => setCopied(true))}
        >
          {copied ? 'Copied' : 'Copy login details'}
        </button>
      </div>
    </Modal>
  )
}
