import { useState, type FormEvent } from 'react'
import { Settings as SettingsIcon, Trash2 } from 'lucide-react'
import type { Route } from '../components/Shell'
import { Avatar, Card, PageHead, Pill, Segmented, Toast } from '../components/ui'
import { createTeamRole, deleteTeamRole, getTeams, updateTeamRole, useCrmStore, type TeamRole } from '../data/crm'
import { MEMBERS } from '../data/store'
import { avatar } from '../data/types'
import People from './People'

type Tab = 'people' | 'teams'

const INPUT = 'min-h-10 w-full rounded-[10px] border border-[#DCD5D1] bg-surface px-2.5 text-[13px] text-ink'
const PRIMARY = 'min-h-10 cursor-pointer rounded-[10px] border-0 bg-rail px-4 text-[13px] font-semibold text-white'

export default function Teams({ go }: { go: (r: Route) => void }) {
  useCrmStore()
  const teams = getTeams()
  const [tab, setTab] = useState<Tab>('people')
  const [selectedId, setSelectedId] = useState(() => teams[2]?.id ?? teams[0]?.id ?? 'sales')
  const [creating, setCreating] = useState(false)
  const [newName, setNewName] = useState('')
  const [newBlurb, setNewBlurb] = useState('')
  const [newBase, setNewBase] = useState<'manager' | 'sales'>('sales')
  const [newReports, setNewReports] = useState('Managers')
  const [addPerson, setAddPerson] = useState(() => MEMBERS[0]?.name ?? '')
  const [toast, setToast] = useState<string | null>(null)

  const active: TeamRole = teams.find((t) => t.id === selectedId) ?? teams[0]

  const create = (e: FormEvent) => {
    e.preventDefault()
    if (!newName.trim()) return
    const created = createTeamRole({
      name: newName.trim(),
      blurb: newBlurb.trim() || 'Custom team role',
      baseRole: newBase,
      reportsTo: newReports,
    })
    setSelectedId(created.id)
    setNewName('')
    setNewBlurb('')
    setCreating(false)
    setToast(`Created "${created.name}". Configure its permissions in Settings.`)
  }

  const addMember = () => {
    const name = addPerson || MEMBERS[0]?.name
    if (!name || !active) return
    if (active.members.includes(name)) {
      setToast(`${name} is already in ${active.name}.`)
      return
    }
    updateTeamRole(active.id, { members: [...active.members, name] })
    setToast(`Added ${name} to ${active.name}.`)
  }

  const removeMember = (name: string) => {
    if (!active) return
    updateTeamRole(active.id, { members: active.members.filter((m) => m !== name) })
    setToast(`Removed ${name} from ${active.name}.`)
  }

  return (
    <>
      <PageHead
        title="Teams & Roles"
        sub="Organize teams, create custom roles, and manage people. Access permissions live in Settings."
      >
        <button
          type="button"
          onClick={() => go('settings')}
          className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-[10px] border border-[#DCD5D1] bg-surface px-3.5 text-[13px] font-semibold text-ink-soft"
        >
          <SettingsIcon size={15} />
          Access settings
        </button>
      </PageHead>

      <Segmented
        label="Teams view"
        value={tab}
        onChange={setTab}
        options={[
          { id: 'people', label: 'People' },
          { id: 'teams', label: `Teams & roles (${teams.length})` },
        ]}
      />

      {tab === 'teams' ? (
        <div className="grid gap-4 lg:grid-cols-[270px_minmax(0,1fr)] lg:items-start">
          <div className="flex flex-col gap-2.5">
            {teams.map((t) => {
              const on = t.id === active?.id
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSelectedId(t.id)}
                  className={`cursor-pointer rounded-xl border px-4 py-3 text-left transition ${
                    on
                      ? 'border-[var(--color-plum,#7A1F3D)] bg-surface shadow-sm'
                      : 'border-line bg-surface hover:border-[#DCD5D1]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-[14px] font-semibold text-ink">{t.name}</span>
                    <span className="shrink-0 text-xs text-ink-mute">
                      {t.members.length} {t.members.length === 1 ? 'person' : 'people'}
                    </span>
                  </div>
                  <span className="mt-0.5 block text-xs text-ink-mute">{t.blurb}</span>
                </button>
              )
            })}

            <button
              type="button"
              onClick={() => setCreating((v) => !v)}
              className="cursor-pointer rounded-xl border border-dashed border-[#C9C0BB] bg-transparent px-4 py-3 text-[13px] font-semibold text-plum hover:bg-surface"
            >
              {creating ? 'Cancel' : '+ Create a team / role'}
            </button>
          </div>

          <div className="flex min-w-0 flex-col gap-4">
            {creating ? (
              <Card>
                <form onSubmit={create} className="grid gap-3 sm:grid-cols-2">
                  <h2 className="m-0 text-base font-semibold sm:col-span-2">Create a new team or role</h2>
                  <label className="flex flex-col gap-1 text-xs font-medium text-ink-mute">
                    Team / role name
                    <input
                      required
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      placeholder="e.g. Bridal Concierge"
                      className={INPUT}
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-xs font-medium text-ink-mute">
                    Base role level
                    <select
                      value={newBase}
                      onChange={(e) => setNewBase(e.target.value as 'manager' | 'sales')}
                      className={INPUT}
                    >
                      <option value="sales">Salesperson level</option>
                      <option value="manager">Manager level</option>
                    </select>
                  </label>
                  <label className="flex flex-col gap-1 text-xs font-medium text-ink-mute">
                    Description
                    <input
                      value={newBlurb}
                      onChange={(e) => setNewBlurb(e.target.value)}
                      placeholder="What this team handles"
                      className={INPUT}
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-xs font-medium text-ink-mute">
                    Reports to
                    <select
                      value={newReports}
                      onChange={(e) => setNewReports(e.target.value)}
                      className={INPUT}
                    >
                      {['Owners', 'Managers', 'Nobody'].map((o) => (
                        <option key={o}>{o}</option>
                      ))}
                    </select>
                  </label>
                  <div className="flex justify-end gap-2 sm:col-span-2">
                    <button
                      type="button"
                      onClick={() => setCreating(false)}
                      className="min-h-10 cursor-pointer rounded-[10px] border border-line bg-surface px-3.5 text-[13px] font-semibold text-ink-soft"
                    >
                      Cancel
                    </button>
                    <button type="submit" className={PRIMARY}>
                      Create team
                    </button>
                  </div>
                </form>
              </Card>
            ) : null}

            {active ? (
              <Card className="flex flex-col gap-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="m-0 text-base font-semibold">{active.name}</h2>
                      {!active.builtIn ? <Pill tone="bg-chip text-ink-soft">Custom role</Pill> : null}
                    </div>
                    <p className="mt-0.5 mb-0 text-[13px] text-ink-mute">{active.blurb}</p>
                  </div>
                  <div className="flex items-end gap-2">
                    <label className="flex flex-col gap-1 text-xs font-medium text-ink-mute">
                      Reports to
                      <select
                        value={active.reportsTo}
                        onChange={(e) => {
                          updateTeamRole(active.id, { reportsTo: e.target.value })
                          setToast(`Updated reporting line for ${active.name}.`)
                        }}
                        className="min-h-10 w-[172px] rounded-[10px] border border-[#DCD5D1] bg-surface px-2.5 text-[13px] text-ink"
                      >
                        {['Owners', 'Managers', 'Nobody'].map((o) => (
                          <option key={o}>{o}</option>
                        ))}
                      </select>
                    </label>
                    {!active.builtIn ? (
                      <button
                        type="button"
                        aria-label={`Delete ${active.name}`}
                        onClick={() => {
                          deleteTeamRole(active.id)
                          setSelectedId('sales')
                          setToast(`Deleted ${active.name}.`)
                        }}
                        className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-[10px] border border-line bg-surface text-bad"
                      >
                        <Trash2 size={15} />
                      </button>
                    ) : null}
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  {active.members.length === 0 ? (
                    <span className="text-xs text-ink-mute">No members in this team yet.</span>
                  ) : (
                    active.members.map((p) => {
                      const [initials, bg] = avatar(p)
                      return (
                        <span
                          key={p}
                          className="flex items-center gap-2 rounded-full border border-line bg-surface py-1 pl-1 pr-2.5 text-[13px]"
                        >
                          <Avatar initials={initials} bg={bg} />
                          {p}
                          <button
                            type="button"
                            onClick={() => removeMember(p)}
                            aria-label={`Remove ${p}`}
                            className="ml-0.5 cursor-pointer border-0 bg-transparent p-0 text-ink-mute hover:text-bad"
                          >
                            ×
                          </button>
                        </span>
                      )
                    })
                  )}
                </div>

                <div className="flex flex-wrap items-end gap-3 border-t border-line-soft pt-4">
                  <label className="flex flex-col gap-1 text-xs font-medium text-ink-mute">
                    Add a person to {active.name}
                    <select
                      value={addPerson}
                      onChange={(e) => setAddPerson(e.target.value)}
                      className="min-h-10 w-[220px] rounded-[10px] border border-[#DCD5D1] bg-surface px-2.5 text-[13px] text-ink"
                    >
                      {MEMBERS.length === 0 ? <option value="">No people loaded yet</option> : null}
                      {MEMBERS.map((m) => (
                        <option key={m.name} value={m.name}>{m.name}</option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    disabled={MEMBERS.length === 0}
                    onClick={addMember}
                    className="min-h-10 cursor-pointer rounded-[10px] border-0 bg-[#2B2724] px-4 text-[13px] font-medium text-white disabled:opacity-50"
                  >
                    Add to team
                  </button>
                  <p className="m-0 max-w-[280px] text-xs text-ink-mute">
                    Need to add a new user account? Switch to the <strong>People</strong> tab above.
                  </p>
                </div>
              </Card>
            ) : null}

            <Card className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="m-0 text-sm font-semibold text-ink">Page access &amp; permissions</h3>
                <p className="mt-0.5 mb-0 text-xs text-ink-mute">
                  Control which pages and actions {active?.name ?? 'this team'} can see inside Settings.
                </p>
              </div>
              <button
                type="button"
                onClick={() => go('settings')}
                className="min-h-9 cursor-pointer rounded-lg border border-line bg-surface px-3 text-xs font-semibold text-plum"
              >
                Configure in Settings →
              </button>
            </Card>
          </div>
        </div>
      ) : (
        <People />
      )}

      {toast ? <Toast text={toast} onDismiss={() => setToast(null)} /> : null}
    </>
  )
}
