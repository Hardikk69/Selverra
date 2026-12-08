import { Fragment, useState, type ReactNode } from 'react'
import { BarChart3, Bell, CalendarHeart, Gem, ChevronDown, LogOut, PanelLeftClose, PanelLeftOpen, Repeat, Store } from 'lucide-react'
import { canAs, DOC, PREVIEW } from '../data/db'
import { getOrders } from '../data/crm'
import { LEADS, OPEN_LEAD, TASKS, VISITS, dayIso } from '../data/store'
import { logout, roleName, SESSION } from '../data/auth'
import { avatar, type Role } from '../data/types'
import {
  IconCalendar,
  IconCampaigns,
  IconDashboard,
  IconLeads,
  IconSettings,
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

/** The Settings tab to open next, set before go('settings'). */
export const SETTINGS_TAB = { tab: '' }

export type Route =
  | 'dashboard'
  | 'leads'
  | 'kanban'
  | 'lead'
  | 'reengage'
  | 'campaigns'
  | 'campaign'
  | 'tasks'
  | 'calendar'
  | 'settings'
  | 'visits'
  | 'reports'
  | 'events'
  | 'event'
  | 'collections'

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
  tasks: 'tasks', settings: 'settings', events: 'events', event: 'events',
}
/** May this role open the screen? Re-engagement and reports are for owners and managers. */
export const routeOpen = (role: Role, r: Route) =>
  role === 'owner' ||
  (!((role === 'sales' || role === 'bdm') && (r === 'reengage' || r === 'reports' || r === 'collections')) &&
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
        { route: 'visits', label: 'Studio visits', icon: <Store size={18} />, section: 'Showroom' },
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
        { route: 'visits', label: 'Studio visits', icon: <Store size={18} />, section: 'Showroom' },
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
    { route: 'visits', label: 'Studio visits', icon: <Store size={18} />, section: 'Showroom' },
    { route: 'collections', label: 'Collections', icon: <Gem size={18} />, section: 'Showroom' },
    { route: 'campaigns', label: 'Campaigns', icon: <IconCampaigns />, also: ['campaign'], section: 'Marketing' },
    { route: 'reengage', label: 'Re-engagement', icon: <Repeat size={18} />, section: 'Marketing' },
    { route: 'events', label: 'Events', icon: <CalendarHeart size={18} />, also: ['event'], section: 'Marketing' },
    { route: 'reports', label: 'Reports', icon: <BarChart3 size={18} />, section: 'Insights' },
  ]
  const foot: NavItem[] = [{ route: 'settings', label: 'Settings', icon: <IconSettings /> }]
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
  return (
    <div className="flex min-h-screen bg-ground">
      <nav
        aria-label="Main menu"
        className={`box-border flex h-screen shrink-0 flex-col gap-0.5 overflow-y-auto bg-rail p-2 sticky top-0 transition-[width] ${mini ? 'w-[60px]' : 'w-[220px]'}`}
      >
        <div className={`flex items-center gap-2.5 pt-1.5 pb-3 ${mini ? 'flex-col px-0' : 'px-2.5'}`}>
          <Tinted src={emblem} label={mini ? 'Selverra' : undefined} className="h-8 w-4 bg-blush" />
          {mini ? null : (
            <div className="flex flex-col gap-1">
              <Tinted src={wordmark} label="Selverra" className="h-[11px] w-[80px] bg-white" />
              <span className="text-[10px] tracking-[0.18em] text-rail-mute uppercase">Leads CRM</span>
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

        <ProfileCard role={role} mini={mini} go={go} withTop={!foot.length} />
      </nav>

      <main className="box-border flex min-w-0 flex-1 flex-col gap-5 p-5">
        {children}
      </main>
    </div>
  )
}

/**
 * The signed-in person's card at the foot of the sidebar: who they are, their alerts, and sign out.
 * Owners previewing another role see that said, so nobody mistakes the preview for their real access.
 */
function ProfileCard({ role, mini, go, withTop }: { role: Role; mini: boolean; go: (r: Route) => void; withTop: boolean }) {
  const me = SESSION.user!
  const [initials, bg] = avatar(me.name)
  const previewing = role !== me.role
  return (
    <div className={`flex flex-col gap-2 pt-2 ${withTop ? 'mt-auto border-t border-white/10' : ''}`}>
      <div className={`flex items-center gap-2.5 rounded-2xl bg-white/[0.07] ring-1 ring-white/10 ${mini ? 'flex-col p-1.5' : 'p-2'}`}>
        <span
          aria-hidden="true"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[13px] font-semibold text-white shadow-[inset_0_0_0_1px_rgba(255,255,255,0.25)]"
          style={{ background: bg }}
          title={mini ? `${me.name} · ${roleName(me.role)}` : undefined}
        >
          {initials}
        </span>
        {mini ? null : (
          <span className="flex min-w-0 flex-1 flex-col leading-tight">
            <span className="truncate text-[13px] font-semibold text-white" title={me.email}>
              {me.name}
            </span>
            <span className="truncate text-[11px] text-rail-mute" title={SCOPE[role]}>
              {previewing ? `Previewing ${roleName(role)}${PREVIEW.name ? ` (${PREVIEW.name})` : ''}` : roleName(me.role)}
            </span>
          </span>
        )}
        <span className={`flex shrink-0 items-center gap-0.5 ${mini ? 'flex-col' : ''}`}>
          <Alerts go={go} mini={mini} />
          <button
            type="button"
            onClick={() => logout()}
            aria-label="Sign out"
            title="Sign out"
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent text-rail-mute hover:bg-white/10 hover:text-white"
          >
            <LogOut size={15} />
          </button>
        </span>
      </div>
    </div>
  )
}

type Alert = { id: string; text: string; lead?: string; route?: Route }

/**
 * What needs this person now, from the data they can see. Everyone: new HNI leads today, studio visits
 * within two hours still unconfirmed, custom orders ready or due within two days, overdue follow-ups.
 * Managers: new leads waiting to be assigned. Owners: leads past the assignment alert time.
 * Salespeople: new leads given to them and tasks due within the hour.
 */
function alertsNow(): Alert[] {
  const out: Alert[] = []
  const me = SESSION.user!
  const now = new Date()
  const hm = (d: Date) => d.toTimeString().slice(0, 5)
  const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`
  const waiting = LEADS.filter((l) => l.rep === 'Unassigned' && l.stage === 'New lead')
  if (me.role === 'manager' && waiting.length)
    out.push({ id: 'assign', route: 'dashboard', text: `${plural(waiting.length, 'new lead')} waiting for you to assign` })
  if (me.role === 'owner') {
    const a = DOC.settings.assign
    const late = waiting.filter((l) => now.getTime() - new Date(l.created).getTime() > a.slaMins * 60e3).length
    if (late) out.push({ id: 'sla', route: 'leads', text: `${plural(late, 'lead')} unassigned for over ${a.slaMins} minutes` })
  }
  if (me.role === 'sales' || me.role === 'bdm') {
    const fresh = LEADS.filter((l) => l.rep === me.name && l.stage === 'New lead').length
    if (fresh) out.push({ id: 'fresh', route: 'leads', text: `${plural(fresh, 'new lead')} given to you, not contacted yet` })
    const soonTask = hm(new Date(now.getTime() + 3600e3))
    const due = TASKS.filter((t) => !t.done && t.rep === me.name && t.date === dayIso() && t.at && t.at >= hm(now) && t.at <= soonTask).length
    if (due) out.push({ id: 'due', route: 'tasks', text: `${plural(due, 'task')} due within the hour` })
  }
  for (const l of LEADS)
    if (l.when === 'today' && (l.category === 'HNI' || l.category === 'Ultra HNI'))
      out.push({ id: `hni-${l.id}`, lead: l.id, text: `New ${l.category} lead: ${l.name} (${l.rep})` })
  const soon = hm(new Date(now.getTime() + 2 * 3600e3))
  for (const v of VISITS)
    if (!v.confirmed && !v.arrived && !v.noShow && v.time >= hm(now) && v.time <= soon)
      out.push({ id: `visit-${v.id}`, route: 'visits', text: `Studio visit at ${v.time} not confirmed: ${v.name}` })
  const names = new Map(LEADS.map((l) => [l.id, l.name]))
  for (const o of getOrders())
    if (names.has(o.leadId) && o.stage !== 'Delivered' && (o.stage === 'Ready for Pickup' || (o.dueDate && o.dueDate <= dayIso(2))))
      out.push({
        id: `order-${o.id}`, lead: o.leadId,
        text: `${o.stage === 'Ready for Pickup' ? 'Ready for pickup' : `Due ${o.dueDate}`}: ${o.title} for ${names.get(o.leadId)}`,
      })
  // One line for all of them, so a backlog does not bury the rest. Owners and managers see their whole team's.
  const late = TASKS.filter((t) => !t.done && t.due === 'overdue' && (me.role === 'owner' || me.role === 'manager' || t.rep === me.name)).length
  if (late) out.push({ id: 'overdue', route: 'tasks', text: `${plural(late, 'overdue follow-up')}` })
  return out
}

function Alerts({ go, mini }: { go: (r: Route) => void; mini: boolean }) {
  const list = alertsNow()
  return (
    <details className="group">
      <summary
        aria-label={`Notifications: ${list.length}`}
        title="Notifications"
        className="relative flex h-8 w-8 cursor-pointer list-none items-center justify-center rounded-full text-rail-mute hover:bg-white/10 hover:text-white group-open:bg-white/10 group-open:text-white [&::-webkit-details-marker]:hidden"
      >
        <Bell size={15} />
        {list.length ? (
          <span className="absolute -top-0.5 -right-0.5 min-w-4 rounded-full bg-blush px-1 text-center text-[10px] leading-4 font-semibold text-rail">
            {list.length}
          </span>
        ) : null}
      </summary>
      {/* Fixed, so the sidebar's scroll box does not clip it. */}
      <div className={`fixed bottom-3 z-50 max-h-[70vh] w-[340px] max-w-[90vw] overflow-y-auto rounded-xl border border-line bg-surface p-2 shadow-xl ${mini ? 'left-[68px]' : 'left-[228px]'}`}>
        <p className="m-0 px-2.5 pt-1 pb-1.5 text-[11px] font-semibold tracking-[0.06em] text-ink-mute uppercase">Needs your attention</p>
        {list.length ? (
          list.map((a) => (
            <button
              key={a.id}
              type="button"
              onClick={(e) => {
                e.currentTarget.closest('details')?.removeAttribute('open')
                if (!a.lead) return go(a.route ?? 'tasks')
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
