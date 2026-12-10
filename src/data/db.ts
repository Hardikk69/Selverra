// The CRM's own data in the browser: the server doc (server/crm.ts) laid over the Meta leads.
// save(ops) applies the edit here at once with the same applyOps the server runs, then posts it;
// the server's answer (its saved doc) replaces ours, with any edits still in flight re-applied.
import { useSyncExternalStore } from 'react'
import { applyOps, can as canFor, fillDoc, fromLeadSource, purchasesOf, reachedOf, seesEvent, type Doc, type Op } from '../../server/crm.ts'
import { SESSION } from './auth'
import { loadMeta } from './meta'
import { AD_SETS, CAMPAIGNS, EXPORT_COLUMNS, LEADS, TASKS, VISITS, dayIso, leadBase, leadRow, phoneKey, taskWhen } from './store'
import type { Decision, Lead, Stage, Task, Temp } from './types'

export type { Op } from '../../server/crm.ts'
export { AUTO_RULES, OUTCOMES, SCOPES, DEFAULT_ACCESS, groupOf, CATEGORIES, purchasesOf, fromLeadSource, fieldError } from '../../server/crm.ts'
export { validPhone, validEmail, validDate, PHONE_ERROR, EMAIL_ERROR } from '../../server/valid.ts'

export let DOC: Doc = fillDoc(null)
/** An owner's busy time: from date+from to endDate+to (endDate empty = same day). by = the owner's name. */
export type Slot = { id: string; date: string; endDate?: string; from: string; to: string; note: string; by?: string }
/** Does this busy time cover the day YYYY-MM-DD? */
export const slotOn = (x: Slot, day: string) => x.date <= day && day <= (x.endDate || x.date)
/** The busy time's hours on one of its days: "15:00–17:00", "from 15:00", "until 11:00" or "all day". */
export const slotHours = (x: Slot, day: string) => {
  const first = day === x.date
  const last = day === (x.endDate || x.date)
  return first && last ? `${x.from}–${x.to}` : first ? `from ${x.from}` : last ? `until ${x.to}` : 'all day'
}
/** The owner's busy time that a 'YYYY-MM-DDTHH:MM' falls in, if any. Only the owner and managers have slots. */
export const busyAt = (at: string) =>
  (DOC.slots as Slot[]).find((x) => `${x.date}T${x.from}` <= at.slice(0, 16) && at.slice(0, 16) < `${x.endDate || x.date}T${x.to}`)
/** The last save the server refused, shown by App until the next save. */
export const SAVE_ERROR = { text: '' }

let version = 0
const subs = new Set<() => void>()
/** Called after every doc change; src/data/crm.ts reloads its modules from it. */
export const onDoc = new Set<() => void>()
const bump = () => {
  version++
  onDoc.forEach((f) => f())
  subs.forEach((f) => f())
}
/** Re-render on any CRM change. Returns a counter to use as a memo dependency. */
export const useCrm = () =>
  useSyncExternalStore(
    (f) => (subs.add(f), () => void subs.delete(f)),
    () => version,
  )

/** What the signed-in user may do (Settings → Teams & access). */
export const can = (key: string) => canFor(SESSION.user!, key, DOC.settings)
/** The owner's "Preview as": the role and the person whose view the pages show. Empty role = the owner's own view. */
export const PREVIEW = { role: '', name: '' }
/** Would the previewed person see this lead? Always true outside a preview. */
export const previewSees = (l: Lead) => {
  if (!PREVIEW.role) return true
  const scope = canAs(PREVIEW.role, 'leads.scope')
  // A previewed manager sees every lead, as the server gives a manager.
  if (PREVIEW.role === 'manager') return true
  return (
    scope !== 'Only their own' ||
    l.rep === PREVIEW.name ||
    (PREVIEW.role === 'bdm' && (l.category === 'HNI' || l.category === 'Ultra HNI'))
  )
}
/** Would the previewed person see this event? */
export const previewSeesEvent = (ev: Record<string, any>) => !PREVIEW.role || seesEvent(PREVIEW, ev)
/** The same for a role: the owner's "Preview as" switch shows what that role would see. */
export const canAs = (role: string, key: string) => canFor({ name: SESSION.user!.name, role }, key, DOC.settings)

// The Meta values before any CRM edit, so an edit can be undone by the server's answer.
const BASE = new Map<string, Pick<Lead, 'stage' | 'rep' | 'status' | 'collection' | 'name' | 'phone' | 'email'>>()
const ADDED = new Set<string>()
/** Lead numbers from the last answer that carried them: a save's answer may not, and they never change. */
let NUMBERS: Record<string, number> = {}

/** Soft-deleted leads, out of LEADS so no page shows them; the owner's Deleted leads list reads this. */
export const DELETED: Lead[] = []

/** Lay the doc over LEADS, TASKS, VISITS and the campaign totals. */
function apply() {
  people = null
  // Back in for this pass (a Meta refill may already have them), sorted and split off again below.
  const have = new Set(LEADS.map((l) => l.id))
  LEADS.push(...DELETED.splice(0).filter((l) => !have.has(l.id)))
  if (DOC.numbers) NUMBERS = { ...NUMBERS, ...DOC.numbers }
  for (let i = LEADS.length - 1; i >= 0; i--) if (ADDED.has(LEADS[i].id)) LEADS.splice(i, 1)
  ADDED.clear()
  const meta = new Set(LEADS.map((l) => l.id))
  for (const l of DOC.added as Lead[]) {
    if (meta.has(l.id)) continue
    const b = leadBase(l.created)
    LEADS.push({ ...l, received: b.received, when: b.when })
    ADDED.add(l.id)
  }
  LEADS.sort((a, b) => b.created.localeCompare(a.created))

  const tasks = DOC.tasks.map((t) => ({ ...t, ...(t.date && t.at ? taskWhen(t.date, t.at) : {}) }) as Task)
  TASKS.splice(0, TASKS.length, ...tasks)
  const nextTask = new Map<string, Task>()
  for (const t of [...tasks].sort((a, b) => `${a.date}${a.at}`.localeCompare(`${b.date}${b.at}`)))
    if (!t.done && t.leadId && !nextTask.has(t.leadId)) nextTask.set(t.leadId, t)

  const today = dayIso()
  const visits: typeof VISITS = []
  for (const l of LEADS) {
    if (!ADDED.has(l.id)) {
      if (!BASE.has(l.id)) BASE.set(l.id, { stage: l.stage, rep: l.rep, status: l.status, collection: l.collection, name: l.name, phone: l.phone, email: l.email })
      Object.assign(l, BASE.get(l.id))
    }
    const e = DOC.leads[l.id]
    if (e) {
      if (e.stage) l.stage = e.stage as Stage
      if (e.rep) l.rep = e.rep
      if (e.status) l.status = e.status as Temp
      if (e.collection) l.collection = e.collection
      if (e.contact?.name) l.name = e.contact.name
      if (e.contact?.phone) l.phone = e.contact.phone
      if (e.contact?.email) l.email = e.contact.email
    }
    l.no = NUMBERS[l.id]
    l.category = e?.category
    l.event = e?.event
    l.refBy = e?.refBy
    l.flag = e?.flag as Decision | undefined
    l.flagDate = e?.flagDate
    l.reached = reachedOf(e, l.stage)
    l.collections = e?.collections
    const t = nextTask.get(l.id)
    if (t) {
      l.next = `${t.title} · ${t.due === 'today' ? `today ${t.time}` : t.time}`
      l.late = t.due === 'overdue'
    } else if (e?.contactedAt || l.stage !== 'New lead') {
      l.next = l.stage === 'Purchased' ? 'Bought' : 'No task set'
      l.late = false
    }
    if (e?.visitAt?.startsWith(today) && l.flag !== 'Not interested' && !e.deleted)
      visits.push({
        id: l.id, time: e.visitAt.slice(11), name: l.name, collection: l.collection, rep: l.rep,
        confirmed: !!e.visit?.confirmed, arrived: !!e.visit?.arrived, noShow: !!e.visit?.noShow,
      })
  }
  VISITS.splice(0, VISITS.length, ...visits.sort((a, b) => a.time.localeCompare(b.time)))
  for (let i = LEADS.length - 1; i >= 0; i--) if (DOC.leads[LEADS[i].id]?.deleted) DELETED.unshift(...LEADS.splice(i, 1))

  // Visits booked, sales and their value per campaign and ad set, from the purchases logged.
  const roll = (match: (l: Lead) => boolean) => {
    let visits = 0, won = 0, value = 0
    for (const l of LEADS) {
      if (!match(l)) continue
      const e = DOC.leads[l.id]
      if (e?.visitAt) visits++
      // Only what the campaign earned: event, referral, walk-in and repeat sales are credited elsewhere.
      const ps = purchasesOf(e).filter((p) => fromLeadSource(p, l.source))
      if (ps.length) {
        won++
        for (const p of ps) value += p.amount
      }
    }
    return { visits, won, value }
  }
  for (const c of CAMPAIGNS) {
    const r = roll((l) => l.campaign === c.name)
    if (c.leads !== null || r.visits || r.won) Object.assign(c, { visits: r.visits, won: r.won, value: r.won ? r.value : null })
  }
  for (const s of AD_SETS) {
    const camp = CAMPAIGNS.find((c) => c.id === s.campaignId)?.name
    Object.assign(s, roll((l) => l.adset === s.name && l.campaign === camp))
  }
}

// Same phone (last 10 digits) or same email = same person.
let people: Map<string, Lead[]> | null = null
const keysOf = (l: Lead) =>
  [phoneKey(l.phone).length === 10 ? `p${phoneKey(l.phone)}` : '', l.email.includes('@') ? `e${l.email.trim().toLowerCase()}` : ''].filter(Boolean)
/** This person's other leads: earlier enquiries, other channels, past purchases. */
export function samePerson(l: Lead): Lead[] {
  if (!people) {
    people = new Map()
    for (const x of LEADS) for (const k of keysOf(x)) people.set(k, [...(people.get(k) ?? []), x])
  }
  const out = new Set<Lead>()
  for (const k of keysOf(l)) for (const x of people.get(k) ?? []) if (x.id !== l.id) out.add(x)
  return [...out]
}

const pending: Op[][] = []
let queue = Promise.resolve()
/** Bumped by every save: a GET started before a save must not land after it and undo it. */
let saves = 0

/** Apply edits now and save them. Returns why they were refused, or null. */
export function save(ops: Op[]): string | null {
  const copy = structuredClone(DOC)
  const err = applyOps(copy, ops, SESSION.user!)
  if (err) return err
  DOC = copy
  SAVE_ERROR.text = ''
  saves++
  pending.push(ops)
  apply()
  bump()
  queue = queue.then(() => post(ops))
  return null
}

async function post(ops: Op[]) {
  let body: { doc?: Doc; error?: string } | null = null
  let ok = false
  try {
    const r = await fetch('/api/crm', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ops }) })
    ok = r.ok
    body = await r.json().catch(() => null)
  } catch {
    body = null
  }
  pending.shift()
  if (!ok) SAVE_ERROR.text = body?.error ?? 'Could not save. Check the connection and try again.'
  if (!body?.doc) return bump()
  const next = fillDoc(body.doc)
  for (const p of pending) applyOps(next, p, SESSION.user!)
  DOC = next
  apply()
  bump()
}

/**
 * For someone who sees only their own leads: the ids assigned to them in the doc. The server sends such a user
 * only their own Meta leads, so when this changes (a manager assigned or took away a lead) the Meta leads are
 * fetched again. Everyone else always gets every lead: empty.
 */
const ownKey = () => {
  const u = SESSION.user!
  const team = can('leads.scope') === 'Their team' && u.role === 'manager' ? u.team : undefined
  if (can('leads.scope') !== 'Only their own' && !team) return ''
  const hni = (c?: string) => u.role === 'bdm' && (c === 'HNI' || c === 'Ultra HNI')
  const mine = (rep?: string) => rep === u.name || (!!team && (!rep || rep === 'Unassigned' || team.includes(rep)))
  return Object.entries(DOC.leads).filter(([, e]) => mine(e.rep) || hni(e.category)).map(([id]) => id).sort().join()
}
let ownWas: string | null = null

/** How often the open app checks the server for changes made elsewhere, and re-reads the Meta leads. */
const LIVE_MS = 15e3
/** Without a server ETag (the Vite dev server), the Meta leads are re-read on a timer instead. */
const META_MS = 60e3
let metaAt = Date.now()
/** The Meta version named in the last /api/crm ETag ("…/meta=<ver>"). Null: re-read on the first pull. */
let metaWas: string | null = null
let pulling: Promise<void> | null = null

/** Fetch the doc (and, every minute or when this user's leads changed, the Meta leads). One at a time. */
function pull(): Promise<void> {
  return (pulling ??= pullOnce().finally(() => (pulling = null)))
}
async function pullOnce() {
  if (pending.length) return
  const at = saves
  const r = await fetch('/api/crm').catch(() => null)
  // A save made while this GET was out is newer than what it brings back: drop it, the next pull catches up.
  if (!r?.ok || pending.length || at !== saves) return
  const next = fillDoc(await r.json())
  if (at !== saves) return
  DOC = next
  const key = ownKey()
  const metaVer = r.headers.get('ETag')?.match(/meta=([^/"]+)/)?.[1]
  const metaMoved = metaVer ? metaVer !== metaWas : Date.now() - metaAt > META_MS
  if ((ownWas !== null && key !== ownWas) || metaMoved) {
    metaAt = Date.now()
    // Recorded only once read, so a failed read is tried again on the next pull.
    await loadMeta().then(() => void (metaVer && (metaWas = metaVer))).catch((e: Error) => console.error('Could not reload Meta leads:', e))
  }
  ownWas = key
  apply()
  bump()
}

const fromStorage = (key: string) => {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null')
  } catch {
    return null
  }
}

/** Load the doc once Meta is in, move anything this browser kept before there was a server, and keep it fresh. */
export async function loadCrm() {
  await pull()
  apply()
  const added: Lead[] = fromStorage('crm.addedLeads') ?? []
  const tasks: Task[] = fromStorage('crm.tasks') ?? []
  const modules = fromStorage('crm.modules.v1')
  const ops: Op[] = [
    ...added.map((lead): Op => ({ t: 'add', lead })),
    ...tasks.map(({ due: _d, time: _t, ...task }): Op => ({ t: 'task', task })),
    ...(modules && !DOC.modules ? [{ t: 'modules', v: modules } as Op] : []),
  ]
  if (!ops.length || !save(ops)) for (const k of ['crm.addedLeads', 'crm.tasks', 'crm.modules.v1']) localStorage.removeItem(k)
  // Live: every open tab picks up new leads, assignments and edits without a page refresh.
  setInterval(() => document.visibilityState === 'visible' && void pull(), LIVE_MS)
  // Coming back to the tab refreshes at once, instead of waiting up to a minute.
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && void pull())
  // The automatic Sheet backup: hourly from the owner's open browser (with the Campaigns tab), and
  // nightly from the Worker cron (server/crm.ts nightlySheet) with nobody signed in.
  if (SESSION.user!.role === 'owner')
    setInterval(() => {
      const sh = DOC.settings.sheet
      if (sh.auto && sh.url && Date.now() - new Date(sh.last || 0).getTime() > 3600e3) void sheetBackup(backupTabs())
    }, 5 * 60e3)
}

/** Replace the task list: the differences are saved as task edits. */
export function saveTasks(next: Task[]) {
  const was = new Map(TASKS.map((t) => [t.id, JSON.stringify(t)]))
  const keep = new Set(next.map((t) => t.id))
  const ops: Op[] = [
    ...next.filter((t) => was.get(t.id) !== JSON.stringify(t)).map(({ due: _d, time: _t, ...task }): Op => ({ t: 'task', task })),
    ...TASKS.filter((t) => !keep.has(t.id)).map((t): Op => ({ t: 'untask', id: t.id })),
  ]
  return ops.length ? save(ops) : null
}

/** Add or update leads made in the CRM. */
export const saveAddedLeads = (leads: Lead[]) => save(leads.map((lead): Op => ({ t: 'add', lead })))

/** Owner: send these tabs to the Google Sheet. Returns an error, or null when the sheet took them. */
export async function sheetBackup(tabs: Record<string, unknown[][]>): Promise<string | null> {
  const r = await fetch('/api/sheet', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tabs }) }).catch(() => null)
  const b = await r?.json().catch(() => null)
  if (r?.ok && b) {
    DOC = fillDoc(b)
    apply()
    bump()
    return null
  }
  await pull()
  return b?.error ?? 'Could not reach the server.'
}

/** What a backup can copy; the owner picks in Sync Data. Leads, purchases, tasks, visits and campaigns start on. */
export const BACKUP_PARTS = [
  { id: 'leads', label: 'Leads with contact details and stage', on: true },
  { id: 'purchases', label: 'Purchases (items, amount, weight, bill no.)', on: true },
  { id: 'tasks', label: 'Tasks', on: true },
  { id: 'calendar', label: 'Studio visits', on: true },
  { id: 'meta', label: 'Campaign numbers from Meta', on: true },
  { id: 'activity', label: 'Full activity history (calls, stage moves)', on: false },
]
export const partOn = (id: string) => DOC.settings.sheet.parts[id] ?? BACKUP_PARTS.find((p) => p.id === id)!.on

/** The sheet's tabs as rows, per the parts and layout chosen. Every tab is cleared and rewritten. */
export function backupTabs(): Record<string, unknown[][]> {
  // Sheet tab names: at most 100 characters, none of [ ] * ? / \ :
  const tab = (s: string) => s.replace(/[[\]*?/\\:]/g, ' ').slice(0, 90) || 'Leads'
  const tabs: Record<string, unknown[][]> = {}
  const byId = new Map(LEADS.map((l) => [l.id, l]))
  if (partOn('leads')) {
    const layout = DOC.settings.sheet.layout
    for (const l of LEADS) {
      const name = tab(layout === 'campaign' ? l.campaign : layout === 'rep' ? l.rep : 'Leads')
      ;(tabs[name] ??= [EXPORT_COLUMNS]).push(leadRow(l))
    }
  }
  const edits = Object.entries(DOC.leads)
  if (partOn('purchases'))
    tabs.Purchases = [
      ['Lead', 'Phone', 'Campaign', 'Salesperson', 'Items', 'Weight', 'Amount (₹)', 'Bill no.', 'Date'],
      ...edits.flatMap(([id, e]) => {
        const l = byId.get(id)
        return purchasesOf(e).map((p) => [l?.name ?? id, l?.phone ?? '', l?.campaign ?? '', l?.rep ?? '', p.items, p.weight, p.amount, p.bill, p.at?.slice(0, 10) ?? ''])
      }),
    ]
  if (partOn('tasks'))
    tabs.Tasks = [['Date', 'Time', 'Type', 'Task', 'Lead', 'For', 'Done'], ...DOC.tasks.map((t) => [t.date ?? '', t.at ?? '', t.type, t.title, t.lead, t.rep, t.done ? 'Yes' : 'No'])]
  if (partOn('calendar'))
    tabs['Studio visits'] = [
      ['Visit', 'Lead', 'Salesperson', 'Confirmed', 'Came', 'Consultant', 'Outcome'],
      ...edits.filter(([, e]) => e.visitAt).map(([id, e]) => [
        e.visitAt!.replace('T', ' '), byId.get(id)?.name ?? id, byId.get(id)?.rep ?? '', e.visit?.confirmed ? 'Yes' : 'No',
        e.visit?.arrived ? 'Yes' : e.visit?.noShow ? 'No-show' : '', e.visit?.consultant ?? '', e.visit?.outcome ?? (e.purchase ? 'Bought' : ''),
      ]),
    ]
  if (partOn('meta'))
    tabs.Campaigns = [
      ['Campaign', 'Status', 'Spend (₹)', 'Leads', 'Visits', 'Sales', 'Sales value (₹)'],
      ...CAMPAIGNS.map((c) => [c.name, c.status, c.spend, c.leads ?? '', c.visits ?? '', c.won ?? '', c.value ?? '']),
    ]
  if (partOn('activity'))
    tabs.Activity = [
      ['When', 'Lead', 'Who', 'What'],
      ...edits.flatMap(([id, e]) => (e.log ?? []).map((x) => [x.at.replace('T', ' ').slice(0, 16), byId.get(id)?.name ?? id, x.who, x.text])),
    ]
  return tabs
}
