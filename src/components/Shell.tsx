import { Fragment, type ReactNode } from 'react'
import { BarChart3, Gem, History, Repeat, Store, Users } from 'lucide-react'
import { canAs } from '../data/db'
import { LEADS, TASKS } from '../data/store'
import { logout, roleName, SESSION } from '../data/auth'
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
export const Tinted = ({ src, label, className }: { src: string; label?: string; className: string }) => (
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
  | 'catalogue'
  | 'reengage'
  | 'activity'
  | 'campaigns'
  | 'campaign'
  | 'tasks'
  | 'calendar'
  | 'sync'
  | 'settings'
  | 'teams'
  | 'visits'
  | 'reports'

type NavItem = {
  route: Route
  label: string
  icon: ReactNode
  badge?: { text: string; tone: 'blush' | 'alert' }
  /** Routes that should also light this item up. */
  also?: Route[]
  /** Sidebar heading this item sits under; a heading shows where the section changes. */
  section?: string
}

const SCOPE: Record<Role, string> = {
  owner: 'Sees every team and every lead',
  manager: 'Sees their own teams',
  sales: 'Sees only their own leads and tasks',
}

/** A nav badge, or none when the count is zero. */
const badge = (n: number, label: string, tone: 'blush' | 'alert') =>
  n > 0 ? { text: `${n} ${label}`, tone } : undefined

// The access section each screen belongs to (Settings → Teams & access, '<section>.open').
const SECTION: Partial<Record<Route, string>> = {
  leads: 'leads', kanban: 'leads', lead: 'leads', calendar: 'calendar', campaigns: 'campaigns', campaign: 'campaigns',
  tasks: 'tasks', sync: 'sync', settings: 'settings',
}
/** May this role open the screen? Re-engagement, activity and reports are for owners and managers. */
export const routeOpen = (role: Role, r: Route) =>
  role === 'owner' ||
  (!(role === 'sales' && (r === 'reengage' || r === 'activity' || r === 'reports' || r === 'teams')) && (!SECTION[r] || canAs(role, `${SECTION[r]}.open`) === true))

function navFor(role: Role): { main: NavItem[]; foot: NavItem[] } {
  const { main, foot } = allNav(role)
  const open = (i: NavItem) => routeOpen(role, i.route)
  return { main: main.filter(open), foot: foot.filter(open) }
}

function allNav(role: Role): { main: NavItem[]; foot: NavItem[] } {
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
          section: 'Sales',
        },
        {
          route: 'tasks',
          label: 'My tasks',
          icon: <IconTasks />,
          badge: badge(TASKS.filter((t) => t.due === 'today' && !t.done).length, 'left', 'blush'),
          section: 'Sales',
        },
        { route: 'calendar', label: 'My calendar', icon: <IconCalendar />, section: 'Sales' },
        { route: 'visits', label: 'Store visits', icon: <Store size={18} />, section: 'Showroom' },
        { route: 'catalogue', label: 'Catalogue', icon: <Gem size={18} />, section: 'Showroom' },
      ],
      foot: [{ route: 'settings', label: 'Settings', icon: <IconSettings /> }],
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
      section: 'Sales',
    },
    {
      route: 'tasks',
      label: 'Tasks',
      icon: <IconTasks />,
      badge: badge(TASKS.filter((t) => t.due === 'overdue').length, 'late', 'alert'),
      section: 'Sales',
    },
    { route: 'calendar', label: 'Calendar', icon: <IconCalendar />, section: 'Sales' },
    { route: 'visits', label: 'Store visits', icon: <Store size={18} />, section: 'Showroom' },
    { route: 'catalogue', label: 'Catalogue', icon: <Gem size={18} />, section: 'Showroom' },
    { route: 'campaigns', label: 'Campaigns', icon: <IconCampaigns />, also: ['campaign'], section: 'Marketing' },
    { route: 'reengage', label: 'Re-engagement', icon: <Repeat size={18} />, section: 'Marketing' },
    { route: 'reports', label: 'Reports', icon: <BarChart3 size={18} />, section: 'Insights' },
    { route: 'activity', label: 'Activity log', icon: <History size={18} />, section: 'Insights' },
    { route: 'teams', label: 'Teams', icon: <Users size={18} />, section: 'Team' },
  ]
  const foot: NavItem[] = [
    { route: 'sync', label: 'Sync Data', icon: <IconSync /> },
    { route: 'settings', label: 'Settings', icon: <IconSettings /> },
  ]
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
  const me = SESSION.user!
  // Owner previewing another role: say so, so nobody mistakes the preview for their real access.
  const previewing = role !== me.role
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

        {main.map((i, n) => (
          <Fragment key={i.route}>
            {i.section && i.section !== main[n - 1]?.section ? (
              <span className="px-2.5 pt-4 pb-1 text-[10px] font-semibold tracking-[0.14em] text-rail-mute uppercase">{i.section}</span>
            ) : null}
            <NavLink item={i} current={route} go={go} />
          </Fragment>
        ))}

        {foot.length ? (
          <div className="mt-auto flex flex-col gap-0.5 border-t border-white/10 pt-2">
            {foot.map((i) => (
              <NavLink key={i.route} item={i} current={route} go={go} />
            ))}
          </div>
        ) : null}

        <div className={`flex flex-col gap-0.5 px-2.5 pt-2 pb-0.5 ${foot.length ? '' : 'mt-auto border-t border-white/10'}`}>
          <span className="truncate text-[13px] font-semibold text-white" title={me.email}>
            {me.name}
          </span>
          <span className="text-xs text-rail-mute">
            {previewing ? `${roleName(me.role)} · previewing as ${roleName(role)}` : `${roleName(me.role)} · ${SCOPE[role]}`}
          </span>
        </div>
      </nav>

      <main className="box-border flex min-w-0 flex-1 flex-col gap-5 p-5">
        <div className="-mb-2 flex justify-end">
          <button
            type="button"
            onClick={() => logout()}
            className="min-h-9 shrink-0 cursor-pointer rounded-[10px] border border-line bg-surface px-3.5 text-[13px] font-semibold text-ink hover:bg-ground"
          >
            Sign out
          </button>
        </div>
        {children}
      </main>
    </div>
  )
}

/** The "Preview as" role switch that sits in the dashboard headers. */
export function RoleSwitch({ role, setRole }: { role: Role; setRole: (r: Role) => void }) {
  if (SESSION.user?.role !== 'owner') return null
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
