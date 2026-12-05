// The CRM's own data: stage moves, owners, notes, call and visit log, purchases, leads added by
// hand, tasks and settings. One KV key ('crm'), shared by the Worker and the Vite dev server.
// The browser runs the same applyOps for an instant update, then the server runs it again with
// the user's access checked and answers with the saved doc.
//
//   GET  /api/crm          the doc, trimmed to what this user may see (runs auto-assign first)
//   POST /api/crm {ops}    apply edits, all or nothing
//   POST /api/sheet {tabs} owner: copy tabs to the Google Sheet's Apps Script web app
//
// ponytail: one JSON doc, read-modify-write. Two saves landing in the same instant can drop one;
// fine for a store team of tens. Move to D1 or a Durable Object when that bites.
import type { MetaData } from './meta.ts'
import { psidOf } from './scope.ts'

type Row = Record<string, any>
type Store = {
  get(key: string, type: 'json'): Promise<any>
  put(key: string, value: string): Promise<void>
}
type User = { name: string; role: string }

export type Note = { at: string; who: string; text: string }
export type LogEntry = { at: string; who: string; kind: string; text: string }
export type Purchase = { items: string; weight: string; amount: number; bill: string; at?: string }
export type Visit = { confirmed?: boolean; arrived?: string; noShow?: boolean; consultant?: string; outcome?: string }
export type Edit = {
  stage?: string
  rep?: string
  status?: string
  collection?: string
  /** First logged call or message: first-reply time on the leaderboard. */
  contactedAt?: string
  assignedAt?: string
  /** Assigned by the rotation, so it may be reassigned if nobody replies. */
  auto?: boolean
  /** Booked store visit, local 'YYYY-MM-DDTHH:MM'. */
  visitAt?: string
  visit?: Visit
  notes?: Note[]
  log?: LogEntry[]
  purchase?: Purchase
  /** Contact details typed in by hand; name, phone and email override what Meta sent. */
  contact?: Contact
}
export const CONTACT_FIELDS = ['name', 'phone', 'alt', 'email', 'city', 'birthday', 'anniversary', 'address'] as const
export type Contact = Partial<Record<(typeof CONTACT_FIELDS)[number], string>>
export type Access = Record<string, boolean | string>
export type Settings = {
  assign: {
    method: 'turns' | 'manual'
    pool: Record<string, { on: boolean; cap: number }>
    /** Only leads that arrive after this are auto-assigned, so switching it on does not flood the team with the backlog. */
    since: string
    turn: number
    /** 0 = never. */
    reassignMins: number
    offHours: 'hold' | 'now'
    walkIns: boolean
    /** Unassigned longer than this raises the alert. */
    slaMins: number
  }
  /** Automatic follow-up rules by id (AUTO_RULES); missing = on. */
  auto: Record<string, boolean>
  /** Per team: managers, sales, agency. Keys are 'section.open', 'section.scope', 'section.action'. */
  access: Record<string, Access>
  sheet: { url: string; auto: boolean; parts: Record<string, boolean>; layout: string; last: string }
}
export type Doc = {
  leads: Record<string, Edit>
  added: Row[]
  tasks: Row[]
  settings: Settings
  /** Catalogue, estimates, orders and the module activity log (src/data/crm.ts). */
  modules?: Row
  /** Backups, exports and imports, newest first. */
  history: Row[]
}

export type Op =
  | { t: 'lead'; id: string; name?: string; patch: Pick<Edit, 'stage' | 'rep' | 'status' | 'collection' | 'purchase' | 'visitAt' | 'contact'> & { followDate?: string; outcome?: string } }
  | { t: 'note'; id: string; text: string }
  | { t: 'call'; id: string; name?: string; outcome: Outcome; note?: string; visitAt?: string; followDate?: string }
  | { t: 'visit'; id: string; name?: string; state: 'confirmed' | 'arrived' | 'no-show' | 'left'; consultant?: string; note?: string }
  | { t: 'add'; lead: Row }
  | { t: 'task'; task: Row }
  | { t: 'untask'; id: string }
  | { t: 'settings'; patch: Partial<Settings> }
  | { t: 'modules'; v: Row }
  | { t: 'history'; entry: Row }

export const OUTCOMES = ['No answer', 'Talked', 'Messaged', 'Visit booked', 'Call later', 'Not interested'] as const
export type Outcome = (typeof OUTCOMES)[number]

/** The automatic follow-up rules. Tasks.tsx shows them; the ids key Settings.auto. */
export const AUTO_RULES: { group: string; rules: { id: string; title: string; sub: string }[] }[] = [
  {
    group: 'When a lead arrives',
    rules: [
      { id: 'assigned', title: 'New lead is assigned by rotation', sub: 'First message task, due in 15 minutes' },
      { id: 'unassigned', title: 'Lead left unassigned', sub: 'Task for the manager to assign it, after the alert time in Lead assignment' },
    ],
  },
  {
    group: 'While chasing',
    rules: [
      { id: 'messaged', title: 'Lead moves to Messaged', sub: 'Call task for the next day' },
      { id: 'noAnswer', title: 'A call is not answered', sub: 'Next call task after 1 day, up to Call 4, then No reply' },
    ],
  },
  {
    group: 'Around a visit or a date',
    rules: [
      { id: 'visit', title: 'Site visit is booked', sub: 'Visit task at that time, plus a confirm call task 2 hours before' },
      { id: 'future', title: 'Lead moves to Future contact', sub: 'Task on the chosen date, also shown in the Calendar' },
      { id: 'postVisit', title: 'Visit ends without a sale, or a no-show', sub: 'Follow-up call task the next day' },
    ],
  },
  {
    group: 'After the sale',
    rules: [{ id: 'purchased', title: 'Lead moves to Purchased', sub: 'Thank you call task after 3 days' }],
  },
]

// ---- Access ----

export const SCOPES = ['Only their own', 'Their team', 'Everyone'] as const

const SALES_ACCESS: Access = {
  'dashboard.open': true, 'dashboard.scope': 'Only their own', 'dashboard.spend': false,
  'leads.open': true, 'leads.scope': 'Only their own', 'leads.add': true, 'leads.edit': true, 'leads.assign': false,
  'leads.stage': true, 'leads.purchase': true, 'leads.phone': true, 'leads.import': false, 'leads.export': false,
  'calendar.open': true, 'calendar.scope': 'Only their own', 'calendar.add': true, 'calendar.others': false,
  'campaigns.open': false,
  'tasks.open': true, 'tasks.scope': 'Only their own', 'tasks.own': true, 'tasks.assign': false, 'tasks.edit': true,
  'tasks.delete': false, 'tasks.rules': false,
  'sync.open': false, 'settings.open': false,
}
export const DEFAULT_ACCESS: Record<string, Access> = {
  sales: SALES_ACCESS,
  managers: {
    ...Object.fromEntries(Object.entries(SALES_ACCESS).map(([k, v]) => [k, typeof v === 'string' ? 'Their team' : true])),
    'dashboard.spend': false,
    'sync.open': false,
  },
  agency: {
    ...Object.fromEntries(Object.entries(SALES_ACCESS).map(([k, v]) => [k, typeof v === 'string' ? 'Everyone' : false])),
    'dashboard.open': true,
    'dashboard.spend': true,
    'campaigns.open': true,
  },
}
export const groupOf = (role: string) => (role === 'manager' ? 'managers' : role === 'sales' ? 'sales' : role === 'agency' ? 'agency' : 'owners')

/** What a user may do. The owner may do everything; scopes answer 'Everyone'. */
export function can(user: User, key: string, s: Settings): boolean | string {
  if (user.role === 'owner') return key.endsWith('.scope') ? 'Everyone' : true
  const g = groupOf(user.role)
  return s.access[g]?.[key] ?? DEFAULT_ACCESS[g]?.[key] ?? false
}
const ownOnly = (user: User, section: string, s: Settings) => can(user, `${section}.scope`, s) === 'Only their own'

/** +91 98250 12345 → +91 98•••••45 */
export const maskPhone = (p: string) => (/\d{6}/.test(p.replace(/\D/g, '')) ? p.slice(0, 6) + p.slice(6, -2).replace(/\d/g, '•') + p.slice(-2) : p)

// ---- Doc ----

export function freshDoc(now = new Date()): Doc {
  return {
    leads: {},
    added: [],
    tasks: [],
    settings: {
      assign: { method: 'manual', pool: {}, since: now.toISOString(), turn: 0, reassignMins: 60, offHours: 'hold', walkIns: true, slaMins: 30 },
      auto: {},
      access: {},
      sheet: { url: '', auto: false, parts: {}, layout: 'all', last: '' },
    },
    history: [],
  }
}

/** A saved doc with any settings added since it was saved filled in. */
export function fillDoc(d: Partial<Doc> | null | undefined): Doc {
  const f = freshDoc()
  if (!d) return f
  const s = (d.settings ?? {}) as Partial<Settings>
  return {
    ...f,
    ...d,
    settings: { ...f.settings, ...s, assign: { ...f.settings.assign, ...s.assign }, sheet: { ...f.settings.sheet, ...s.sheet } },
  } as Doc
}

// Task dates are the store's local time. ponytail: IST is fixed; add a timezone setting if a branch opens abroad.
const IST = 330 * 60e3
const local = (d: Date) => new Date(d.getTime() + IST).toISOString()
export const localDay = (d: Date, plusDays = 0) => local(new Date(d.getTime() + plusDays * 864e5)).slice(0, 10)
const localHM = (d: Date) => local(d).slice(11, 16)
const minus2h = (hm: string) => {
  const [h, m] = hm.split(':').map(Number)
  const t = Math.max(0, h * 60 + m - 120)
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`
}

const repOf = (doc: Doc, id: string): string =>
  doc.leads[id]?.rep ?? doc.added.find((l) => l.id === id)?.rep ?? 'Unassigned'
const stageOf = (doc: Doc, id: string): string =>
  doc.leads[id]?.stage ?? doc.added.find((l) => l.id === id)?.stage ?? 'New lead'
const nameOf = (doc: Doc, id: string, given?: string) => given || doc.added.find((l) => l.id === id)?.name || 'this lead'
const clip = (s: unknown, n = 2000) => String(s ?? '').slice(0, n)

/**
 * Apply edits to the doc in place. Returns an error, or null when every op was allowed.
 * Run on a copy: an error part-way leaves earlier ops applied.
 */
export function applyOps(doc: Doc, ops: Op[], user: User, now = new Date()): string | null {
  const at = now.toISOString()
  const s = doc.settings
  const staff = user.role === 'owner' || user.role === 'manager'
  const mine = (id: string) => staff || repOf(doc, id) === user.name
  const edit = (id: string) => (doc.leads[id] ??= {})
  const log = (id: string, kind: string, text: string) => {
    const e = edit(id)
    e.log = [...(e.log ?? []), { at, who: user.name, kind, text: clip(text) }].slice(-200)
  }
  let n = 0
  const task = (rule: string, id: string, name: string, type: string, title: string, context: string, date: string, time: string) => {
    if (s.auto[rule] === false) return
    doc.tasks.push({
      id: `${rule}-${id}-${now.getTime().toString(36)}-${n++}`,
      type, title, lead: name, leadId: id, context, rep: repOf(doc, id), done: false, date, at: time, auto: rule,
    })
  }
  /** Tick off this lead's open tasks: of these types, or all of them. */
  const close = (id: string, types?: string[]) => {
    for (const t of doc.tasks) if (t.leadId === id && !t.done && (!types || types.includes(t.type))) t.done = true
  }

  const setStage = (id: string, name: string, to: string, extra: { visitAt?: string; followDate?: string } = {}) => {
    const from = stageOf(doc, id)
    if (to === 'Visit scheduled' && !extra.visitAt) return 'Pick the visit date and time.'
    if (to === 'Future contact' && !extra.followDate) return 'Pick the date to contact them again.'
    const e = edit(id)
    e.stage = to
    if (from !== to) log(id, 'stage', `Stage: ${from} → ${to}`)
    const tomorrow = localDay(now, 1)
    if (to === 'Messaged') {
      close(id, ['Message'])
      task('messaged', id, name, 'Call', `Call ${name}`, 'Messaged yesterday · follow up by phone', tomorrow, '11:00')
    }
    if (to === 'Visit scheduled') {
      const [date, time] = extra.visitAt!.split('T')
      e.visitAt = extra.visitAt
      e.visit = {}
      close(id, ['Site visit'])
      task('visit', id, name, 'Site visit', `Store visit: ${name}`, 'Booked visit', date, time)
      task('visit', id, name, 'Call', `Confirm visit with ${name}`, `Visit at ${time}`, date, minus2h(time))
      log(id, 'visit', `Visit booked for ${date} ${time}`)
    }
    if (to === 'Future contact') {
      close(id)
      task('future', id, name, 'Future contact', `Contact ${name} again`, 'Asked to be contacted later', extra.followDate!, '11:00')
    }
    if (to === 'Purchased') {
      close(id)
      task('purchased', id, name, 'Call', `Thank-you call: ${name}`, 'Bought 3 days ago', localDay(now, 3), '11:00')
    }
    if (to === 'No reply' || to === 'Not interested') close(id)
    return null
  }

  for (const op of ops) {
    if (op.t === 'lead') {
      const { patch } = op
      if (!mine(op.id)) return 'You can only change your own leads.'
      if (patch.rep !== undefined && !can(user, 'leads.assign', s)) return 'You are not allowed to assign leads.'
      if ((patch.status !== undefined || patch.collection !== undefined) && !can(user, 'leads.edit', s)) return 'You are not allowed to edit leads.'
      if (patch.stage !== undefined && !can(user, 'leads.stage', s)) return 'You are not allowed to change stages.'
      if (patch.contact && !can(user, 'leads.edit', s)) return 'You are not allowed to edit leads.'
      if ((patch.stage === 'Purchased' || patch.purchase) && !can(user, 'leads.purchase', s)) return 'You are not allowed to record purchases.'
      if (patch.stage === 'Purchased' && !patch.purchase && !doc.leads[op.id]?.purchase) return 'Add what they bought first.'
      const e = edit(op.id)
      const name = nameOf(doc, op.id, op.name)
      if (patch.rep !== undefined && patch.rep !== repOf(doc, op.id)) {
        e.rep = clip(patch.rep, 100)
        e.assignedAt = at
        e.auto = false
        for (const t of doc.tasks) if (t.leadId === op.id && !t.done) t.rep = e.rep
        log(op.id, 'assign', `Assigned to ${e.rep}`)
      }
      if (patch.status !== undefined) e.status = clip(patch.status, 20)
      if (patch.collection !== undefined) e.collection = clip(patch.collection, 60)
      if (patch.contact) {
        // An empty value clears the field, so Meta's original shows again.
        const c = { ...e.contact }
        for (const k of CONTACT_FIELDS) {
          const v = patch.contact[k]
          if (v === undefined) continue
          if (/•/.test(v)) return 'Phone numbers are hidden for you, so they cannot be edited.'
          if (v.trim()) c[k] = clip(v.trim(), k === 'address' ? 300 : 100)
          else delete c[k]
        }
        e.contact = c
        log(op.id, 'edit', `Contact details updated: ${Object.keys(patch.contact).join(', ')}`)
      }
      if (patch.purchase) {
        const p = patch.purchase
        const amount = Number(p.amount)
        if (!clip(p.items).trim() || !(amount > 0)) return 'Enter what they bought and the amount.'
        e.purchase = { items: clip(p.items, 300), weight: clip(p.weight, 40), amount, bill: clip(p.bill, 60), at }
        log(op.id, 'purchase', `Bought ${e.purchase.items} for ₹${amount.toLocaleString('en-IN')}${e.purchase.bill ? ` · bill ${e.purchase.bill}` : ''}`)
      }
      if (patch.stage !== undefined) {
        const err = setStage(op.id, name, patch.stage, { visitAt: patch.visitAt, followDate: patch.followDate })
        if (err) return err
        // What happened on that call or message, when the salesperson wrote it down.
        if (patch.outcome?.trim()) {
          e.contactedAt ??= at
          log(op.id, patch.stage === 'Messaged' ? 'message' : 'call', `${patch.stage}: ${patch.outcome.trim()}`)
        }
      }
    } else if (op.t === 'note') {
      if (!mine(op.id)) return 'You can only add notes to your own leads.'
      const text = clip(op.text).trim()
      if (!text) return 'The note is empty.'
      const e = edit(op.id)
      e.notes = [{ at, who: user.name, text }, ...(e.notes ?? [])].slice(0, 200)
    } else if (op.t === 'call') {
      if (!mine(op.id)) return 'You can only log calls on your own leads.'
      if (!can(user, 'leads.stage', s)) return 'You are not allowed to change stages.'
      const e = edit(op.id)
      const name = nameOf(doc, op.id, op.name)
      const stage = stageOf(doc, op.id)
      e.contactedAt ??= at
      log(op.id, op.outcome === 'Messaged' ? 'message' : 'call', op.note?.trim() ? `${op.outcome}: ${op.note.trim()}` : op.outcome)
      const calls = Number(stage.match(/^Call (\d)$/)?.[1] ?? 0)
      let err: string | null = null
      if (op.outcome === 'Messaged') {
        if (stage === 'New lead') err = setStage(op.id, name, 'Messaged')
        else close(op.id, ['Message'])
      } else {
        close(op.id, ['Call'])
        if (op.outcome === 'No answer') {
          if (calls >= 3) err = setStage(op.id, name, 'No reply')
          else {
            err = setStage(op.id, name, `Call ${calls + 1}`)
            task('noAnswer', op.id, name, 'Call', `Call ${name} again`, `Call ${calls + 2} · no answer last time`, localDay(now, 1), localHM(now))
          }
        } else if (op.outcome === 'Talked') {
          if (calls < 4 && !['Visit scheduled', 'Purchased', 'Future contact'].includes(stage)) err = setStage(op.id, name, `Call ${calls + 1}`)
        } else if (op.outcome === 'Visit booked') err = setStage(op.id, name, 'Visit scheduled', { visitAt: op.visitAt })
        else if (op.outcome === 'Call later') err = setStage(op.id, name, 'Future contact', { followDate: op.followDate })
        else if (op.outcome === 'Not interested') err = setStage(op.id, name, 'Not interested')
      }
      if (err) return err
    } else if (op.t === 'visit') {
      if (!mine(op.id)) return 'You can only update visits for your own leads.'
      const e = edit(op.id)
      const name = nameOf(doc, op.id, op.name)
      const v = (e.visit ??= {})
      if (op.consultant) v.consultant = clip(op.consultant, 100)
      const extra = op.note?.trim() ? ` · ${clip(op.note.trim(), 300)}` : ''
      if (op.state === 'confirmed') {
        v.confirmed = true
        for (const t of doc.tasks) if (t.leadId === op.id && !t.done && t.type === 'Call' && /^Confirm visit/.test(t.title)) t.done = true
        log(op.id, 'visit', `Visit confirmed${extra}`)
      } else if (op.state === 'arrived') {
        v.arrived = at
        v.noShow = false
        e.visitAt ??= `${localDay(now)}T${localHM(now)}`
        if (stageOf(doc, op.id) !== 'Purchased') e.stage = 'Visit scheduled'
        close(op.id, ['Site visit'])
        log(op.id, 'visit', `Arrived at the store${v.consultant ? `, with ${v.consultant}` : ''}${extra}`)
      } else if (op.state === 'no-show') {
        v.noShow = true
        close(op.id, ['Site visit'])
        log(op.id, 'visit', `Did not come for the visit${extra}`)
        task('postVisit', op.id, name, 'Call', `Rebook visit: ${name}`, 'Missed their store visit', localDay(now, 1), '11:00')
      } else if (op.state === 'left') {
        v.outcome = 'Left without buying'
        log(op.id, 'visit', `Left without buying${extra}`)
        task('postVisit', op.id, name, 'Call', `Post-visit call: ${name}`, `Visited${v.consultant ? ` with ${v.consultant}` : ''}, did not buy yet`, localDay(now, 1), '12:00')
      }
    } else if (op.t === 'add') {
      const l = op.lead
      if (!l || typeof l.id !== 'string' || !l.id) return 'That lead has no id.'
      const i = doc.added.findIndex((x) => x.id === l.id)
      if (i >= 0 && !mine(l.id)) return 'You can only change your own leads.'
      if (i < 0 && !can(user, 'leads.add', s) && !can(user, 'leads.import', s)) return 'You are not allowed to add leads.'
      // Without assign rights a lead lands with whoever added it.
      const rep = can(user, 'leads.assign', s) ? clip(l.rep || 'Unassigned', 100) : user.name
      const lead = { ...l, rep }
      if (i >= 0) doc.added[i] = lead
      else doc.added.unshift(lead)
      // An edit made before the add (stage, rep) would hide what the lead now says.
      if (doc.leads[l.id]) doc.leads[l.id].rep = rep
    } else if (op.t === 'task') {
      const t = op.task
      if (!t || typeof t.id !== 'string' || !t.title) return 'That task has no title.'
      const i = doc.tasks.findIndex((x) => x.id === t.id)
      const was = i >= 0 ? doc.tasks[i] : null
      if (!staff) {
        if (was && was.rep !== user.name) return 'You can only change your own tasks.'
        if (t.rep !== user.name && !can(user, 'tasks.assign', s)) return 'You are not allowed to give tasks to others.'
        if (!was && !can(user, 'tasks.own', s)) return 'You are not allowed to add tasks.'
        if (was && (was.date !== t.date || was.at !== t.at || was.title !== t.title) && !can(user, 'tasks.edit', s))
          return 'You are not allowed to reschedule tasks.'
      }
      const clean = { ...t, title: clip(t.title, 300), context: clip(t.context, 300) }
      if (i >= 0) doc.tasks[i] = clean
      else doc.tasks.push(clean)
    } else if (op.t === 'untask') {
      const t = doc.tasks.find((x) => x.id === op.id)
      if (!t) continue
      if (!staff && (t.rep !== user.name || !can(user, 'tasks.delete', s))) return 'You are not allowed to delete this task.'
      doc.tasks = doc.tasks.filter((x) => x.id !== op.id)
    } else if (op.t === 'settings') {
      const p = op.patch
      if ((p.access || p.sheet) && user.role !== 'owner') return 'Only the owner can change access and backups.'
      if (p.assign && !staff) return 'Only managers can change lead assignment.'
      if (p.auto && !staff && !can(user, 'tasks.rules', s)) return 'You are not allowed to change automatic tasks.'
      if (p.assign) {
        // Switching the rotation on starts from now: the backlog stays as it is.
        const since = p.assign.method === 'turns' && s.assign.method !== 'turns' ? at : s.assign.since
        s.assign = { ...s.assign, ...p.assign, since }
      }
      if (p.auto) s.auto = { ...s.auto, ...p.auto }
      if (p.access) s.access = { ...s.access, ...p.access }
      if (p.sheet) s.sheet = { ...s.sheet, ...p.sheet }
    } else if (op.t === 'modules') {
      const v = op.v ?? {}
      doc.modules = staff ? v : mergeModules(doc.modules ?? {}, v, (id) => repOf(doc, id) === user.name)
    } else if (op.t === 'history') {
      doc.history = [{ ...op.entry, at, by: user.name }, ...doc.history].slice(0, 100)
    }
  }
  // Housekeeping: done tasks older than 60 days go.
  const old = localDay(now, -60)
  doc.tasks = doc.tasks.filter((t) => !t.done || !t.date || t.date >= old)
  return null
}

/** A salesperson's modules save: their own leads' entries from them, everyone else's kept as stored. */
function mergeModules(stored: Row, mine: Row, own: (leadId: string) => boolean): Row {
  const out: Row = { ...stored, catalogue: mine.catalogue ?? stored.catalogue, batches: stored.batches }
  for (const k of ['estimates', 'orders', 'activity'])
    out[k] = [...(stored[k] ?? []).filter((x: Row) => !own(x.leadId)), ...(mine[k] ?? []).filter((x: Row) => own(x.leadId))]
  const keep = Object.entries(stored.profiles ?? {}).filter(([id]) => !own(id))
  const add = Object.entries(mine.profiles ?? {}).filter(([id]) => own(id))
  out.profiles = Object.fromEntries([...keep, ...add])
  return out
}

/** The doc as this user may see it. */
export function viewDoc(doc: Doc, user: User): Doc {
  if (user.role === 'owner') return doc
  const s = doc.settings
  const leadsOwn = ownOnly(user, 'leads', s)
  const tasksOwn = ownOnly(user, 'tasks', s) && ownOnly(user, 'calendar', s)
  const own = (id: string) => repOf(doc, id) === user.name
  const mask = !can(user, 'leads.phone', s)
  const m = doc.modules ?? {}
  return {
    ...doc,
    leads: Object.fromEntries(
      Object.entries(doc.leads)
        .filter(([id]) => !leadsOwn || own(id))
        .map(([id, e]) => {
          const c = e.contact
          if (!mask || !(c?.phone || c?.alt)) return [id, e]
          return [id, { ...e, contact: { ...c, ...(c.phone ? { phone: maskPhone(c.phone) } : {}), ...(c.alt ? { alt: maskPhone(c.alt) } : {}) } }]
        }),
    ),
    added: (leadsOwn ? doc.added.filter((l) => own(l.id)) : doc.added).map((l) => (mask && l.phone ? { ...l, phone: maskPhone(l.phone) } : l)),
    tasks: tasksOwn ? doc.tasks.filter((t) => t.rep === user.name) : doc.tasks,
    modules: leadsOwn && doc.modules ? mergeModules({}, m, own) : doc.modules,
    settings: { ...s, sheet: { ...s.sheet, url: s.sheet.url ? 'set' : '' } },
    history: [],
  }
}

/** The Meta pull (already campaign-scoped) trimmed to a salesperson's own leads, phones masked if they may not see them. */
export function scopeCrm(m: MetaData, user: User, doc: Doc): MetaData {
  if (user.role === 'owner') return m
  const s = doc.settings
  let { leads, social } = m
  if (ownOnly(user, 'leads', s)) {
    const own = (id: string) => repOf(doc, id) === user.name
    leads = leads.filter((l) => own(l.id))
    const psids = new Set(leads.map(psidOf).filter(Boolean))
    social = social.filter((x) => own(`${x.source}|${x.id}`) || (x.psid && psids.has(x.psid)))
  }
  if (!can(user, 'leads.phone', s))
    leads = leads.map((l) => ({
      ...l,
      field_data: (l.field_data ?? []).map((f: Row) => (/phone/.test(f.name) ? { ...f, values: (f.values ?? []).map(maskPhone) } : f)),
    }))
  return { ...m, leads, social }
}

// ---- Auto-assign ----

/** Every lead id with its name and arrival time: Meta form leads, unfolded chats and comments, and added leads. */
function leadList(doc: Doc, m?: MetaData | null) {
  const out = new Map<string, { id: string; name: string; created: string }>()
  if (m) {
    const field = (l: Row, k: string) => (l.field_data as Row[] | undefined)?.find((f) => f.name === k)?.values?.[0] ?? ''
    for (const l of m.leads)
      out.set(l.id, { id: l.id, name: field(l, 'full_name') || `${field(l, 'first_name')} ${field(l, 'last_name')}`.trim() || 'New lead', created: l.created_time })
    const psids = new Set(m.leads.map(psidOf).filter(Boolean))
    for (const x of m.social)
      if (!(x.psid && psids.has(x.psid))) out.set(`${x.source}|${x.id}`, { id: `${x.source}|${x.id}`, name: x.name, created: x.created_time })
  }
  for (const l of doc.added) out.set(l.id, { id: l.id, name: l.name, created: l.created })
  return [...out.values()]
}

/**
 * Round-robin new leads to active salespeople who are switched on and under their daily cap;
 * reassign rotation leads nobody contacted in time; raise a manager task for leads left unassigned.
 * Returns true when it changed the doc.
 */
export function autoAssign(doc: Doc, m: MetaData | null | undefined, staff: { name: string; role: string; active: boolean }[], now = new Date()): boolean {
  const a = doc.settings.assign
  const reps = staff.filter((x) => x.active && x.role === 'sales').map((x) => x.name)
  const manager = staff.find((x) => x.active && x.role === 'manager')?.name ?? 'Unassigned'
  const today = localDay(now)
  const hour = Number(localHM(now).slice(0, 2))
  const hold = a.offHours === 'hold' && (hour < 10 || hour >= 20)
  const got: Record<string, number> = {}
  for (const e of Object.values(doc.leads)) if (e.rep && e.assignedAt && localDay(new Date(e.assignedAt)) === today) got[e.rep] = (got[e.rep] ?? 0) + 1
  const open = (r: string) => (a.pool[r]?.on ?? true) && (got[r] ?? 0) < (a.pool[r]?.cap || Infinity)
  const pick = (skip?: string) => {
    for (let i = 0; i < reps.length; i++) {
      const r = reps[(a.turn + i) % reps.length]
      if (r !== skip && open(r)) {
        a.turn = (a.turn + i + 1) % reps.length
        got[r] = (got[r] ?? 0) + 1
        return r
      }
    }
    return null
  }
  const sys = { name: 'Auto-assign', role: 'owner' }
  let changed = false
  const fresh = leadList(doc, m)
    .filter((l) => l.created >= a.since)
    .sort((x, y) => x.created.localeCompare(y.created))
  for (const l of fresh) {
    const e = doc.leads[l.id]
    const rep = repOf(doc, l.id)
    const stage = stageOf(doc, l.id)
    if (a.method === 'turns' && !hold && rep === 'Unassigned' && stage === 'New lead') {
      const r = pick()
      if (!r) continue
      applyOps(doc, [{ t: 'lead', id: l.id, name: l.name, patch: { rep: r } }], sys, now)
      doc.leads[l.id].auto = true
      if (doc.settings.auto.assigned !== false)
        doc.tasks.push({
          id: `assigned-${l.id}`, type: 'Message', title: `First message to ${l.name}`, lead: l.name, leadId: l.id,
          context: 'New lead · reply within 15 minutes', rep: r, done: false, date: today, at: localHM(new Date(now.getTime() + 15 * 60e3)), auto: 'assigned',
        })
      changed = true
    } else if (
      a.method === 'turns' && !hold && a.reassignMins > 0 && e?.auto && e.assignedAt && !e.contactedAt && stage === 'New lead' &&
      now.getTime() - new Date(e.assignedAt).getTime() > a.reassignMins * 60e3
    ) {
      const r = pick(rep)
      if (!r) continue
      applyOps(doc, [{ t: 'lead', id: l.id, name: l.name, patch: { rep: r } }], sys, now)
      doc.leads[l.id].auto = true
      doc.leads[l.id].log!.at(-1)!.text = `Reassigned from ${rep} to ${r}: not contacted in ${a.reassignMins} minutes`
      changed = true
    } else if (
      rep === 'Unassigned' && doc.settings.auto.unassigned !== false &&
      now.getTime() - new Date(l.created).getTime() > a.slaMins * 60e3 && !doc.tasks.some((t) => t.id === `unassigned-${l.id}`)
    ) {
      doc.tasks.push({
        id: `unassigned-${l.id}`, type: 'Other', title: `Assign ${l.name}`, lead: l.name, leadId: l.id,
        context: `Unassigned for over ${a.slaMins} minutes`, rep: manager, done: false, date: today, at: localHM(now), urgent: true, auto: 'unassigned',
      })
      changed = true
    }
  }
  return changed
}

// ---- HTTP ----

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

export const loadDoc = async (store: Store) => fillDoc(await store.get('crm', 'json'))
const saveDoc = (store: Store, doc: Doc) => store.put('crm', JSON.stringify(doc))

/** Auto-assign pass, for the cron and for each page load. */
export async function tick(store: Store, m: MetaData | null | undefined, staff: { name: string; role: string; active: boolean }[]) {
  const doc = await loadDoc(store)
  if (autoAssign(doc, m, staff)) await saveDoc(store, doc)
  return doc
}

/** Handles /api/crm and /api/sheet. Returns null for any other path. */
export async function handleCrm(
  req: Request,
  user: User,
  store: Store,
  meta: () => Promise<MetaData | null | undefined>,
  staff: () => Promise<{ name: string; role: string; active: boolean }[]>,
): Promise<Response | null> {
  const { pathname } = new URL(req.url)
  if (pathname === '/api/crm' && req.method === 'GET') {
    const doc = await tick(store, await meta().catch(() => null), await staff())
    return json(200, viewDoc(doc, user))
  }
  if (pathname === '/api/crm' && req.method === 'POST') {
    const body = await req.json().catch(() => null)
    if (!Array.isArray(body?.ops) || body.ops.length > 500) return json(400, { error: 'Send {ops: [...]}.' })
    const doc = await loadDoc(store)
    const err = applyOps(doc, body.ops, user)
    if (err) return json(403, { error: err, doc: viewDoc(await loadDoc(store), user) })
    await saveDoc(store, doc)
    return json(200, viewDoc(doc, user))
  }
  if (pathname === '/api/sheet' && req.method === 'POST') {
    if (user.role !== 'owner') return json(403, { error: 'Only the owner can run the backup.' })
    const doc = await loadDoc(store)
    const url = doc.settings.sheet.url
    // Only Apps Script web apps: the server will not fetch any other address.
    if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url)) return json(400, { error: 'Add the Apps Script web app URL first.' })
    const tabs: Record<string, unknown[]> | undefined = await req.json().then((b) => b?.tabs, () => undefined)
    if (!tabs || typeof tabs !== 'object') return json(400, { error: 'Send {tabs: {name: rows}}.' })
    const res = await fetch(url, { method: 'POST', body: JSON.stringify({ tabs }), headers: { 'Content-Type': 'application/json' } }).catch((e) => e as Error)
    const ok = res instanceof Response && res.ok && (await res.json().catch(() => ({}))).ok === true
    const fresh = await loadDoc(store)
    const rows = Object.values(tabs).reduce((n, t) => n + Math.max(0, (t?.length ?? 0) - 1), 0)
    fresh.history = [{ what: 'Google Sheet backup', detail: ok ? `${rows} rows copied` : 'The sheet did not answer', ok, at: new Date().toISOString(), by: user.name }, ...fresh.history].slice(0, 100)
    if (ok) fresh.settings.sheet.last = new Date().toISOString()
    await saveDoc(store, fresh)
    return ok ? json(200, viewDoc(fresh, user)) : json(502, { error: 'The Google Sheet did not accept the backup. Check the web app URL and that it is deployed for "Anyone".' })
  }
  return null
}
