// The app's data. src/data/meta.ts fills the Meta parts (leads, campaigns, ad sets,
// sync status) before the app renders; data/db.ts lays the CRM doc (stages, owners,
// tasks, visits, purchases) over them.
import type { Score } from '../../server/score'
import { leadNo } from '../../server/crm.ts'
export { leadNo }
import type { AdSet, Campaign, Lead, Stage, Task } from './types'

/** A preset, or a custom range as 'YYYY-MM-DD~YYYY-MM-DD' (either end may be empty). */
export type Period = 'today' | 'week' | 'month' | 'all' | `${string}~${string}`

export const TODAY = new Date().toLocaleDateString('en-IN', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
})

export const LEADS: Lead[] = []
/** What a lead's Meta form said beyond name, phone and email, by lead id (src/data/meta.ts formInfo). */
export type FormInfo = Partial<Record<'city' | 'address' | 'occasion' | 'budget' | 'birthday' | 'anniversary' | 'interest', string>>
export const FORM_INFO = new Map<string, FormInfo>()
export const CAMPAIGNS: Campaign[] = []
/** Each campaign's Meta numbers per day, last 90 days (server/meta.ts), for date ranges on the Campaigns page. */
export const DAILY: { campaignId: string; day: string; spend: number; impressions: number; clicks: number; leads: number }[] = []
export const AD_SETS: AdSet[] = []
export const TASKS: Task[] = []
/** AI genuineness scores by lead id. src/data/score.ts fills it at startup and after each check. */
export const SCORES: Record<string, Score> = {}

/** Today's studio visits. */
export const VISITS: {
  id: string
  time: string
  name: string
  collection: string
  rep: string
  confirmed: boolean
  arrived: boolean
  noShow: boolean
}[] = []

export const TEAMS: { name: string; manager: string; members: string[]; collections: string[] }[] = []

export const MEMBERS: {
  name: string
  role: 'Owner' | 'Manager' | 'Salesperson' | 'BDM'
  team: string
  email: string
  active: boolean
}[] = []

/** The manager a salesperson reports to (MEMBERS team), or '' for none. */
export const managerOf = (rep: string) => {
  const t = MEMBERS.find((m) => m.name === rep && m.role === 'Salesperson')?.team
  return t && t !== '—' ? t : ''
}
/** Does this salesperson report to that manager (one of possibly several)? */
export const reportsTo = (rep: string, manager: string) => managerOf(rep).split(', ').includes(manager)
/** Active managers' names, for the manager filters. */
export const managers = () => MEMBERS.filter((m) => m.role === 'Manager' && m.active).map((m) => m.name)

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
/** no: the SLN number from a #/lead/SLN-0007 link, used when id is empty. */
export const OPEN_LEAD = { id: '', no: '' }
/** A lead's own page, by its SLN number once it has one (else its id): what #/lead/... links open. */
export const leadLink = (l: { id: string; no?: number }) => `${location.origin}/#/lead/${l.no ? leadNo(l.no) : l.id}`
export const OPEN_EVENT = { id: '' }
/** Salesperson the Tasks page's quick add starts assigned to ("+ Task" on the team dashboard), and whose tasks it opens on. */
export const TASK_FOR = { rep: '', whose: '' }

const PERIOD_LABEL: Record<string, string> = {
  today: 'today',
  week: 'this week',
  month: 'this month',
  all: 'all time',
}
const short = (d: string) => new Date(d + 'T00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
/** "this week", or "1 Dec – 7 Dec" for a custom range. */
export function periodLabel(p: Period) {
  if (PERIOD_LABEL[p]) return PERIOD_LABEL[p]
  const [from, to] = p.split('~')
  return from && to ? `${short(from)} – ${short(to)}` : from ? `since ${short(from)}` : to ? `until ${short(to)}` : 'all time'
}

export const inPeriod = (l: Lead, p: Period) => {
  if (p.includes('~')) {
    const [from, to] = p.split('~')
    const day = localDay(l.created)
    return (!from || day >= from) && (!to || day <= to)
  }
  return p === 'all' ? true : p === 'today' ? l.when === 'today' : p === 'week' ? l.when === 'today' || l.when === 'week' : l.when !== 'older'
}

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

// Leads added by hand and tasks are saved through the CRM doc (data/db.ts).
export { saveAddedLeads, saveTasks } from './db'

/**
 * A guest from an event's Excel guest-list import (Events → Import guests): no AI replies (and, not being from Instagram or Facebook, no AI genuineness).
 * ponytail: known by the id the import gives (crm-<stamp>-g<row>); store a flag on the lead if that id format changes.
 */
export const isEventImport = (l: Pick<Lead, 'id' | 'source'>) => l.source === 'Event guest' && /^crm-[0-9a-z]+-g\d+$/.test(l.id)
/** AI genuineness is for leads from Instagram or Facebook only: forms, DMs, Messenger, comments. */
export const aiChecks = (l: Pick<Lead, 'source'>) => /instagram|facebook/i.test(l.source)
/** A lead's AI genuineness score, or undefined for a lead not from Instagram or Facebook. */
export const scoreOf = (l: Pick<Lead, 'id' | 'source'>) => (aiChecks(l) ? SCORES[l.id] : undefined)

/** Last 10 digits, so +91 98250 12345 and 9825012345 count as the same phone. */
export const phoneKey = (p: string) => p.replace(/\D/g, '').slice(-10)

/** The columns of an export, and one lead as a row. */
export const EXPORT_COLUMNS = [
  'Lead no.', 'Name', 'Meta name', 'Phone', 'Email', 'Source', 'Campaign', 'Ad set', 'Collection',
  'Stage', 'Status', 'Salesperson', 'Received', 'Next step', 'Form answers', 'Messages', 'AI genuineness',
]
export const leadRow = (l: Lead) => [
  leadNo(l.no), l.name, l.metaName, l.phone === 'No phone' ? '' : l.phone, l.email, l.source, l.campaign,
  l.adset === '—' ? '' : l.adset, l.collection === '—' ? '' : l.collection, l.stage,
  l.status, l.rep, new Date(l.created).toLocaleString('en-IN'), l.next,
  l.answers.map(([q, a]) => `${q}: ${a}`).join('\n'),
  l.thread.map((m) => `${m.me ? 'You' : l.name}: ${m.text}`).join('\n'),
  scoreOf(l) ? `${scoreOf(l)!.label} (${scoreOf(l)!.score}/100)` : aiChecks(l) ? 'Not checked' : '',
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
  /** Manager name: leads of the salespeople under them. */
  manager: string
  collection: string
  /** AI genuineness labels, comma-separated; '' = every lead. */
  ai: string
  /** Regular / HNI / Ultra HNI. */
  category: string
  /** Event id, or 'All'. */
  event: string
  /** 'Active' (no decision, the default), 'Not interested', 'Future contact' or 'All'. */
  decision?: string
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
  manager: 'All',
  collection: 'All',
  ai: '',
  category: 'All',
  event: 'All',
  decision: 'Active',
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
    (!f.manager || f.manager === 'All' || l.rep === f.manager || reportsTo(l.rep, f.manager)) &&
    (f.collection === 'All' || l.collection === f.collection || !!l.collections?.includes(f.collection)) &&
    (f.decision === 'All' || (f.decision && f.decision !== 'Active' ? l.flag === f.decision : !l.flag)) &&
    (!f.category || f.category === 'All' || (l.category || 'Regular') === f.category) &&
    (!f.event || f.event === 'All' || l.event === f.event) &&
    (!f.ai || f.ai.split(',').includes(scoreOf(l)?.label ?? ''))
  )
}

/** Local YYYY-MM-DD, offset by some days from today. */
export const dayIso = (plusDays = 0) => {
  const d = new Date()
  d.setDate(d.getDate() + plusDays)
  return d.toLocaleDateString('en-CA')
}

/** First and last day of a period as YYYY-MM-DD; '' means open-ended. */
export function periodRange(p: Period): [string, string] {
  if (p.includes('~')) return p.split('~') as [string, string]
  const today = dayIso()
  return p === 'today' ? [today, today] : p === 'week' ? [dayIso(-6), today] : p === 'month' ? [today.slice(0, 8) + '01', today] : ['', '']
}

/** A campaign's numbers inside a period, from the daily rows; the pulled totals when there are none. */
export function campaignIn(c: Campaign, p: Period): Campaign {
  if (!DAILY.length) return c
  const [from, to] = periodRange(p)
  const ds = DAILY.filter((d) => d.campaignId === c.id && (!from || d.day >= from) && (!to || d.day <= to))
  const sum = (k: 'spend' | 'impressions' | 'clicks' | 'leads') => ds.reduce((a, d) => a + d[k], 0)
  return { ...c, spend: sum('spend'), impressions: sum('impressions'), clicks: sum('clicks'), leads: c.leads === null ? null : sum('leads') }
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
 * A WhatsApp chat link with the message typed in. Ten-digit numbers are taken as Indian (+91).
 * A hidden (masked) or missing number opens WhatsApp to pick the chat by hand.
 */
export function waLink(phone: string, text = '') {
  const d = phone.includes('•') ? '' : phone.replace(/\D/g, '')
  const to = d.length === 10 ? `91${d}` : d.length > 10 ? d : ''
  return `https://wa.me/${to}${text ? `?text=${encodeURIComponent(text)}` : ''}`
}
