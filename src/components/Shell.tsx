import { createPortal } from 'react-dom'
import { Fragment, useCallback, useEffect, useReducer, useRef, useState, type ReactNode } from 'react'
import { BarChart3, Bell, Bookmark, BookmarkCheck, CalendarHeart, Trash2, X, Gem, ChevronDown, LogOut, PanelLeftClose, PanelLeftOpen, Store, LifeBuoy } from 'lucide-react'
import { canAs, DOC, PREVIEW, useCrm } from '../data/db'
import { getOrders, getTickets } from '../data/crm'
import { LEADS, OPEN_LEAD, TASKS, VISITS, dayIso, leadNo } from '../data/store'
import { logout, roleName, SESSION } from '../data/auth'
import { avatar, type Lead, type Role } from '../data/types'
import {
  IconCalendar,
  IconCampaigns,
  IconDashboard,
  IconLeads,
  IconSettings,
  IconTasks,
} from './icons'
import { useDismiss } from './ui'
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
  | 'tickets'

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
  manager: 'Sees every lead, assigns to their team',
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
/** Screens with spend, analytics or prices: owner only, never a manager. */
const NOT_MANAGER: Route[] = ['campaigns', 'campaign', 'reports', 'collections']
/** May this role open the screen? Re-engagement is for owners and managers. */
export const routeOpen = (role: Role, r: Route) =>
  role === 'owner' ||
  (!(role === 'manager' && NOT_MANAGER.includes(r)) &&
    !((role === 'sales' || role === 'bdm') && (r === 'reports' || r === 'collections' || r === 'tickets')) &&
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
    { route: 'events', label: 'Events', icon: <CalendarHeart size={18} />, also: ['event'], section: 'Marketing' },
    { route: 'reports', label: 'Reports', icon: <BarChart3 size={18} />, section: 'Insights' },
    { route: 'tickets', label: 'Tickets', icon: <LifeBuoy size={18} />, badge: badge(getTickets().filter((t) => t.status !== 'resolved').length, 'open', 'alert'), section: 'Insights' },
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

type Update = { id: string; at: string; text: string; lead?: string; route?: Route }

const FEED_DAYS = 30

/**
 * What happened, newest first, worked out from the data itself (lead logs, tasks, arrivals), so nothing
 * is missed while the app is closed. Everyone: leads given to them or taken away, what others did on
 * their leads, tasks someone gave them, their tasks due in 15 minutes. Owner and managers: new leads
 * (last 3 days) and their team's visits booked, arrivals and sales.
 */
function updatesNow(): Update[] {
  const me = SESSION.user!
  const now = Date.now()
  const since = new Date(now - FEED_DAYS * 864e5).toISOString()
  const boss = me.role === 'owner' || me.role === 'manager'
  const tag = (l: Lead) => `${l.name}${l.no ? ` (${leadNo(l.no)})` : ''}`
  const out: Update[] = []
  if (boss) {
    const fresh = new Date(now - 3 * 864e5).toISOString()
    // LEADS is newest first. ponytail: the 20 newest only, so a busy day does not bury the rest.
    for (const l of LEADS.slice(0, 20))
      if (l.created >= fresh) out.push({ id: `new-${l.id}`, at: l.created, lead: l.id, text: `New lead: ${tag(l)} · ${l.campaign && l.campaign !== '—' ? l.campaign : l.source}` })
  }
  const byId = new Map(LEADS.map((l) => [l.id, l]))
  for (const [id, e] of Object.entries(DOC.leads)) {
    const l = byId.get(id)
    if (!l || !e.log?.length) continue
    let had = ''
    for (const x of e.log) {
      // "Assigned to X", "Assigned to X: their campaign", "Reassigned from A to B: …"
      const to = x.kind === 'assign' ? (x.text.split(':')[0].split(' to ').at(-1) ?? '') : ''
      const was = had
      if (to) had = to
      if (x.at < since || x.who === me.name) continue
      const push = (text: string) => out.push({ id: `log-${id}-${x.at}-${x.kind}`, at: x.at, lead: id, text })
      if (to) {
        if (to === me.name) push(`${x.who} gave you ${tag(l)}`)
        else if (was === me.name) push(to === 'Unassigned' ? `${x.who} took ${tag(l)} off you` : `${tag(l)} moved from you to ${to}`)
        continue
      }
      const moved = x.kind === 'stage' ? x.text.split('→ ').at(-1)! : ''
      const what = moved ? `moved ${tag(l)} to ${moved}` : `${x.text} · ${tag(l)}`
      if (l.rep === me.name && ['stage', 'call', 'visit', 'purchase'].includes(x.kind)) push(`${x.who}: ${what}`)
      else if (boss && (moved === 'Visit scheduled' || moved === 'Purchased' || x.kind === 'purchase' || (x.kind === 'visit' && x.text.startsWith('Arrived'))))
        push(`${x.who}: ${what}`)
    }
  }
  const today = dayIso()
  for (const t of TASKS) {
    if (t.rep !== me.name || t.done) continue
    const { by, givenAt } = t as typeof t & { by?: string; givenAt?: string }
    if (by && by !== me.name && givenAt && givenAt >= since) out.push({ id: `task-${t.id}-${givenAt}`, at: givenAt, route: 'tasks', text: `${by} gave you a task: ${t.title}` })
    if (t.date === today && t.at) {
      const warn = new Date(`${t.date}T${t.at}`).getTime() - 15 * 60e3
      if (warn <= now) out.push({ id: `due-${t.id}-${t.date}${t.at}`, at: new Date(warn).toISOString(), route: 'tasks', text: `Due at ${t.at}: ${t.title}` })
    }
  }
  return out.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 80)
}

/**
 * What this person did with the feed, per browser: everything up to upTo is read, plus single ids;
 * popped = newest update shown as a desktop alert; saved = bookmarked updates (kept as copies, so they
 * outlive the 30-day feed); hidden = deleted ids; cleared = "Clear all" time, older unsaved updates go.
 */
/** seenAlerts: the "Needs your attention" items already looked at (id + text, so a changed count shows again). */
type Seen = { upTo: string; read: string[]; popped: string; saved?: Update[]; hidden?: string[]; cleared?: string; seenAlerts?: string[] }
const alertKey = (a: { id: string; text: string }) => `${a.id}|${a.text}`
const seenKey = () => `bell.${SESSION.user!.name}`
function getSeen(): Seen {
  try {
    const s = JSON.parse(localStorage.getItem(seenKey()) ?? 'null')
    if (s?.upTo) return s
  } catch {
    /* a broken entry starts over */
  }
  // First time on this browser: start from now, not with a month of unread.
  const s = { upTo: new Date().toISOString(), read: [], popped: new Date().toISOString() }
  setSeen(s)
  return s
}
const setSeen = (s: Seen) =>
  localStorage.setItem(seenKey(), JSON.stringify({ ...s, read: s.read.slice(-300), hidden: (s.hidden ?? []).slice(-300), saved: (s.saved ?? []).slice(0, 100) }))
const patchSeen = (f: (s: Seen) => Partial<Seen>) => {
  const s = getSeen()
  setSeen({ ...s, ...f(s) })
}
const unread = (u: Update, s: Seen) => u.at > s.upTo && !s.read.includes(u.id)
const isSaved = (u: Update, s: Seen) => !!s.saved?.some((x) => x.id === u.id)
/** The feed minus deleted and cleared updates; bookmarked ones always stay. */
const visible = (all: Update[], s: Seen) =>
  all.filter((u) => isSaved(u, s) || (!s.hidden?.includes(u.id) && (!s.cleared || u.at > s.cleared)))

const since = (at: string) => {
  const m = Math.round((Date.now() - new Date(at).getTime()) / 60e3)
  return m < 1 ? 'now' : m < 60 ? `${m}m` : m < 1440 ? `${Math.round(m / 60)}h` : `${Math.round(m / 1440)}d`
}
const canPop = () => typeof Notification !== 'undefined'

/** Where the notification panel sits and how big it is, once moved or resized; kept in the browser. */
type Box = { left: number; top: number; w: number; h: number }
const BOX_KEY = 'alerts.box'
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n))
/** Keep the panel on screen and at a usable size. */
const fit = (b: Box): Box => {
  const w = clamp(b.w, 300, innerWidth - 16)
  const h = clamp(b.h, 240, innerHeight - 16)
  return { w, h, left: clamp(b.left, 8, innerWidth - w - 8), top: clamp(b.top, 8, innerHeight - h - 8) }
}
/** Beside the sidebar, at the bottom. */
const homeBox = (mini: boolean): Box => {
  const h = Math.min(560, Math.round(innerHeight * 0.8))
  return fit({ left: mini ? 68 : 228, top: innerHeight - 12 - h, w: 380, h })
}
const savedBox = (): Box | null => {
  try {
    const b = JSON.parse(localStorage.getItem(BOX_KEY) ?? 'null')
    return b && [b.left, b.top, b.w, b.h].every(Number.isFinite) ? fit(b) : null
  } catch {
    return null
  }
}

function Alerts({ go, mini }: { go: (r: Route) => void; mini: boolean }) {
  const version = useCrm()
  const [, redraw] = useReducer((x: number) => x + 1, 0)
  const [show, setShow] = useState(false)
  const [tab, setTab] = useState<'all' | 'unread' | 'saved'>('all')
  const box = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  // null: the default spot beside the sidebar. Set once the person drags or resizes the panel.
  const [place, setPlace] = useState<Box | null>(savedBox)
  const rect = place ?? homeBox(mini)
  useEffect(() => {
    if (place) localStorage.setItem(BOX_KEY, JSON.stringify(place))
    else localStorage.removeItem(BOX_KEY)
  }, [place])
  // Keep it on screen when the window shrinks.
  useEffect(() => {
    const onResize = () => setPlace((p) => (p ? fit(p) : p))
    addEventListener('resize', onResize)
    return () => removeEventListener('resize', onResize)
  }, [])
  /**
   * Drag the title bar to move, or the top-right grip to resize: there the bottom-left corner stays put,
   * so the panel grows right and up from where it sits beside the sidebar.
   */
  const drag = (resize: boolean) => (e: React.PointerEvent) => {
    if (e.button !== 0 || (!resize && (e.target as HTMLElement).closest('button'))) return
    e.preventDefault()
    e.stopPropagation()
    const start = { x: e.clientX, y: e.clientY, ...rect }
    const bottom = start.top + start.h
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - start.x
      const dy = ev.clientY - start.y
      if (!resize) return setPlace(fit({ ...start, left: start.left + dx, top: start.top + dy }))
      const w = clamp(start.w + dx, 300, innerWidth - start.left - 8)
      const h = clamp(start.h - dy, 240, bottom - 8)
      setPlace({ left: start.left, top: bottom - h, w, h })
    }
    const up = () => {
      removeEventListener('pointermove', move)
      removeEventListener('pointerup', up)
    }
    addEventListener('pointermove', move)
    addEventListener('pointerup', up)
  }
  const hide = useCallback(() => setShow(false), [])
  useDismiss(box, show, hide, panel)
  const list = alertsNow()
  const seen = getSeen()
  const feed = visible(updatesNow(), seen)
  const fresh = feed.filter((u) => unread(u, seen))
  const saved = seen.saved ?? []
  const shown = tab === 'saved' ? saved : tab === 'unread' ? fresh : feed
  const open = (to: { lead?: string; route?: Route }) => {
    setShow(false)
    if (!to.lead) return go(to.route ?? 'tasks')
    OPEN_LEAD.id = to.lead
    go('lead')
  }
  const act = (f: (s: Seen) => Partial<Seen>) => {
    patchSeen(f)
    redraw()
  }

  // Desktop alerts for updates newer than the last one shown, while the app is open in a tab.
  useEffect(() => {
    const s = getSeen()
    const news = visible(updatesNow(), s).filter((u) => u.at > s.popped && unread(u, s))
    if (!news.length) return
    setSeen({ ...s, popped: news[0].at })
    if (!canPop() || Notification.permission !== 'granted') return
    for (const u of news.length > 3 ? [{ ...news[0], text: `${news.length} new updates`, lead: undefined, route: undefined }] : news) {
      const n = new Notification('Salvera', { body: u.text, tag: u.id })
      n.onclick = () => {
        window.focus()
        patchSeen((x) => ({ read: [...x.read, u.id] }))
        if (u.lead || u.route) open(u)
        n.close()
      }
    }
  }, [version])
  // Times like "5m" and due-soon tasks move on without new data.
  useEffect(() => {
    const t = setInterval(redraw, 60e3)
    return () => clearInterval(t)
  }, [])

  // Attention items stay listed while they hold, but count in the badge only until the panel is opened.
  const newAlerts = list.filter((a) => !(seen.seenAlerts ?? []).includes(alertKey(a)))
  const count = newAlerts.length + fresh.length
  const head = 'm-0 px-3 pt-1 pb-1.5 text-[11px] font-semibold tracking-[0.06em] text-ink-mute uppercase'
  const small = 'cursor-pointer rounded-md border-0 bg-transparent px-2 py-1 text-xs font-semibold text-plum hover:bg-ground'
  const icon = 'flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-ink-mute hover:bg-well hover:text-ink'
  return (
    <div ref={box}>
      <button
        type="button"
        aria-label={`Notifications: ${count}`}
        aria-expanded={show}
        aria-haspopup="dialog"
        title="Notifications"
        onClick={() => {
          if (!show && newAlerts.length) act(() => ({ seenAlerts: list.map(alertKey) }))
          setShow(!show)
        }}
        className={`relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border-0 hover:bg-white/10 hover:text-white ${show ? 'bg-white/10 text-white' : 'bg-transparent text-rail-mute'}`}
      >
        <Bell size={15} />
        {count ? (
          <span className="absolute -top-0.5 -right-0.5 min-w-4 rounded-full bg-blush px-1 text-center text-[10px] leading-4 font-semibold text-rail">
            {count > 99 ? '99+' : count}
          </span>
        ) : null}
      </button>
      {/* Fixed beside the sidebar, above the page, so the sidebar's scroll box does not clip it and it does not push layout. */}
      {show ? createPortal(
        <div
          ref={panel}
          role="dialog"
          aria-label="Notifications"
          style={{ left: rect.left, top: rect.top, width: rect.w, height: rect.h }}
          className="fixed z-[70] flex flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-2xl"
        >
          <span
            onPointerDown={drag(true)}
            aria-hidden="true"
            title="Drag to resize"
            className="absolute top-0 right-0 z-10 h-4 w-4 cursor-nesw-resize touch-none"
          >
            <svg viewBox="0 0 16 16" className="h-4 w-4 text-ink-mute">
              <path d="M6 2h8v8M10 2h4v4" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
            </svg>
          </span>
          <div
            onPointerDown={drag(false)}
            onDoubleClick={() => setPlace(null)}
            title="Drag to move · drag the top-right corner to resize · double-click to reset"
            className="flex cursor-move touch-none items-center justify-between border-b border-line-soft px-3 py-2.5 select-none"
          >
            <span className="text-sm font-semibold text-ink">Notifications</span>
            <button type="button" aria-label="Close notifications" onClick={hide} className={icon}>
              <X size={15} />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto py-2">
            {list.length ? (
              <section className="mx-2 mb-2 rounded-lg bg-ground p-1.5">
                <p className={head}>Needs your attention · {list.length}</p>
                {list.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => open(a)}
                    className="flex w-full cursor-pointer items-start gap-2 rounded-md border-0 bg-transparent px-2 py-1.5 text-left text-[13px] text-ink hover:bg-surface"
                  >
                    <span aria-hidden="true" className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-bad" />
                    <span className="min-w-0 flex-1">{a.text}</span>
                  </button>
                ))}
              </section>
            ) : null}

            <div className="flex items-center gap-1 px-3 pb-2">
              <div role="tablist" aria-label="Show" className="flex gap-0.5 rounded-lg bg-chip p-0.5">
                {(
                  [
                    ['all', `All`],
                    ['unread', `Unread${fresh.length ? ` ${fresh.length}` : ''}`],
                    ['saved', `Saved${saved.length ? ` ${saved.length}` : ''}`],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={tab === id}
                    onClick={() => setTab(id)}
                    className={`cursor-pointer rounded-md border-0 px-2.5 py-1 text-xs ${tab === id ? 'bg-surface font-semibold text-ink shadow-sm' : 'bg-transparent font-medium text-ink-soft'}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <span className="flex-1" />
              {fresh.length ? (
                <button type="button" onClick={() => act(() => ({ upTo: new Date().toISOString(), read: [] }))} className={small}>
                  Mark all read
                </button>
              ) : null}
              {tab !== 'saved' && feed.some((u) => !isSaved(u, seen)) ? (
                <button type="button" onClick={() => act(() => ({ cleared: new Date().toISOString(), upTo: new Date().toISOString(), read: [] }))} className={small}>
                  Clear all
                </button>
              ) : null}
            </div>
            {canPop() && Notification.permission === 'default' ? (
              <button
                type="button"
                onClick={() => Notification.requestPermission().then(redraw)}
                className="mx-3 mb-2 cursor-pointer rounded-md border border-line bg-ground px-2.5 py-1.5 text-xs font-semibold text-ink hover:bg-well"
              >
                Turn on desktop alerts
              </button>
            ) : null}
            {shown.length ? (
              <ul className="m-0 flex list-none flex-col gap-0.5 px-2 p-0">
                {shown.map((u) => {
                  const isNew = unread(u, seen)
                  const keep = isSaved(u, seen)
                  return (
                    <li key={u.id} className={`group/n flex items-start gap-1 rounded-lg pr-1 ${isNew ? 'bg-plum/[0.06]' : ''} hover:bg-ground`}>
                      <button
                        type="button"
                        onClick={() => {
                          patchSeen((x) => ({ read: [...x.read, u.id] }))
                          open(u)
                        }}
                        className="flex min-w-0 flex-1 cursor-pointer items-start gap-2 border-0 bg-transparent py-2 pl-2.5 text-left text-[13px]"
                      >
                        <span aria-hidden="true" className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${isNew ? 'bg-plum' : 'border border-line bg-transparent'}`} />
                        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                          <span className={isNew ? 'font-semibold text-ink' : 'text-ink-soft'}>
                            {isNew ? <span className="sr-only">Unread: </span> : null}
                            {u.text}
                          </span>
                          <span className="text-[11px] text-ink-mute">{since(u.at)} ago{isNew ? '' : ' · read'}</span>
                        </span>
                      </button>
                      <span className="flex shrink-0 gap-0.5 pt-1.5">
                        <button
                          type="button"
                          aria-label={keep ? 'Remove bookmark' : 'Bookmark'}
                          aria-pressed={keep}
                          title={keep ? 'Remove bookmark' : 'Bookmark'}
                          onClick={() => act((x) => ({ saved: keep ? (x.saved ?? []).filter((y) => y.id !== u.id) : [u, ...(x.saved ?? [])] }))}
                          className={`${icon} ${keep ? 'text-plum' : ''}`}
                        >
                          {keep ? <BookmarkCheck size={14} /> : <Bookmark size={14} />}
                        </button>
                        <button
                          type="button"
                          aria-label="Delete notification"
                          title="Delete"
                          onClick={() =>
                            act((x) => ({ hidden: [...(x.hidden ?? []), u.id], read: [...x.read, u.id], saved: (x.saved ?? []).filter((y) => y.id !== u.id) }))
                          }
                          className={icon}
                        >
                          <Trash2 size={14} />
                        </button>
                      </span>
                    </li>
                  )
                })}
              </ul>
            ) : (
              <p className="m-0 px-3 py-6 text-center text-[13px] text-ink-mute">
                {tab === 'saved' ? 'Bookmark an update to keep it here.' : tab === 'unread' ? 'You are all caught up.' : `No updates in the last ${FEED_DAYS} days.`}
              </p>
            )}
          </div>
        </div>,
        document.body,
      )
      : null}
    </div>
  )
}
