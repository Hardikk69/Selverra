import type { ReactNode } from 'react'
import { LEADS, TASKS } from '../data/store'
import type { Role } from '../data/types'
import {
  IconCalendar,
  IconCampaigns,
  IconDashboard,
  IconLeads,
  IconSettings,
  IconSync,
  IconTasks,
} from './icons'
import emblem from '../assets/emblem.png'
import wordmark from '../assets/wordmark.png'

/** A white-on-transparent logo PNG used as a mask, so its colour comes from the theme (bg-* class). */
const Tinted = ({ src, label, className }: { src: string; label?: string; className: string }) => (
  <span
    role={label ? 'img' : undefined}
    aria-label={label}
    aria-hidden={label ? undefined : true}
    className={`block shrink-0 ${className}`}
    style={{ mask: `url(${src}) center / contain no-repeat`, WebkitMask: `url(${src}) center / contain no-repeat` }}
  />
)

export type Route =
  | 'dashboard'
  | 'leads'
  | 'kanban'
  | 'lead'
  | 'campaigns'
  | 'campaign'
  | 'tasks'
  | 'calendar'
  | 'sync'
  | 'settings'

type NavItem = {
  route: Route
  label: string
  icon: ReactNode
  badge?: { text: string; tone: 'blush' | 'alert' }
  /** Routes that should also light this item up. */
  also?: Route[]
}

const WHO: Record<Role, { name: string; scope: string }> = {
  owner: { name: 'Signed in as Owner', scope: 'Sees every team and every lead' },
  manager: { name: 'Signed in as Manager', scope: 'Sees their own teams' },
  sales: { name: 'Signed in as Salesperson', scope: 'Sees only their own leads and tasks' },
}

/** A nav badge, or none when the count is zero. */
const badge = (n: number, label: string, tone: 'blush' | 'alert') =>
  n > 0 ? { text: `${n} ${label}`, tone } : undefined

function navFor(role: Role): { main: NavItem[]; foot: NavItem[] } {
  const fresh = badge(LEADS.filter((l) => l.stage === 'New lead').length, 'new', 'blush')
  if (role === 'sales') {
    return {
      main: [
        { route: 'dashboard', label: 'My day', icon: <IconDashboard /> },
        {
          route: 'leads',
          label: 'My leads',
          icon: <IconLeads />,
          badge: fresh,
          also: ['kanban', 'lead'],
        },
        { route: 'calendar', label: 'My calendar', icon: <IconCalendar /> },
        {
          route: 'tasks',
          label: 'My tasks',
          icon: <IconTasks />,
          badge: badge(TASKS.filter((t) => t.due === 'today' && !t.done).length, 'left', 'blush'),
        },
      ],
      foot: [],
    }
  }
  const main: NavItem[] = [
    { route: 'dashboard', label: 'Dashboard', icon: <IconDashboard /> },
    {
      route: 'leads',
      label: 'Leads',
      icon: <IconLeads />,
      badge: fresh,
      also: ['kanban', 'lead'],
    },
    { route: 'calendar', label: 'Calendar', icon: <IconCalendar /> },
    { route: 'campaigns', label: 'Campaigns', icon: <IconCampaigns />, also: ['campaign'] },
    {
      route: 'tasks',
      label: 'Tasks',
      icon: <IconTasks />,
      badge: badge(TASKS.filter((t) => t.due === 'overdue').length, 'late', 'alert'),
    },
  ]
  const foot: NavItem[] =
    role === 'owner'
      ? [
          { route: 'sync', label: 'Sync Data', icon: <IconSync /> },
          { route: 'settings', label: 'Settings', icon: <IconSettings /> },
        ]
      : [{ route: 'settings', label: 'Settings', icon: <IconSettings /> }]
  return { main, foot }
}

function NavLink({
  item,
  current,
  go,
}: {
  item: NavItem
  current: Route
  go: (r: Route) => void
}) {
  const on = current === item.route || (item.also?.includes(current) ?? false)
  return (
    <a
      href={`#/${item.route}`}
      aria-current={on ? 'page' : undefined}
      onClick={(e) => {
        e.preventDefault()
        go(item.route)
      }}
      className={`box-border flex min-h-0 items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[13px] leading-5 no-underline transition-colors ${
        on ? 'bg-white/10 font-semibold text-white' : 'font-medium text-rail-text hover:bg-white/5 hover:text-white'
      }`}
    >
      {item.icon}
      {item.label}
      {item.badge ? (
        <span
          className={`ml-auto rounded-full px-1.5 py-px text-[10px] font-semibold ${
            item.badge.tone === 'alert' ? 'bg-[#F4C7C3] text-[#5C1610]' : 'bg-blush text-rail'
          }`}
        >
          {item.badge.text}
        </span>
      ) : null}
    </a>
  )
}

export function Shell({
  role,
  route,
  go,
  children,
}: {
  role: Role
  route: Route
  go: (r: Route) => void
  children: ReactNode
}) {
  const { main, foot } = navFor(role)
  const who = WHO[role]
  return (
    <div className="flex min-h-screen bg-ground">
      <nav
        aria-label="Main menu"
        className="box-border flex h-screen w-[220px] shrink-0 flex-col gap-0.5 overflow-y-auto bg-rail p-2 sticky top-0"
      >
        <div className="flex items-center gap-3 px-2.5 pt-2 pb-4">
          <Tinted src={emblem} className="h-10 w-5 bg-blush" />
          <div className="flex flex-col gap-1.5">
            <Tinted src={wordmark} label="Selverra" className="h-[13px] w-[94px] bg-white" />
            <span className="text-[11px] tracking-[0.18em] text-rail-mute uppercase">Leads CRM</span>
          </div>
        </div>

        {main.map((i) => (
          <NavLink key={i.route} item={i} current={route} go={go} />
        ))}

        {foot.length ? (
          <div className="mt-auto flex flex-col gap-0.5 border-t border-white/10 pt-2">
            {foot.map((i) => (
              <NavLink key={i.route} item={i} current={route} go={go} />
            ))}
          </div>
        ) : null}

        <div className={`flex flex-col gap-0.5 px-2.5 pt-2 pb-0.5 ${foot.length ? '' : 'mt-auto border-t border-white/10'}`}>
          <span className="text-[13px] font-semibold text-white">{who.name}</span>
          <span className="text-xs text-rail-mute">{who.scope}</span>
        </div>
      </nav>

      <main className="box-border flex min-w-0 flex-1 flex-col gap-5 p-5">
        {children}
      </main>
    </div>
  )
}

/** The "Preview as" role switch that sits in the dashboard headers. */
export function RoleSwitch({ role, setRole }: { role: Role; setRole: (r: Role) => void }) {
  const opts: [Role, string][] = [
    ['owner', 'Owner'],
    ['manager', 'Manager'],
    ['sales', 'Salesperson'],
  ]
  return (
    <div
      role="group"
      aria-label="Preview dashboard as"
      className="flex items-center gap-1 rounded-xl border border-dashed border-[#C9C0BB] bg-surface p-1"
    >
      <span className="px-1.5 text-xs text-ink-mute">Preview as</span>
      {opts.map(([id, label]) => {
        const on = id === role
        return (
          <button
            key={id}
            type="button"
            aria-pressed={on}
            onClick={() => setRole(id)}
            className={`min-h-9 cursor-pointer rounded-[9px] border-0 px-3 text-[13px] ${
              on ? 'bg-rail font-semibold text-white' : 'bg-transparent font-medium text-ink-soft'
            }`}
          >
            {label}
          </button>
        )
      })}
    </div>
  )
}
