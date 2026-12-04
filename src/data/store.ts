// The app's data. src/data/meta.ts fills the Meta parts (leads, campaigns, ad sets,
// sync status) before the app renders. Tasks, visits, team and people have no
// source yet: they stay empty until the CRM has a backend.
import type { Score } from '../../server/score'
import type { AdSet, Campaign, Lead, Stage, Task } from './types'

export type Period = 'today' | 'week' | 'month' | 'all'

export const TODAY = new Date().toLocaleDateString('en-IN', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
})

export const LEADS: Lead[] = []
export const CAMPAIGNS: Campaign[] = []
export const AD_SETS: AdSet[] = []
export const TASKS: Task[] = []
/** AI genuineness scores by lead id. src/data/score.ts fills it at startup and after each check. */
export const SCORES: Record<string, Score> = {}

/** Today's store visits. */
export const VISITS: { time: string; name: string; collection: string; rep: string; confirmed: boolean }[] = []

/** Per-salesperson figures behind the manager dashboard's team table. */
export const TEAM: {
  rep: string
  leads: number
  replyMins: number
  visits: number
  target: number
  won: number
  value: number
  late: number
}[] = []

export const TEAMS: { name: string; manager: string; members: string[]; collections: string[] }[] = []

export const MEMBERS: {
  name: string
  role: 'Owner' | 'Manager' | 'Salesperson'
  team: string
  email: string
  active: boolean
}[] = []

/** Active salespeople's names. Filled from the staff accounts by setMembers in data/auth.ts before the app renders. */
export const SALESPEOPLE: string[] = []

/** Meta sync state for Settings → Connections and the Campaigns header. */
export const SYNC = {
  live: false,
  warnings: [] as string[],
  lastSync: 'Never',
  nextSync: '—',
  account: 'Not connected',
  pages: [] as string[],
  forms: [] as { name: string; page: string; leads: number; mapped: boolean }[],
  history: [] as { at: string; pulled: number; status: 'ok' | 'warn'; note: string }[],
}

/** Campaign and lead the detail screens show; set when one is clicked. */
export const OPEN_CAMPAIGN = { id: '' }
export const OPEN_LEAD = { id: '' }

export const PERIOD_LABEL: Record<Period, string> = {
  today: 'today',
  week: 'this week',
  month: 'this month',
  all: 'all time',
}

export const inPeriod = (l: Lead, p: Period) =>
  p === 'all' ? true : p === 'today' ? l.when === 'today' : p === 'week' ? l.when === 'today' || l.when === 'week' : l.when !== 'older'

/** Distinct campaign / ad set names across the leads, for filter dropdowns. */
export const leadValues = (k: 'campaign' | 'adset') => [...new Set(LEADS.map((l) => l[k]))]

export const AD_FORMAT_COLOR: Record<AdSet['ads'][number]['format'], string> = {
  Reel: '#7A3B4A',
  Carousel: '#355E7A',
  Image: '#5B6B2E',
  Video: '#7A5A1F',
}

const time = (d: Date) => d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })
const day = (d: Date) => d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })

/** The CRM fields every lead shares, from when it arrived. */
export function leadBase(createdTime: string) {
  const created = new Date(createdTime)
  const now = new Date()
  const today = new Date(now).setHours(0, 0, 0, 0)
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime()
  const t = created.getTime()
  return {
    stage: 'New lead' as Stage,
    status: 'Warm' as Lead['status'],
    rep: 'Unassigned',
    received: t >= today ? `Today, ${time(created)}` : day(created),
    created: created.toISOString(),
    when: (t >= today ? 'today' : now.getTime() - t < 7 * 864e5 ? 'week' : t >= monthStart ? 'month' : 'older') as Lead['when'],
    next: 'Not contacted yet',
    late: false,
  }
}

/**
 * Leads added by hand or imported. Kept in this browser's localStorage and put back after
 * every Meta sync. ponytail: one browser only; move to the CRM database once there is one.
 */
const KEPT = 'crm.addedLeads'
const kept = (): Lead[] => {
  try {
    return JSON.parse(localStorage.getItem(KEPT) ?? '[]')
  } catch {
    return []
  }
}

/** Put the kept leads back into LEADS, with their "received" and date bucket worked out for today. */
export function restoreAddedLeads() {
  const ids = new Set(LEADS.map((l) => l.id))
  const back = kept()
    .filter((l) => !ids.has(l.id))
    .map((l) => ({ ...l, received: leadBase(l.created).received, when: leadBase(l.created).when }))
  LEADS.push(...back)
  LEADS.sort((a, b) => b.created.localeCompare(a.created))
}

/** Add or update leads made in the CRM, and keep them. */
export function saveAddedLeads(leads: Lead[]) {
  const mine = new Map(kept().map((l) => [l.id, l]))
  for (const l of leads) {
    mine.set(l.id, l)
    const i = LEADS.findIndex((x) => x.id === l.id)
    if (i >= 0) LEADS[i] = l
    else LEADS.unshift(l)
  }
  localStorage.setItem(KEPT, JSON.stringify([...mine.values()]))
}

/** Last 10 digits, so +91 98250 12345 and 9825012345 count as the same phone. */
export const phoneKey = (p: string) => p.replace(/\D/g, '').slice(-10)

/** The columns of an export, and one lead as a row. moved = stage changes made in the CRM. */
export const EXPORT_COLUMNS = [
  'Name', 'Meta name', 'Phone', 'Email', 'Source', 'Campaign', 'Ad set', 'Collection',
  'Stage', 'Status', 'Salesperson', 'Received', 'Next step', 'Form answers', 'Messages', 'AI genuineness',
]
export const leadRow = (l: Lead, moved: Record<string, Stage> = {}) => [
  l.name, l.metaName, l.phone === 'No phone' ? '' : l.phone, l.email, l.source, l.campaign,
  l.adset === '—' ? '' : l.adset, l.collection === '—' ? '' : l.collection, moved[l.id] ?? l.stage,
  l.status, l.rep, new Date(l.created).toLocaleString('en-IN'), l.next,
  l.answers.map(([q, a]) => `${q}: ${a}`).join('\n'),
  l.thread.map((m) => `${m.me ? 'You' : l.name}: ${m.text}`).join('\n'),
  SCORES[l.id] ? `${SCORES[l.id].label} (${SCORES[l.id].score}/100)` : 'Not checked',
]

/** The Leads filters, shared by the Leads page and the export dialog. from/to are YYYY-MM-DD, used with 'Custom range'. */
export type LeadFilters = {
  date: string
  from: string
  to: string
  campaign: string
  adset: string
  source: string
  stage: string
  status: string
  rep: string
  collection: string
  /** AI genuineness labels, comma-separated; '' = every lead. */
  ai: string
}
export const NO_FILTERS: LeadFilters = {
  date: 'All time',
  from: '',
  to: '',
  campaign: 'All',
  adset: 'All',
  source: 'All',
  stage: 'All',
  status: 'All',
  rep: 'All',
  collection: 'All',
  ai: '',
}
const DATE_SCOPE: Record<string, Lead['when'][]> = {
  Today: ['today'],
  'This week': ['today', 'week'],
  'This month': ['today', 'week', 'month'],
}
/** The day a lead arrived, in local time, as YYYY-MM-DD. */
const localDayCache = new Map<string, string>()
const localDay = (iso: string) => {
  let d = localDayCache.get(iso)
  if (!d) {
    d = new Date(iso).toLocaleDateString('en-CA')
    localDayCache.set(iso, d)
  }
  return d
}

export function matchesFilters(l: Lead, f: LeadFilters) {
  const scope = DATE_SCOPE[f.date]
  const day = f.date === 'Custom range' ? localDay(l.created) : ''
  return (
    (!scope || scope.includes(l.when)) &&
    (!f.from || !day || day >= f.from) &&
    (!f.to || !day || day <= f.to) &&
    (f.campaign === 'All' || l.campaign === f.campaign) &&
    (f.adset === 'All' || l.adset === f.adset) &&
    (f.source === 'All' || l.source === f.source) &&
    (f.stage === 'All' || l.stage === f.stage) &&
    (f.status === 'All' || l.status === f.status) &&
    (f.rep === 'All' || l.rep === f.rep) &&
    (f.collection === 'All' || l.collection === f.collection) &&
    (!f.ai || (!!SCORES[l.id] && f.ai.split(',').includes(SCORES[l.id].label)))
  )
}

/** Local YYYY-MM-DD, offset by some days from today. */
export const dayIso = (plusDays = 0) => {
  const d = new Date()
  d.setDate(d.getDate() + plusDays)
  return d.toLocaleDateString('en-CA')
}

/** due bucket and display time for a dated task, as the dashboards and Calendar read them. */
export function taskWhen(date: string, at: string): Pick<Task, 'due' | 'time'> {
  const today = dayIso()
  if (date < today) return { due: 'overdue', time: at }
  if (date === today) return { due: 'today', time: at }
  const d = new Date(date + 'T00:00')
  return { due: 'upcoming', time: `${d.toLocaleDateString('en-IN', { weekday: 'short' })} ${d.getDate()} · ${at}` }
}

/**
 * Tasks made in the CRM, kept in this browser's localStorage. Buckets are worked out again on
 * every load, so yesterday's "today" task shows as overdue.
 * ponytail: one browser only; move to the CRM database once there is one.
 */
const TASK_KEY = 'crm.tasks'
function loadTasks(): Task[] {
  try {
    const saved: Task[] = JSON.parse(localStorage.getItem(TASK_KEY) ?? '[]')
    return saved.map((t) => (t.date && t.at ? { ...t, ...taskWhen(t.date, t.at) } : t))
  } catch {
    return []
  }
}

// Here, not at TASKS above: loadTasks needs TASK_KEY and dayIso, which are defined just above.
TASKS.push(...loadTasks())

/** Replace the task list and keep it. */
export function saveTasks(next: Task[]) {
  TASKS.splice(0, TASKS.length, ...next)
  localStorage.setItem(TASK_KEY, JSON.stringify(next))
}
