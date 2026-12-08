import { lazy, Suspense, useState } from 'react'
import { Card, Collapsible, PageHead, Segmented } from '../components/ui'
import { SETTINGS_TAB, type Route } from '../components/Shell'
import { SESSION } from '../data/auth'
import { getTeams, useCrmStore } from '../data/crm'
import { can, DEFAULT_ACCESS, DOC, save } from '../data/db'
import { AutoFollowUps, Collections, Connections, LeadAssignment, PipelineStages, SaveBar } from './SettingsTabs'

const SyncData = lazy(() => import('./SyncData'))
const Teams = lazy(() => import('./Teams'))

type Tab = 'access' | 'team' | 'stages' | 'assignment' | 'automation' | 'collections' | 'connections' | 'sync'

/** One switchable action inside a page section. */
type Action = { id: string; label: string; hint: string; on: boolean }
/** A page in the sidebar, and what a team may do inside it. */
type Section = {
  id: string
  name: string
  open: boolean
  scope?: { label: string; hint: string; value: string; options: string[] }
  actions: Action[]
}

const SCOPE_OPTIONS = ['Only their own', 'Their team', 'Everyone']

const DEFAULT_SECTIONS: Section[] = [
  {
    id: 'dashboard',
    name: 'Dashboard',
    open: true,
    scope: {
      label: 'Numbers they see',
      hint: 'Their own work, their team, or the whole business',
      value: 'Only their own',
      options: SCOPE_OPTIONS,
    },
    actions: [
      { id: 'spend', label: 'See ad spend and cost per lead', hint: 'Money numbers from Meta', on: false },
    ],
  },
  {
    id: 'leads',
    name: 'Leads',
    open: true,
    scope: {
      label: 'Which leads they see',
      hint: 'Own = only leads assigned to them',
      value: 'Only their own',
      options: SCOPE_OPTIONS,
    },
    actions: [
      { id: 'add', label: 'Add leads by hand', hint: 'Walk-ins, calls, referrals', on: true },
      { id: 'edit', label: 'Edit lead details', hint: 'Name, phone, email, notes', on: true },
      { id: 'delete', label: 'Delete leads', hint: 'Deleted leads stay in the Google Sheet backup', on: false },
      { id: 'assign', label: 'Assign or reassign leads', hint: 'Move leads between salespeople', on: false },
      { id: 'stage', label: 'Change stage', hint: 'Move leads through the pipeline', on: true },
      { id: 'purchase', label: 'Record purchases', hint: 'Move a lead to Purchased and enter what they bought', on: true },
      { id: 'phone', label: 'See full phone numbers', hint: 'Off shows numbers as +91 98250 •••14', on: true },
      { id: 'import', label: 'Import leads', hint: 'Upload Excel or CSV files', on: false },
      { id: 'export', label: 'Export leads', hint: 'Download leads they can see', on: false },
    ],
  },
  {
    id: 'calendar',
    name: 'Calendar',
    open: true,
    scope: {
      label: 'Whose calendar items they see',
      hint: 'Visits, calls, tasks and future contacts',
      value: 'Only their own',
      options: SCOPE_OPTIONS,
    },
    actions: [
      { id: 'add', label: 'Add items to the calendar', hint: 'Visits and reminders', on: true },
      { id: 'others', label: "Move or edit other people's items", hint: "Reschedule a teammate's visit", on: false },
    ],
  },
  { id: 'campaigns', name: 'Campaigns', open: false, actions: [] },
  {
    id: 'tasks',
    name: 'Tasks',
    open: true,
    scope: {
      label: 'Which tasks they see',
      hint: "Own, team or everyone's",
      value: 'Only their own',
      options: SCOPE_OPTIONS,
    },
    actions: [
      { id: 'own', label: 'Create tasks for themselves', hint: 'Personal reminders', on: true },
      { id: 'assign', label: 'Assign tasks to others', hint: 'Only to people below them', on: false },
      { id: 'edit', label: 'Edit or reschedule tasks', hint: 'Change due time or details', on: true },
      { id: 'delete', label: 'Delete tasks', hint: 'Remove a task completely', on: false },
      { id: 'rules', label: 'Change automatic task rules', hint: 'The rules that create tasks on their own', on: false },
    ],
  },
  {
    id: 'events',
    name: 'Events',
    open: false,
    actions: [
      { id: 'edit', label: 'Create and edit events', hint: 'Guest list upload, check-ins, expenses. Managers only see events shared with them.', on: false },
    ],
  },
  { id: 'sync', name: 'Sync Data', open: false, actions: [] },
  { id: 'settings', name: 'Settings', open: false, actions: [] },
]


/** The saved access for a team, shown as section cards. Keys are 'section.open', 'section.scope', 'section.action'. */
function sectionsFor(group: string, baseRole: 'owner' | 'manager' | 'sales' | 'bdm' = 'sales'): Section[] {
  const a = { ...DEFAULT_ACCESS[group], ...DEFAULT_ACCESS[baseRole === 'manager' ? 'managers' : baseRole], ...DOC.settings.access[group] }
  const get = (k: string, fallback: boolean | string) => (group === 'owners' || baseRole === 'owner' ? (k.endsWith('.scope') ? 'Everyone' : true) : a[k] ?? fallback)
  // Managers never get Campaigns (server/crm.ts can()), so there is nothing to switch on.
  const manager = group === 'managers' || baseRole === 'manager'
  return DEFAULT_SECTIONS.filter((s) => !(manager && s.id === 'campaigns')).map((s) => ({
    ...s,
    open: !!get(`${s.id}.open`, s.open),
    scope: s.scope && { ...s.scope, value: String(get(`${s.id}.scope`, s.scope.value)) },
    actions: s.actions.map((x) => ({ ...x, on: !!get(`${s.id}.${x.id}`, x.on) })),
  }))
}

function accessOf(sections: Section[]) {
  const a: Record<string, boolean | string> = {}
  for (const s of sections) {
    a[`${s.id}.open`] = s.open
    if (s.scope) a[`${s.id}.scope`] = s.scope.value
    for (const x of s.actions) a[`${s.id}.${x.id}`] = x.on
  }
  return a
}

function Check({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="flex shrink-0 cursor-pointer items-center gap-2 text-[13px]">
      <input
        type="checkbox"
        checked={on}
        onChange={(e) => onChange(e.target.checked)}
        className="h-[18px] w-[18px] shrink-0 cursor-pointer accent-[var(--color-plum,#7A1F3D)]"
      />
      <span className={on ? 'font-medium text-good' : 'text-ink-mute'}>{label}</span>
    </label>
  )
}

function SectionCard({
  section,
  onChange,
}: {
  section: Section
  onChange: (next: Section) => void
}) {
  const allowed = section.actions.filter((a) => a.on).length
  const summary = !section.open
    ? 'No access'
    : `${section.scope ? `${section.scope.value} · ` : ''}${allowed} of ${section.actions.length} actions allowed`

  return (
    <Collapsible id={`perm.${section.id}`} title={section.name} aside={summary} defaultOpen={false} className="p-0!">
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
        <div className="min-w-0">
          <div className="text-[13px] font-medium">Open {section.name}</div>
          <div className="text-xs text-ink-mute">Off hides it from this team's side bar</div>
        </div>
        <Check on={section.open} onChange={(v) => onChange({ ...section, open: v })} label={section.open ? 'Allowed' : 'Not allowed'} />
      </div>

      {section.open ? (
        <>
          {section.scope ? (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line-soft px-5 py-3.5">
              <div className="min-w-0">
                <div className="text-[13px] font-medium">{section.scope.label}</div>
                <div className="text-xs text-ink-mute">{section.scope.hint}</div>
              </div>
              <select
                aria-label={section.scope.label}
                value={section.scope.value}
                onChange={(e) => onChange({ ...section, scope: { ...section.scope!, value: e.target.value } })}
                className="min-h-10 w-[172px] rounded-[10px] border border-[#DCD5D1] bg-surface px-2.5 text-[13px] text-ink"
              >
                {section.scope.options.map((o) => (
                  <option key={o}>{o}</option>
                ))}
              </select>
            </div>
          ) : null}

          {section.actions.map((a) => (
            <div key={a.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-line-soft px-5 py-3.5">
              <div className="min-w-0">
                <div className="text-[13px] font-medium">{a.label}</div>
                <div className="text-xs text-ink-mute">{a.hint}</div>
              </div>
              <Check
                on={a.on}
                onChange={(v) => onChange({ ...section, actions: section.actions.map((x) => (x.id === a.id ? { ...x, on: v } : x)) })}
                label={a.on ? 'Allowed' : 'Not allowed'}
              />
            </div>
          ))}
        </>
      ) : null}
    </Collapsible>
  )
}

export default function Settings(_: { go: (r: Route) => void }) {
  useCrmStore()
  const teams = getTeams()
  const [tab, setTab] = useState<Tab>(() => {
    const t = SETTINGS_TAB.tab as Tab
    SETTINGS_TAB.tab = ''
    return t || 'access'
  })
  const role = SESSION.user!.role
  const staff = role === 'owner' || role === 'manager'
  const syncOk = role === 'owner' || can('sync.open') === true
  const rulesOk = staff || can('tasks.rules') === true
  const [group, setGroup] = useState(() => teams[2]?.id ?? teams[0]?.id ?? 'sales')
  const active = teams.find((g) => g.id === group) ?? teams[0]
  const [sections, setSections] = useState(() => sectionsFor(active.id, active.baseRole))

  return (
    <>
      <PageHead
        title="Settings"
        sub="Only owners can open Settings unless they give access to someone else"
      />

      <Segmented
        label="Settings section"
        value={tab}
        onChange={setTab}
        options={[
          { id: 'access' as Tab, label: 'Access & permissions' },
          ...(staff ? [{ id: 'team' as Tab, label: 'Team' }] : []),
          { id: 'stages' as Tab, label: 'Pipeline stages' },
          { id: 'assignment' as Tab, label: 'Lead assignment' },
          ...(rulesOk ? [{ id: 'automation' as Tab, label: 'Automatic follow-ups' }] : []),
          { id: 'collections' as Tab, label: 'Collections' },
          { id: 'connections' as Tab, label: 'Connections' },
          ...(syncOk ? [{ id: 'sync' as Tab, label: 'Sync Data' }] : []),
        ]}
      />

      {tab === 'access' ? (
        <div className="grid gap-4 lg:grid-cols-[260px_minmax(0,1fr)] lg:items-start">
          <div className="flex flex-col gap-2.5">
            {teams.map((g) => {
              const on = g.id === active.id
              return (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => (setGroup(g.id), setSections(sectionsFor(g.id, g.baseRole)))}
                  className={`cursor-pointer rounded-xl border px-4 py-3 text-left transition ${
                    on
                      ? 'border-[var(--color-plum,#7A1F3D)] bg-surface shadow-sm'
                      : 'border-line bg-surface hover:border-[#DCD5D1]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-[14px] font-semibold">{g.name}</span>
                    <span className="shrink-0 text-xs text-ink-mute">
                      {g.members.length} {g.members.length === 1 ? 'person' : 'people'}
                    </span>
                  </div>
                  <span className="mt-0.5 block text-xs text-ink-mute">{g.blurb}</span>
                </button>
              )
            })}
            <button
              type="button"
              onClick={() => setTab('team')}
              className="cursor-pointer rounded-xl border border-dashed border-line px-4 py-3 text-[13px] font-medium text-plum hover:border-[#DCD5D1]"
            >
              Manage teams &amp; roles →
            </button>
          </div>

          <div className="flex min-w-0 flex-col gap-4">
            <Card className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="m-0 text-base font-semibold">{active.name} · Access settings</h2>
                <p className="mt-0.5 mb-0 text-[13px] text-ink-mute">{active.blurb}</p>
              </div>
              <button
                type="button"
                onClick={() => setTab('team')}
                className="min-h-9 cursor-pointer rounded-lg border border-line bg-surface px-3 text-xs font-semibold text-ink-soft"
              >
                Manage people in Team
              </button>
            </Card>

            {active.id === 'owners' || active.baseRole === 'owner' ? (
              <Card>
                <p className="m-0 text-[13px] text-ink-mute">Owners always have full access to every page and every lead.</p>
              </Card>
            ) : null}
            {active.id !== 'owners' && active.baseRole !== 'owner' && sections.map((s) => (
              <SectionCard
                key={s.id}
                section={s}
                onChange={(next) => setSections((all) => all.map((x) => (x.id === s.id ? next : x)))}
              />
            ))}

            <SaveBar
              text={`Changes apply to everyone in ${active.name} right away after saving`}
              label="Save access"
              done={`Access saved for ${active.name}.`}
              onSave={() =>
                active.id === 'owners' || active.baseRole === 'owner'
                  ? 'Owners always have full access.'
                  : save([{ t: 'settings', patch: { access: { [active.id]: accessOf(sections) } } }])
              }
            />
          </div>
        </div>
      ) : null}

      {tab === 'stages' ? <PipelineStages /> : null}
      {tab === 'assignment' ? <LeadAssignment /> : null}
      {tab === 'automation' && rulesOk ? <AutoFollowUps /> : null}
      {tab === 'collections' ? <Collections /> : null}
      {tab === 'connections' ? <Connections onOpenSync={() => setTab('sync')} /> : null}
      <Suspense fallback={<p className="m-0 text-sm text-ink-mute">Loading…</p>}>
        {tab === 'team' && staff ? <Teams /> : null}
        {tab === 'sync' && syncOk ? <SyncData /> : null}
      </Suspense>
    </>
  )
}
