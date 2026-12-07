import { Fragment, useState, type ReactNode } from 'react'
import { BarChart3, Bell, CalendarHeart, ChevronDown, History, PanelLeftClose, PanelLeftOpen, Repeat, Store, Users } from 'lucide-react'
import { canAs, PREVIEW } from '../data/db'
import { getOrders } from '../data/crm'
import { LEADS, OPEN_LEAD, TASKS, VISITS, dayIso } from '../data/store'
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
  | 'events'
  | 'event'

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
  bdm: 'Sees HNI leads and their own',
}

/** A nav badge, or none when the count is zero. */
const badge = (n: number, label: string, tone: 'blush' | 'alert') =>
  n > 0 ? { text: `${n} ${label}`, tone } : undefined

// The access section each screen belongs to (Settings → Teams & access, '<section>.open').
const SECTION: Partial<Record<Route, string>> = {
  leads: 'leads', kanban: 'leads', lead: 'leads', calendar: 'calendar', campaigns: 'campaigns', campaign: 'campaigns',
  tasks: 'tasks', sync: 'sync', settings: 'settings', events: 'events', event: 'events',
}
/** May this role open the screen? Re-engagement, activity and reports are for owners and managers. */
export const routeOpen = (role: Role, r: Route) =>
  role === 'owner' ||
  (!((role === 'sales' || role === 'bdm') && (r === 'reengage' || r === 'activity' || r === 'reports' || r === 'teams')) &&
    (!SECTION[r] || canAs(role, `${SECTION[r]}.open`) === true))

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
      ],
      foot: [{ route: 'settings', label: 'Settings', icon: <IconSettings /> }],
    }
  }
  if (role === 'bdm') {
    const hniNew = LEADS.filter((l) => (l.category === 'HNI' || l.category === 'Ultra HNI') && l.stage === 'New lead').length
    return {
      main: [
        { route: 'dashboard', label: 'Dashboard', icon: <IconDashboard /> },
        { route: 'leads', label: 'Leads', icon: <IconLeads />, badge: badge(hniNew, 'HNI new', 'blush'), also: ['kanban', 'lead'], section: 'Sales' },
        {
          route: 'tasks',
          label: 'Tasks',
          icon: <IconTasks />,
          badge: badge(TASKS.filter((t) => t.due === 'overdue' && !t.done).length, 'late', 'alert'),
          section: 'Sales',
        },
        { route: 'calendar', label: 'Calendar', icon: <IconCalendar />, section: 'Sales' },
        { route: 'visits', label: 'Store visits', icon: <Store size={18} />, section: 'Showroom' },
        { route: 'events', label: 'Events', icon: <CalendarHeart size={18} />, also: ['event'], section: 'Events' },
        { route: 'campaigns', label: 'Campaigns', icon: <IconCampaigns />, also: ['campaign'], section: 'Marketing' },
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
    { route: 'campaigns', label: 'Campaigns', icon: <IconCampaigns />, also: ['campaign'], section: 'Marketing' },
    { route: 'reengage', label: 'Re-engagement', icon: <Repeat size={18} />, section: 'Marketing' },
    { route: 'events', label: 'Events', icon: <CalendarHeart size={18} />, also: ['event'], section: 'Marketing' },
    { route: 'reports', label: 'Reports', icon: <BarChart3 size={18} />, section: 'Insights' },
    { route: 'activity', label: 'Activity log', icon: <History size={18} />, section: 'Insights' },
    { route: 'teams', label: 'Team', icon: <Users size={18} />, section: 'Team' },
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
  mini = false,
}: {
  item: NavItem
  current: Route
  go: (r: Route) => void
  /** Icon-only, for the collapsed sidebar. */
  mini?: boolean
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
      title={mini ? `${item.label}${item.badge ? ` · ${item.badge.text}` : ''}` : undefined}
      className={`relative box-border flex min-h-0 items-center gap-2.5 rounded-lg py-1.5 text-[13px] leading-5 no-underline transition-colors ${
        mini ? 'justify-center px-0' : 'px-2.5'
      } ${on ? 'bg-white/10 font-semibold text-white' : 'font-medium text-rail-text hover:bg-white/5 hover:text-white'}`}
    >
      {item.icon}
      <span className={mini ? 'sr-only' : ''}>{item.label}</span>
      {item.badge && mini ? (
        <span aria-hidden="true" className={`absolute top-1 right-2.5 h-2 w-2 rounded-full ${item.badge.tone === 'alert' ? 'bg-[#F4C7C3]' : 'bg-blush'}`} />
      ) : item.badge ? (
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
  // Sidebar sections folded away, kept per browser.
  const [folded, setFolded] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem('nav.folded') ?? '[]')
    } catch {
      return []
    }
  })
  // The whole sidebar shrunk to icons, kept per browser.
  const [mini, setMini] = useState(() => localStorage.getItem('nav.mini') === '1')
  const toggleMini = () => {
    localStorage.setItem('nav.mini', mini ? '0' : '1')
    setMini(!mini)
  }
  const fold = (section: string) => {
    const next = folded.includes(section) ? folded.filter((x) => x !== section) : [...folded, section]
    setFolded(next)
    localStorage.setItem('nav.folded', JSON.stringify(next))
  }
  // Owner previewing another role: say so, so nobody mistakes the preview for their real access.
  const previewing = role !== me.role
  return (
    <div className="flex min-h-screen bg-ground">
      <nav
        aria-label="Main menu"
        className={`box-border flex h-screen shrink-0 flex-col gap-0.5 overflow-y-auto bg-rail p-2 sticky top-0 transition-[width] ${mini ? 'w-[60px]' : 'w-[220px]'}`}
      >
        <div className={`flex items-center gap-3 pt-2 pb-4 ${mini ? 'flex-col px-0' : 'px-2.5'}`}>
          <Tinted src={emblem} label={mini ? 'Selverra' : undefined} className="h-10 w-5 bg-blush" />
          {mini ? null : (
            <div className="flex flex-col gap-1.5">
              <Tinted src={wordmark} label="Selverra" className="h-[13px] w-[94px] bg-white" />
              <span className="text-[11px] tracking-[0.18em] text-rail-mute uppercase">Leads CRM</span>
            </div>
          )}
          <button
            type="button"
            onClick={toggleMini}
            aria-label={mini ? 'Expand sidebar' : 'Collapse sidebar'}
            title={mini ? 'Expand sidebar' : 'Collapse sidebar'}
            className={`flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border-0 bg-transparent text-rail-mute hover:bg-white/5 hover:text-white ${mini ? '' : 'ml-auto'}`}
          >
            {mini ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
          </button>
        </div>

        {main.map((i, n) => (
          <Fragment key={i.route}>
            {mini ? (
              <>
                {i.section && i.section !== main[n - 1]?.section ? <span aria-hidden="true" className="mx-3 my-2 border-t border-white/10" /> : null}
                <NavLink item={i} current={route} go={go} mini />
              </>
            ) : i.section && i.section !== main[n - 1]?.section ? (
              <button
                type="button"
                aria-expanded={!folded.includes(i.section)}
                onClick={() => fold(i.section!)}
                className="flex cursor-pointer items-center justify-between border-0 bg-transparent px-2.5 pt-4 pb-1 text-left text-[10px] font-semibold tracking-[0.14em] text-rail-mute uppercase hover:text-white"
              >
                {i.section}
                <ChevronDown size={13} className={`transition-transform ${folded.includes(i.section) ? '-rotate-90' : ''}`} />
              </button>
            ) : null}
            {/* A folded section still shows the page you are on. */}
            {!mini && (!i.section || !folded.includes(i.section) || route === i.route || i.also?.includes(route)) ? (
              <NavLink item={i} current={route} go={go} />
            ) : null}
          </Fragment>
        ))}

        {foot.length ? (
          <div className="mt-auto flex flex-col gap-0.5 border-t border-white/10 pt-2">
            {foot.map((i) => (
              <NavLink key={i.route} item={i} current={route} go={go} mini={mini} />
            ))}
          </div>
        ) : null}

        <div className={`flex flex-col gap-0.5 px-2.5 pt-2 pb-0.5 ${mini ? 'hidden' : ''} ${foot.length ? '' : 'mt-auto border-t border-white/10'}`}>
          <span className="truncate text-[13px] font-semibold text-white" title={me.email}>
            {me.name}
          </span>
          <span className="text-xs text-rail-mute">
            {previewing ? `${roleName(me.role)} · previewing as ${roleName(role)}${PREVIEW.name ? ` (${PREVIEW.name})` : ""}` : `${roleName(me.role)} · ${SCOPE[role]}`}
          </span>
        </div>
      </nav>

      <main className="box-border flex min-w-0 flex-1 flex-col gap-5 p-5">
        <div className="-mb-2 flex justify-end gap-2">
          <Alerts go={go} />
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

/**
 * What needs someone now, from the data this user can see: new HNI leads today, store visits within
 * two hours still unconfirmed, and custom orders ready or due within two days.
 */
function alertsNow() {
  const out: { id: string; lead: string; text: string }[] = []
  const now = new Date()
  const hm = (d: Date) => d.toTimeString().slice(0, 5)
  for (const l of LEADS)
    if (l.when === 'today' && (l.category === 'HNI' || l.category === 'Ultra HNI'))
      out.push({ id: `hni-${l.id}`, lead: l.id, text: `New ${l.category} lead: ${l.name} (${l.rep})` })
  const soon = hm(new Date(now.getTime() + 2 * 3600e3))
  for (const v of VISITS)
    if (!v.confirmed && !v.arrived && !v.noShow && v.time >= hm(now) && v.time <= soon)
      out.push({ id: `visit-${v.id}`, lead: v.id, text: `Visit at ${v.time} not confirmed: ${v.name}` })
  const names = new Map(LEADS.map((l) => [l.id, l.name]))
  for (const o of getOrders())
    if (names.has(o.leadId) && o.stage !== 'Delivered' && (o.stage === 'Ready for Pickup' || (o.dueDate && o.dueDate <= dayIso(2))))
      out.push({
        id: `order-${o.id}`, lead: o.leadId,
        text: `${o.stage === 'Ready for Pickup' ? 'Ready for pickup' : `Due ${o.dueDate}`}: ${o.title} for ${names.get(o.leadId)}`,
      })
  // One line for all of them, so a backlog does not bury the rest; it opens Tasks.
  const late = TASKS.filter((t) => !t.done && t.due === 'overdue' && t.rep === SESSION.user?.name).length
  if (late) out.push({ id: 'overdue', lead: '', text: `${late} overdue follow-up${late > 1 ? 's' : ''}` })
  return out
}

function Alerts({ go }: { go: (r: Route) => void }) {
  const list = alertsNow()
  return (
    <details className="relative">
      <summary
        aria-label={`Alerts: ${list.length}`}
        className="flex min-h-9 cursor-pointer list-none items-center gap-1.5 rounded-[10px] border border-line bg-surface px-3 text-[13px] font-semibold text-ink [&::-webkit-details-marker]:hidden"
      >
        <Bell size={15} />
        {list.length ? <span className="rounded-full bg-plum px-1.5 text-[11px] text-white">{list.length}</span> : null}
      </summary>
      <div className="absolute right-0 z-50 mt-2 w-[340px] max-w-[90vw] rounded-xl border border-line bg-surface p-2 shadow-xl">
        {list.length ? (
          list.map((a) => (
            <button
              key={a.id}
              type="button"
              onClick={(e) => {
                e.currentTarget.closest('details')?.removeAttribute('open')
                if (!a.lead) return go('tasks')
                OPEN_LEAD.id = a.lead
                go('lead')
              }}
              className="block w-full cursor-pointer rounded-lg border-0 bg-transparent px-2.5 py-2 text-left text-[13px] text-ink hover:bg-ground"
            >
              {a.text}
            </button>
          ))
        ) : (
          <p className="m-0 px-2.5 py-2 text-[13px] text-ink-mute">Nothing needs you right now.</p>
        )}
      </div>
    </details>
  )
}

/** The "Preview as" role switch that sits in the dashboard headers. */
export function RoleSwitch({ role, setRole }: { role: Role; setRole: (r: Role) => void }) {
  if (SESSION.user?.role !== 'owner') return null
  const opts: [Role, string][] = [
    ['owner', 'Owner'],
    ['manager', 'Manager'],
    ['sales', 'Salesperson'],
    ['bdm', 'BDM'],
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
