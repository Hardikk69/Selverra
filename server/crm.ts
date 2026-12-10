// The CRM's own data: stage moves, owners, notes, call and visit log, purchases, leads added by
// hand, tasks and settings. One key ('crm') in Supabase's kv table, shared by the Worker and the Vite dev server.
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
import { attribute, psidOf, scopeMeta } from './scope.ts'
import { DATE_ERROR, EMAIL_ERROR, PHONE_ERROR, validDate, validEmail, validPhone } from './valid.ts'

type Row = Record<string, any>
type Store = {
  get(key: string, type: 'json'): Promise<any>
  put(key: string, value: string): Promise<void>
}
/** team: a manager's salespeople (server/auth.ts), for the 'Their team' scope. */
type User = { name: string; role: string; team?: string[] }

export type Note = { at: string; who: string; text: string }
export type LogEntry = { at: string; who: string; kind: string; text: string }
export type Purchase = {
  items: string
  weight: string
  amount: number
  bill: string
  at?: string
  /** Where this specific purchase came from (e.g. Event, Walk-in, Reference, Repeat, or Meta/Ad). */
  source?: string
  /** Event id (Doc.events) if this purchase was driven by an event. */
  eventId?: string
  /** Who referred them for this purchase, if Reference. */
  refBy?: string
  by?: string
}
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
  /** Booked studio visit, local 'YYYY-MM-DDTHH:MM'. */
  visitAt?: string
  visit?: Visit
  notes?: Note[]
  log?: LogEntry[]
  /** Latest purchase (kept for backward compatibility). */
  purchase?: Purchase
  /** Full list of purchases, oldest first, each with its own source/event attribution. */
  purchases?: Purchase[]
  /** Contact details typed in by hand; name, phone and email override what Meta sent. */
  contact?: Contact
  /** Regular, HNI or Ultra HNI. HNI and Ultra HNI leads are open to every BDM. */
  category?: string
  /** The event (Doc.events id) this lead came through: a guest, or someone a guest sent. */
  event?: string
  /** Who sent them, as typed. */
  refBy?: string
  /** A decision on the lead, kept apart from its stage so the progress stays: 'Not interested' or 'Future contact'. */
  flag?: string
  /** Future contact: the day to get back to them. */
  flagDate?: string
  /** Every stage this lead has been at, so the stage bar greys out the ones it skipped. Missing = all up to its stage. */
  reached?: string[]
  /** Soft delete: hidden everywhere; the owner can restore it. */
  deleted?: { at: string; by: string }
  /** Collections added on top of the lead's original one. */
  collections?: string[]
}
/** The pipeline in order. Decisions (DECISIONS) are flags on top of it, not stages. */
export const PIPELINE = ['New lead', 'Messaged', 'Call 1', 'Call 2', 'Call 3', 'Call 4', 'Visit scheduled', 'Purchased'] as const
export const DECISIONS = ['Not interested', 'Future contact'] as const
/** The stages a lead has been at: its log of them, or for older leads every stage up to the current one. */
export const reachedOf = (e: Edit | undefined, stage: string): string[] =>
  e?.reached?.length ? e.reached : PIPELINE.slice(0, Math.max(0, PIPELINE.indexOf(stage as (typeof PIPELINE)[number])) + 1)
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
  /** Automatic follow-up rules by id (AUTO_RULES); missing = off, so each rule is switched on by hand. */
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
  /** Events: date, host, expenses, check-ins, who it is shared with (src/pages/Events.tsx). */
  events: Row[]
  /** The owner's busy times on the Calendar: { id, date, from, to, note }. Only the owner and managers see them. */
  slots: Row[]
  /** Lead id -> its number, shown as SLN-0001 (lead_numbers table). Filled when the doc is sent, never saved with it. */
  numbers?: Record<string, number>
}

export type Op =
  | { t: 'lead'; id: string; name?: string; patch: Pick<Edit, 'stage' | 'rep' | 'status' | 'collection' | 'collections' | 'purchase' | 'visitAt' | 'contact' | 'category' | 'event' | 'refBy' | 'flag'> & { followDate?: string; outcome?: string } }
  /** Owner or manager: soft-delete a lead. restore: owner only, brings it back. */
  | { t: 'del'; id: string; restore?: boolean }
  | { t: 'note'; id: string; text: string }
  /** Owner or manager fills in the price of a sale a salesperson logged (purchases[n]). */
  | { t: 'price'; id: string; n: number; amount: number; weight?: string; bill?: string }
  | { t: 'call'; id: string; name?: string; outcome: Outcome; note?: string; visitAt?: string; followDate?: string; call?: number }
  | { t: 'visit'; id: string; name?: string; state: 'confirmed' | 'arrived' | 'no-show' | 'left'; consultant?: string; note?: string }
  | { t: 'add'; lead: Row }
  | { t: 'task'; task: Row }
  | { t: 'untask'; id: string }
  | { t: 'settings'; patch: Partial<Settings> }
  | { t: 'modules'; v: Row }
  | { t: 'history'; entry: Row }
  | { t: 'event'; event: Row }
  | { t: 'unevent'; id: string }
  | { t: 'slot'; slot: Row }
  | { t: 'unslot'; id: string }

export const OUTCOMES = ['No answer', 'Talked', 'Messaged', 'Visit booked', 'Call later', 'Not interested', 'No reply', 'Other'] as const
export type Outcome = (typeof OUTCOMES)[number]

/** The automatic follow-up rules. Tasks.tsx shows them; the ids key Settings.auto. */
export const AUTO_RULES: { group: string; rules: { id: string; title: string; sub: string }[] }[] = [
  {
    group: 'When a lead arrives',
    rules: [
      { id: 'hni', title: 'Lead marked HNI or Ultra HNI', sub: 'Review task for the BDMs, unless a BDM marked it' },
    ],
  },
  {
    group: 'While chasing',
    rules: [
      { id: 'messaged', title: 'Lead moves to Messaged', sub: 'Call task for the next day' },
      { id: 'noAnswer', title: 'A call is not answered', sub: 'Next call task after 1 day, up to Call 4' },
    ],
  },
  {
    group: 'Around a visit or a date',
    rules: [
      { id: 'visit', title: 'Studio visit is booked', sub: 'Visit task at that time, plus a confirm call task 2 hours before' },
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
  'tasks.open': true, 'tasks.scope': 'Only their own', 'tasks.own': true, 'tasks.assign': false, 'tasks.edit': false,
  'tasks.delete': false, 'tasks.rules': false,
  'sync.open': false, 'settings.open': false,
  'events.open': false, 'events.edit': false,
}
export const DEFAULT_ACCESS: Record<string, Access> = {
  sales: SALES_ACCESS,
  managers: {
    ...Object.fromEntries(Object.entries(SALES_ACCESS).map(([k, v]) => [k, typeof v === 'string' ? 'Their team' : true])),
    'dashboard.spend': false,
    'sync.open': false,
    // Campaigns are for the owner and the agency only.
    'campaigns.open': false,
    // Managers see only the events shared with them, and only to read.
    'events.edit': false,
  },
  // A BDM qualifies HNI leads and hands them to a showroom salesperson, so they may assign.
  bdm: { ...SALES_ACCESS, 'leads.import': true, 'leads.assign': true, 'events.open': true, 'events.edit': true },
  agency: {
    ...Object.fromEntries(Object.entries(SALES_ACCESS).map(([k, v]) => [k, typeof v === 'string' ? 'Everyone' : false])),
    'dashboard.open': true,
    'dashboard.spend': true,
    'campaigns.open': true,
  },
}
export const groupOf = (role: string) =>
  role === 'manager' ? 'managers' : role === 'sales' ? 'sales' : role === 'agency' ? 'agency' : role === 'bdm' ? 'bdm' : 'owners'

export const CATEGORIES = ['Regular', 'HNI', 'Ultra HNI'] as const
export const purchasesOf = (e?: Edit): Purchase[] => (e?.purchases?.length ? e.purchases : e?.purchase ? [e.purchase] : [])
/**
 * A purchase the lead's own source (its campaign or channel) earned: not put down to an event, a referrer,
 * a walk-in or a repeat visit. Older purchases saved before sources existed count for the lead's source.
 */
export const fromLeadSource = (p: Purchase, leadSource: string) => !p.eventId && (!p.source || p.source === leadSource)
/** HNI and Ultra HNI leads: a BDM sees and works them whoever they are assigned to. */
export const isHni = (doc: Doc, id: string) => doc.leads[id]?.category === 'HNI' || doc.leads[id]?.category === 'Ultra HNI'
/** A manager's own people: themselves, their salespeople, and nobody yet (so they can hand new leads out). */
const inTeam = (user: User, rep: string) => user.role === 'manager' && !!user.team && (rep === 'Unassigned' || user.team.includes(rep))
/** Leads this user sees when their scope is 'Only their own' or 'Their team': their own, plus HNI for a BDM, plus their team's for a manager. */
const ownLead = (doc: Doc, user: User) => (id: string) => {
  const rep = repOf(doc, id)
  return rep === user.name || (user.role === 'bdm' && isHni(doc, id)) || inTeam(user, rep)
}
/** Tasks for every BDM, such as reviewing a lead someone marked HNI. */
export const BDM_DESK = 'BDM'
/**
 * A task this user sees on 'Only their own': their own; for a BDM also the BDM desk's.
 * A salesperson's calls and visits on an HNI lead stay theirs: the BDM sees the lead, not its sales tasks.
 */
const ownTask = (user: User) => (t: Row) => t.rep === user.name || (user.role === 'bdm' && t.rep === BDM_DESK) || inTeam(user, t.rep)
/** Owner and BDMs see every event; a manager only the ones shared with them; nobody else any. */
export const seesEvent = (user: User, ev: Row) =>
  user.role === 'owner' || user.role === 'bdm' || (user.role === 'manager' && (ev.sharedWith ?? []).includes(user.name))

/** What a user may do. The owner may do everything; scopes answer 'Everyone'. */
export function can(user: User, key: string, s: Settings): boolean | string {
  if (user.role === 'owner') return key.endsWith('.scope') ? 'Everyone' : true
  const g = groupOf(user.role)
  if (g === 'managers' && key === 'campaigns.open') return false
  return s.access[g]?.[key] ?? DEFAULT_ACCESS[g]?.[key] ?? false
}
/** Cut to their own (or, for a manager, their team's) records? 'Their team' means everyone for anyone without a team list. */
const ownOnly = (user: User, section: string, s: Settings) => {
  const v = can(user, `${section}.scope`, s)
  return v === 'Only their own' || (v === 'Their team' && user.role === 'manager' && !!user.team)
}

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
    events: [],
    slots: [],
  }
}

/** A saved doc with any settings added since it was saved filled in. */
export function fillDoc(d: Partial<Doc> | null | undefined): Doc {
  const f = freshDoc()
  if (!d) return f
  const s = (d.settings ?? {}) as Partial<Settings>
  // 'Site visit' was renamed 'Studio visit'; per-lead assignment tasks are no longer made (managers assign once).
  const tasks = (d.tasks ?? f.tasks)
    .filter((t) => t.auto !== 'assigned' && t.auto !== 'unassigned')
    .map((t) => (t.type === 'Site visit' ? { ...t, type: 'Studio visit' } : t))
  // 'No reply' is a call result now, not a stage: those leads stay at their last call.
  // 'Not interested' and 'Future contact' are decisions now: the lead goes back to the stage it was at, with the flag.
  const before = (e: Edit) => [...(e.log ?? [])].reverse().find((x) => x.kind === 'stage' && x.text.endsWith(`→ ${e.stage}`))?.text.match(/^Stage: (.+) → /)?.[1]
  const unstage = (e: Edit): Edit => {
    if (e.stage === 'No reply') return { ...e, stage: 'Call 4' }
    if (!(DECISIONS as readonly string[]).includes(e.stage ?? '')) return e
    const back = before(e)
    return { ...e, stage: back && (PIPELINE as readonly string[]).includes(back) ? back : 'New lead', flag: e.flag ?? e.stage }
  }
  const leads = Object.fromEntries(Object.entries(d.leads ?? {}).map(([id, e]) => [id, unstage(e)]))
  const added = (d.added ?? []).map((l) => (l.stage === 'No reply' ? { ...l, stage: 'Call 4' } : (DECISIONS as readonly string[]).includes(l.stage) ? { ...l, stage: 'New lead' } : l))
  for (const l of d.added ?? []) if ((DECISIONS as readonly string[]).includes(l.stage) && !leads[l.id]?.flag) leads[l.id] = { ...leads[l.id], flag: l.stage }
  return {
    ...f,
    ...d,
    leads,
    added,
    tasks,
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
/** A contact value that is not valid, or null. Empty is fine (it clears the field); 'No phone' is a lead without one. */
export const fieldError = (k: string, v: string): string | null => {
  const x = v.trim()
  if (!x || x === 'No phone') return null
  if ((k === 'phone' || k === 'alt') && !validPhone(x)) return PHONE_ERROR
  if (k === 'email' && !validEmail(x)) return EMAIL_ERROR
  if ((k === 'birthday' || k === 'anniversary') && !validDate(x)) return DATE_ERROR
  return null
}

/**
 * Apply edits to the doc in place. Returns an error, or null when every op was allowed.
 * Run on a copy: an error part-way leaves earlier ops applied.
 */
export function applyOps(doc: Doc, ops: Op[], user: User, now = new Date()): string | null {
  const at = now.toISOString()
  const s = doc.settings
  const staff = user.role === 'owner' || user.role === 'manager'
  const mine = (id: string) => staff || ownLead(doc, user)(id)
  const edit = (id: string) => (doc.leads[id] ??= {})
  const log = (id: string, kind: string, text: string) => {
    const e = edit(id)
    e.log = [...(e.log ?? []), { at, who: user.name, kind, text: clip(text) }].slice(-200)
  }
  let n = 0
  const task = (rule: string, id: string, name: string, type: string, title: string, context: string, date: string, time: string) => {
    if (s.auto[rule] !== true) return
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
    if (!(PIPELINE as readonly string[]).includes(to)) return 'That stage does not exist.'
    if (to === 'Visit scheduled' && !extra.visitAt) return 'Pick the visit date and time.'
    const e = edit(id)
    reach(id, from, to)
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
      close(id, ['Studio visit'])
      task('visit', id, name, 'Studio visit', `Studio visit: ${name}`, 'Booked visit', date, time)
      task('visit', id, name, 'Call', `Confirm visit with ${name}`, `Visit at ${time}`, date, minus2h(time))
      log(id, 'visit', `Visit booked for ${date} ${time}`)
    }
    if (to === 'Purchased') {
      close(id)
      task('purchased', id, name, 'Call', `Thank-you call: ${name}`, 'Bought 3 days ago', localDay(now, 3), '11:00')
    }
    return null
  }
  /** Log that the lead is at `to`; the first time, older leads count every stage up to where they were. */
  const reach = (id: string, from: string, to: string) => {
    const e = edit(id)
    const was = reachedOf(e, from)
    if (!was.includes(to)) e.reached = [...was, to]
    else e.reached ??= was
  }
  /** Mark a decision ('' takes it off). The stage and its progress stay. */
  const setFlag = (id: string, name: string, flag: string, followDate?: string) => {
    if (flag && !(DECISIONS as readonly string[]).includes(flag)) return 'Pick Not interested or Future contact.'
    if (flag === 'Future contact' && !validDate(followDate ?? '')) return 'Pick the date to contact them again.'
    const e = edit(id)
    const was = e.flag
    e.flag = flag || undefined
    e.flagDate = flag === 'Future contact' ? followDate : undefined
    log(id, 'stage', flag ? `Marked ${flag}${e.flagDate ? ` · contact on ${e.flagDate}` : ''}` : `${was ?? 'Decision'} removed`)
    if (flag) close(id)
    // Asked for: the task is made whatever the automatic rules say.
    if (flag === 'Future contact')
      doc.tasks.push({
        id: `future-${id}-${now.getTime().toString(36)}-${n++}`, type: 'Future contact', title: `Contact ${name} again`, lead: name, leadId: id,
        context: 'Asked to be contacted later', rep: repOf(doc, id), done: false, date: followDate, at: '11:00', auto: 'future',
      })
    return null
  }

  for (const op of ops) {
    if (op.t === 'lead') {
      const { patch } = op
      // Tagging a lead to an event (guest list upload) is an events right, whoever the lead belongs to.
      const tagOnly = Object.keys(patch).every((k) => k === 'event') && can(user, 'events.edit', s) === true
      if (!mine(op.id) && !tagOnly) return 'You can only change your own leads.'
      if ((patch.category !== undefined || patch.refBy !== undefined || (patch.event !== undefined && !tagOnly)) && !can(user, 'leads.edit', s))
        return 'You are not allowed to edit leads.'
      if (patch.category !== undefined && patch.category && !(CATEGORIES as readonly string[]).includes(patch.category)) return 'Pick Regular, HNI or Ultra HNI.'
      if (patch.event && !doc.events.some((x) => x.id === patch.event)) return 'That event no longer exists.'
      if (patch.rep !== undefined && !can(user, 'leads.assign', s)) return 'You are not allowed to assign leads.'
      if (patch.rep !== undefined && user.role === 'manager' && user.team && ![user.name, 'Unassigned', ...(user.team ?? [])].includes(patch.rep))
        return 'You can assign leads only to your own salespeople.'
      if ((patch.status !== undefined || patch.collection !== undefined || patch.collections !== undefined) && !can(user, 'leads.edit', s)) return 'You are not allowed to edit leads.'
      // The collection the lead came in for is the owner's to change; others add collections beside it.
      const first = doc.leads[op.id]?.collection ?? doc.added.find((l) => l.id === op.id)?.collection
      if (patch.collection !== undefined && user.role !== 'owner' && first && first !== '—' && patch.collection !== first)
        return 'Only the owner can change the original collection. Add another one instead.'
      if (patch.flag !== undefined && !can(user, 'leads.stage', s)) return 'You are not allowed to change stages.'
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
        for (const t of doc.tasks)
          if (t.leadId !== op.id || t.done) continue
          // The "Assign X" alert is done once X has someone; the lead's other tasks follow it.
          else if (t.id === `unassigned-${op.id}`) t.done = true
          else if (t.rep !== BDM_DESK) t.rep = e.rep
        log(op.id, 'assign', `Assigned to ${e.rep}`)
      }
      if (patch.status !== undefined) e.status = clip(patch.status, 20)
      if (patch.category !== undefined && patch.category !== e.category) {
        const wasHni = isHni(doc, op.id)
        e.category = patch.category || undefined
        log(op.id, 'edit', `Category: ${patch.category || 'Regular'}`)
        // Someone outside the BDM team spotted an HNI: put it in front of the BDMs.
        if (!wasHni && isHni(doc, op.id) && user.role !== 'bdm' && s.auto.hni === true)
          doc.tasks.push({
            id: `hni-${op.id}-${now.getTime().toString(36)}`, type: 'Other', title: `Review ${patch.category} lead: ${name}`, lead: name, leadId: op.id,
            context: `Marked ${patch.category} by ${user.name} · with ${repOf(doc, op.id)}`, rep: BDM_DESK, done: false,
            date: localDay(now), at: localHM(now), urgent: true, auto: 'hni',
          })
      }
      if (patch.event !== undefined && patch.event !== e.event) {
        e.event = patch.event || undefined
        log(op.id, 'edit', patch.event ? `Came through event: ${doc.events.find((x) => x.id === patch.event)?.name}` : 'Removed from event')
      }
      if (patch.refBy !== undefined) e.refBy = clip(patch.refBy.trim(), 100) || undefined
      if (patch.collection !== undefined) e.collection = clip(patch.collection, 60)
      if (patch.collections !== undefined) {
        const list = [...new Set((Array.isArray(patch.collections) ? patch.collections : []).map((c) => clip(c, 60).trim()).filter(Boolean))].slice(0, 20)
        const added = list.filter((c) => !(e.collections ?? []).includes(c))
        // Owners may take one off; everyone else only adds.
        if (user.role !== 'owner' && (e.collections ?? []).some((c) => !list.includes(c))) return 'Only the owner can remove a collection.'
        e.collections = list.length ? list : undefined
        if (added.length) log(op.id, 'edit', `Collection added: ${added.join(', ')}`)
      }
      if (patch.contact) {
        // An empty value clears the field, so Meta's original shows again.
        const c = { ...e.contact }
        for (const k of CONTACT_FIELDS) {
          const v = patch.contact[k]
          if (v === undefined) continue
          if (/•/.test(v)) return 'Phone numbers are hidden for you, so they cannot be edited.'
          const bad = fieldError(k, v)
          if (bad) return bad
          if (v.trim()) c[k] = clip(v.trim(), k === 'address' ? 300 : 100)
          else delete c[k]
        }
        e.contact = c
        log(op.id, 'edit', `Contact details updated: ${Object.keys(patch.contact).join(', ')}`)
      }
      if (patch.purchase) {
        const p = patch.purchase
        const amount = Number(p.amount)
        // A salesperson notes only what was bought; the owner or a manager adds the amount later ('price').
        if (!clip(p.items).trim()) return 'Enter what they bought.'
        if (user.role === 'sales' ? !(amount >= 0) : !(amount > 0)) return 'Enter what they bought and the amount.'
        // The lead's own event is always valid (deleting an event untags its leads); a salesperson's copy has no events list.
        if (p.eventId && p.eventId !== e.event && !doc.events.some((x) => x.id === p.eventId)) return 'That event no longer exists.'
        const next: Purchase = {
          items: clip(p.items, 300),
          weight: clip(p.weight, 40),
          amount,
          bill: clip(p.bill, 60),
          at,
          ...(p.source ? { source: clip(p.source, 60) } : {}),
          ...(p.eventId ? { eventId: clip(p.eventId, 80) } : {}),
          ...(p.refBy?.trim() ? { refBy: clip(p.refBy.trim(), 100) } : {}),
          by: user.name,
        }
        e.purchases = [...purchasesOf(e), next]
        e.purchase = next
        const evName = next.eventId ? doc.events.find((x) => x.id === next.eventId)?.name : undefined
        const via = evName ? ` via ${evName}` : next.source ? ` (${next.source})` : ''
        log(op.id, 'purchase', `Bought ${next.items}${amount ? ` for ₹${amount.toLocaleString('en-IN')}` : ''}${via}${next.bill ? ` · bill ${next.bill}` : ''}`)
      }
      if (patch.stage !== undefined) {
        const err = setStage(op.id, name, patch.stage, { visitAt: patch.visitAt })
        if (err) return err
        // What happened on that call or message, when the salesperson wrote it down.
        if (patch.outcome?.trim()) {
          e.contactedAt ??= at
          log(op.id, patch.stage === 'Messaged' ? 'message' : 'call', `${patch.stage}: ${patch.outcome.trim()}`)
        }
      }
      if (patch.flag !== undefined) {
        const err = setFlag(op.id, name, patch.flag, patch.followDate)
        if (err) return err
        if (patch.outcome?.trim()) log(op.id, 'call', `${patch.flag || 'Decision removed'}: ${patch.outcome.trim()}`)
      }
    } else if (op.t === 'del') {
      if (op.restore ? user.role !== 'owner' : user.role !== 'owner' && user.role !== 'manager')
        return op.restore ? 'Only the owner can restore a lead.' : 'Only the owner or a manager can delete a lead.'
      if (!mine(op.id)) return 'You can only delete leads you see.'
      const e = edit(op.id)
      e.deleted = op.restore ? undefined : { at, by: user.name }
      log(op.id, 'edit', op.restore ? 'Restored' : 'Deleted')
      if (!op.restore) close(op.id)
    } else if (op.t === 'price') {
      if (user.role === 'sales' || !can(user, 'leads.purchase', s) || !mine(op.id)) return 'Only the owner or a manager can price a sale.'
      const e = edit(op.id)
      const list = purchasesOf(e)
      const p = list[op.n]
      const amount = Number(op.amount)
      if (!p) return 'That purchase is gone.'
      if (!(amount > 0)) return 'Enter the amount.'
      const next = { ...p, amount, ...(op.weight !== undefined ? { weight: clip(op.weight, 40) } : {}), ...(op.bill !== undefined ? { bill: clip(op.bill, 60) } : {}) }
      e.purchases = list.map((x, i) => (i === op.n ? next : x))
      e.purchase = e.purchases.at(-1)
      log(op.id, 'purchase', `Price added for ${p.items}: ₹${amount.toLocaleString('en-IN')}${next.bill ? ` · bill ${next.bill}` : ''}`)
    } else if (op.t === 'note') {
      if (!mine(op.id)) return 'You can only add notes to your own leads.'
      const text = clip(op.text).trim()
      if (!text) return 'The note is empty.'
      const e = edit(op.id)
      e.notes = [{ at, who: user.name, text }, ...(e.notes ?? [])].slice(0, 200)
    } else if (op.t === 'call') {
      if (!mine(op.id)) return 'You can only log calls on your own leads.'
      if (!can(user, 'leads.stage', s)) return 'You are not allowed to change stages.'
      if (op.outcome === 'Other' && !op.note?.trim()) return 'Write what happened on the call.'
      const e = edit(op.id)
      const name = nameOf(doc, op.id, op.name)
      const stage = stageOf(doc, op.id)
      e.contactedAt ??= at
      log(op.id, op.outcome === 'Messaged' ? 'message' : 'call', op.note?.trim() ? `${op.outcome}: ${op.note.trim()}` : op.outcome)
      // `call`: the step clicked on the stage bar (Call 1-4), so the result is for that call, not the one after it.
      const picked = Number.isInteger(op.call) && op.call! >= 1 && op.call! <= 4 ? op.call! : 0
      const calls = picked ? picked - 1 : Number(stage.match(/^Call (\d)$/)?.[1] ?? 0)
      let err: string | null = null
      if (picked && ['Messaged', 'Other'].includes(op.outcome)) err = setStage(op.id, name, `Call ${picked}`)
      if (op.outcome === 'Messaged') {
        if (stage === 'New lead') err = setStage(op.id, name, 'Messaged')
        else close(op.id, ['Message'])
      } else {
        close(op.id, ['Call'])
        if (op.outcome === 'No answer') {
          // The fourth miss: the stage stays at Call 4 and no more call is booked.
          if (calls >= 3) err = setStage(op.id, name, 'Call 4')
          else {
            err = setStage(op.id, name, `Call ${calls + 1}`)
            task('noAnswer', op.id, name, 'Call', `Call ${name} again`, `Call ${calls + 2} · no answer last time`, localDay(now, 1), localHM(now))
          }
        } else if (op.outcome === 'Talked') {
          if (calls < 4 && !['Visit scheduled', 'Purchased'].includes(stage)) err = setStage(op.id, name, `Call ${calls + 1}`)
        } else if (op.outcome === 'Visit booked') err = setStage(op.id, name, 'Visit scheduled', { visitAt: op.visitAt })
        else if (op.outcome === 'Call later') err = setFlag(op.id, name, 'Future contact', op.followDate)
        else if (op.outcome === 'Not interested') err = setFlag(op.id, name, 'Not interested')
        // 'No reply' and 'Other': the result is the record; the stage stays and the call task is ticked off.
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
        if (stageOf(doc, op.id) !== 'Purchased') {
          reach(op.id, stageOf(doc, op.id), 'Visit scheduled')
          e.stage = 'Visit scheduled'
        }
        close(op.id, ['Studio visit'])
        log(op.id, 'visit', `Arrived at the store${v.consultant ? `, with ${v.consultant}` : ''}${extra}`)
      } else if (op.state === 'no-show') {
        v.noShow = true
        close(op.id, ['Studio visit'])
        log(op.id, 'visit', `Did not come for the visit${extra}`)
        task('postVisit', op.id, name, 'Call', `Rebook visit: ${name}`, 'Missed their studio visit', localDay(now, 1), '11:00')
      } else if (op.state === 'left') {
        v.outcome = 'Left without buying'
        log(op.id, 'visit', `Left without buying${extra}`)
        task('postVisit', op.id, name, 'Call', `Post-visit call: ${name}`, `Visited${v.consultant ? ` with ${v.consultant}` : ''}, did not buy yet`, localDay(now, 1), '12:00')
      }
    } else if (op.t === 'add') {
      const l = op.lead
      if (!l || typeof l.id !== 'string' || !l.id) return 'That lead has no id.'
      const i = doc.added.findIndex((x) => x.id === l.id)
      // Checked when typed in: a lead saved before these checks keeps what it has.
      for (const k of ['phone', 'email'] as const) if (l[k] !== doc.added[i]?.[k]) {
        const bad = fieldError(k, String(l[k] ?? ''))
        if (bad) return bad
      }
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
      if (t.date && !validDate(String(t.date))) return DATE_ERROR
      const i = doc.tasks.findIndex((x) => x.id === t.id)
      const was = i >= 0 ? doc.tasks[i] : null
      if (!staff) {
        if (was && !ownTask(user)(was)) return 'You can only change your own tasks.'
        // Ticking off a task on a shared HNI lead keeps its owner; only a change of owner needs assign rights.
        if (t.rep !== user.name && t.rep !== was?.rep && !can(user, 'tasks.assign', s)) return 'You are not allowed to give tasks to others.'
        if (!was && !can(user, 'tasks.own', s)) return 'You are not allowed to add tasks.'
      }
      // Editing a task (anything but ticking it off) is for the owner, and for managers the owner allows.
      const edited = was && (['date', 'at', 'title', 'type', 'context', 'rep', 'urgent', 'leadId'] as const).some((k) => (was[k] ?? '') !== (t[k] ?? ''))
      if (edited && !can(user, 'tasks.edit', s)) return 'You are not allowed to edit tasks.'
      // Who gave it and when, for the bell: stamped here, so nobody can give a task in someone else's name.
      const given = !was || was.rep !== t.rep
      const clean = { ...t, title: clip(t.title, 300), context: clip(t.context, 300), by: given ? user.name : was?.by, givenAt: given ? at : was?.givenAt }
      if (i >= 0) doc.tasks[i] = clean
      else doc.tasks.push(clean)
    } else if (op.t === 'untask') {
      const t = doc.tasks.find((x) => x.id === op.id)
      if (!t) continue
      if ((!staff && !ownTask(user)(t)) || !can(user, 'tasks.delete', s)) return 'You are not allowed to delete this task.'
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
      // Anyone who sees only some leads sends only those leads' entries: keep everyone else's.
      doc.modules = user.role === 'owner' || (staff && !ownOnly(user, 'leads', s)) ? v : mergeModules(doc.modules ?? {}, v, ownLead(doc, user))
    } else if (op.t === 'slot') {
      if (!staff) return 'Only the owner and managers can block time.'
      const v = op.slot ?? {}
      const had = doc.slots.find((x) => x.id === v.id)
      if (had && user.role !== 'owner' && had.by !== user.name) return 'You can only change your own busy time.'
      if (typeof v.id !== 'string' || !v.id) return 'That time has no id.'
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(v.date))) return 'Pick the date.'
      // endDate: the last day of a busy time that runs over several days; empty = the same day.
      const end = v.endDate && v.endDate !== v.date ? String(v.endDate) : ''
      if (end && !/^\d{4}-\d{2}-\d{2}$/.test(end)) return 'Pick the end date.'
      if (end && end < v.date) return 'Pick an end date on or after the start date.'
      if (!/^\d{2}:\d{2}$/.test(String(v.from)) || !/^\d{2}:\d{2}$/.test(String(v.to)) || `${end || v.date}T${v.to}` <= `${v.date}T${v.from}`)
        return 'Pick a start time before the end time.'
      const clean = { id: v.id, date: v.date, ...(end ? { endDate: end } : {}), from: v.from, to: v.to, note: clip(v.note, 200), by: user.name }
      const i = doc.slots.findIndex((x) => x.id === v.id)
      if (i >= 0) doc.slots[i] = clean
      else doc.slots.push(clean)
    } else if (op.t === 'unslot') {
      const had = doc.slots.find((x) => x.id === op.id)
      if (!staff || (had && user.role !== 'owner' && had.by !== user.name)) return 'You can only free your own busy time.'
      doc.slots = doc.slots.filter((x) => x.id !== op.id)
    } else if (op.t === 'history') {
      doc.history = [{ ...op.entry, at, by: user.name }, ...doc.history].slice(0, 100)
    } else if (op.t === 'event') {
      if (can(user, 'events.edit', s) !== true) return 'You are not allowed to change events.'
      const v = op.event ?? {}
      if (typeof v.id !== 'string' || !v.id) return 'That event has no id.'
      if (!clip(v.name, 120).trim()) return 'Give the event a name.'
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(v.date))) return 'Pick the event date.'
      const list = (x: unknown, n: number) => (Array.isArray(x) ? x.filter((y) => typeof y === 'string').slice(0, n) : [])
      const money = (x: unknown) => Math.max(0, Math.round(Number(x) || 0))
      const i = doc.events.findIndex((x) => x.id === v.id)
      const clean = {
        id: v.id,
        name: clip(v.name, 120).trim(),
        date: v.date,
        host: clip(v.host, 120),
        venue: clip(v.venue, 200),
        notes: clip(v.notes, 2000),
        sharedWith: list(v.sharedWith, 50),
        staff: list(v.staff, 50),
        came: list(v.came, 5000),
        walkIns: money(v.walkIns),
        expenses: (Array.isArray(v.expenses) ? v.expenses : []).slice(0, 30).map((x: Row) => ({
          label: clip(x?.label, 60), on: !!x?.on, amount: money(x?.amount), note: clip(x?.note, 200),
        })),
        by: i >= 0 ? doc.events[i].by : user.name,
        at: i >= 0 ? doc.events[i].at : at,
      }
      if (i >= 0) doc.events[i] = clean
      else doc.events.unshift(clean)
    } else if (op.t === 'unevent') {
      if (can(user, 'events.edit', s) !== true) return 'You are not allowed to change events.'
      doc.events = doc.events.filter((x) => x.id !== op.id)
      for (const e of Object.values(doc.leads)) if (e.event === op.id) delete e.event
    }
  }
  // Housekeeping: done tasks older than 60 days go.
  const old = localDay(now, -60)
  doc.tasks = doc.tasks.filter((t) => !t.done || !t.date || t.date >= old)
  return null
}

/** A salesperson's modules save: their own leads' entries from them, everyone else's kept as stored. */
function mergeModules(stored: Row, mine: Row, own: (leadId: string) => boolean): Row {
  const out: Row = { ...stored, catalogue: mine.catalogue ?? stored.catalogue }
  for (const k of ['estimates', 'orders', 'activity', 'services'])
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
  const own = ownLead(doc, user)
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
    tasks: tasksOwn ? doc.tasks.filter(ownTask(user)) : doc.tasks,
    // Shared settings (pipeline, collections, gold rates) stay; per-lead lists are cut to their own leads.
    modules: leadsOwn && doc.modules ? { ...m, ...mergeModules({}, m, own) } : doc.modules,
    settings: { ...s, sheet: { ...s.sheet, url: s.sheet.url ? 'set' : '' } },
    history: [],
    // Read-only viewers (managers) get no costs: the event's money is for those who run it.
    events: doc.events.filter((ev) => seesEvent(user, ev)).map((ev) => (can(user, 'events.edit', s) === true ? ev : { ...ev, expenses: [] })),
    // The owner's and managers' busy times are for each other, to book client visits around them.
    slots: user.role === 'manager' ? doc.slots : [],
  }
}

/** The Meta pull (already campaign-scoped) trimmed to a salesperson's own leads, phones masked if they may not see them. */
/** Assigned to this user or, for a manager, to one of their salespeople. Unassigned leads do not count here. */
const assignedTo = (doc: Doc, user: User) => {
  // One pass over the doc, not a search per lead: the Meta pull can hold thousands.
  const reps = new Set([user.name, ...(user.role === 'manager' ? (user.team ?? []) : [])])
  const ids = new Set([
    ...Object.entries(doc.leads).filter(([, e]) => e.rep && reps.has(e.rep)).map(([id]) => id),
    ...doc.added.filter((l) => reps.has(l.rep) && !doc.leads[l.id]?.rep).map((l) => l.id),
  ])
  return (id: string) => ids.has(id)
}

/** The Meta pull as this user sees it: their campaigns plus every lead assigned to them or their team, then the CRM's own limits. */
export const scopeFor = (m: MetaData, user: User, doc: Doc): MetaData => scopeCrm(scopeMeta(m, user, assignedTo(doc, user)), user, doc)

export function scopeCrm(m: MetaData, user: User, doc: Doc): MetaData {
  if (user.role === 'owner') return m
  const s = doc.settings
  let { leads, social } = m
  if (user.role !== 'manager' && ownOnly(user, 'leads', s)) {
    const own = ownLead(doc, user)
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

/** Off: every lead waits as Unassigned until a manager hands it to one of their salespeople. */
const AUTO_ASSIGN = false

/** Every lead id with its name, arrival time and campaign id: Meta form leads, unfolded chats and comments, and added leads. */
function leadList(doc: Doc, m?: MetaData | null) {
  const out = new Map<string, { id: string; name: string; created: string; campaignId?: string }>()
  const byName = (name?: string) => (name ? m?.campaigns.find((c) => c.name === name)?.id : undefined)
  if (m) {
    const field = (l: Row, k: string) => (l.field_data as Row[] | undefined)?.find((f) => f.name === k)?.values?.[0] ?? ''
    for (const l of m.leads)
      out.set(l.id, {
        id: l.id, name: field(l, 'full_name') || `${field(l, 'first_name')} ${field(l, 'last_name')}`.trim() || 'New lead', created: l.created_time,
        campaignId: m.adsets.find((x) => x.id === l.adset_id)?.campaign_id ?? byName(l.campaign_name),
      })
    const psids = new Set(m.leads.map(psidOf).filter(Boolean))
    const from = attribute(m)
    for (const x of m.social)
      if (!(x.psid && psids.has(x.psid))) out.set(`${x.source}|${x.id}`, { id: `${x.source}|${x.id}`, name: x.name, created: x.created_time, campaignId: from(x).campaignId })
  }
  for (const l of doc.added) out.set(l.id, { id: l.id, name: l.name, created: l.created, campaignId: byName(l.campaign) })
  return [...out.values()]
}

/**
 * Give each unassigned lead from a campaign to the salesperson who has that campaign (the one with
 * the fewest leads today when several share it, skipping anyone switched off in Lead assignment).
 * Round-robin new leads to active salespeople who are switched on and under their daily cap;
 * reassign rotation leads nobody contacted in time; raise a manager task for leads left unassigned.
 * Returns true when it changed the doc.
 */
export function autoAssign(doc: Doc, m: MetaData | null | undefined, staff: { name: string; role: string; active: boolean; campaigns?: string[] }[], now = new Date()): boolean {
  // Managers now assign every lead by hand. Kept, switched off, in case auto-assign comes back.
  if (!AUTO_ASSIGN) return false
  const a = doc.settings.assign
  const reps = staff.filter((x) => x.active && x.role === 'sales').map((x) => x.name)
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
  const all = leadList(doc, m)
  // By campaign: whatever the method, at any hour, and for older leads too once the campaign is given out.
  // ponytail: ignores daily caps, since the manager chose who owns the campaign.
  const holders = (c?: string) =>
    c ? staff.filter((x) => x.active && x.role === 'sales' && (a.pool[x.name]?.on ?? true) && x.campaigns?.includes(c)).map((x) => x.name) : []
  if (doc.settings.auto.byCampaign === true)
    for (const l of all) {
      const who = holders(l.campaignId)
      if (!who.length || repOf(doc, l.id) !== 'Unassigned') continue
      const r = who.reduce((x, y) => ((got[y] ?? 0) < (got[x] ?? 0) ? y : x))
      got[r] = (got[r] ?? 0) + 1
      applyOps(doc, [{ t: 'lead', id: l.id, name: l.name, patch: { rep: r } }], sys, now)
      doc.leads[l.id].log!.at(-1)!.text = `Assigned to ${r}: their campaign`
      changed = true
    }
  const fresh = all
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
    }
  }
  return changed
}

// ---- HTTP ----

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

export const loadDoc = async (store: Store) => fillDoc(await store.get('crm', 'json'))
const saveDoc = (store: Store, doc: Doc) => store.put('crm', JSON.stringify(doc))

/** A lead's number as people see it: SLN-0007. */
export const leadNo = (no?: number) => (no ? `SLN-${String(no).padStart(4, '0')}` : '')

/**
 * Numbers every lead that has none yet, oldest first, and returns lead id -> number. Postgres hands the
 * numbers out (an identity column), so Meta leads and leads added by hand never share one.
 */
export async function numberLeads(store: Store, doc: Doc, m?: MetaData | null): Promise<Record<string, number>> {
  const have: Record<string, number> = (await store.get('lead_numbers', 'json')) ?? {}
  const missing = leadList(doc, m)
    .filter((l) => !have[l.id])
    .sort((a, b) => (a.created ?? '').localeCompare(b.created ?? ''))
    .map((l) => l.id)
  if (!missing.length) return have
  await store.put('lead_numbers', JSON.stringify(missing))
  return (await store.get('lead_numbers', 'json')) ?? have
}

/** Auto-assign and numbering pass over new Meta leads: the cron (every 10 minutes) and Meta's webhook run it. */
export async function tick(store: Store, m: MetaData | null | undefined, staff: { name: string; role: string; active: boolean; campaigns?: string[] }[]) {
  const doc = await loadDoc(store)
  if (autoAssign(doc, m, staff)) await saveDoc(store, doc)
  // Before supabase/schema.sql adds lead_numbers, leads just show no number.
  doc.numbers = await numberLeads(store, doc, m).catch(() => undefined)
  return doc
}

/** Handles /api/crm and /api/sheet. Returns null for any other path. */
export async function handleCrm(req: Request, user: User, store: Store): Promise<Response | null> {
  const { pathname } = new URL(req.url)
  if (pathname === '/api/crm' && req.method === 'GET') {
    // No Meta read (MBs, polled every 15 s): the cron and webhook number and assign Meta leads (tick).
    const doc = await loadDoc(store)
    doc.numbers = await numberLeads(store, doc).catch(() => undefined)
    return json(200, viewDoc(doc, user))
  }
  if (pathname === '/api/crm' && req.method === 'POST') {
    const body = await req.json().catch(() => null)
    if (!Array.isArray(body?.ops) || body.ops.length > 500) return json(400, { error: 'Send {ops: [...]}.' })
    const doc = await loadDoc(store)
    const err = applyOps(doc, body.ops, user)
    if (err) return json(403, { error: err, doc: viewDoc(await loadDoc(store), user) })
    await saveDoc(store, doc)
    // A lead added by hand gets its number now, not at the next refresh.
    if (body.ops.some((o: Op) => o?.t === 'add')) doc.numbers = await numberLeads(store, doc).catch(() => undefined)
    return json(200, viewDoc(doc, user))
  }
  if (pathname === '/api/sheet' && req.method === 'POST') {
    if (user.role !== 'owner') return json(403, { error: 'Only the owner can run the backup.' })
    if (!SHEET_URL.test((await loadDoc(store)).settings.sheet.url)) return json(400, { error: 'Add the Apps Script web app URL first.' })
    const tabs: Record<string, unknown[]> | undefined = await req.json().then((b) => b?.tabs, () => undefined)
    if (!tabs || typeof tabs !== 'object') return json(400, { error: 'Send {tabs: {name: rows}}.' })
    const fresh = await postSheet(store, tabs, user.name)
    return fresh ? json(200, viewDoc(fresh, user)) : json(502, { error: 'The Google Sheet did not accept the backup. Check the web app URL and that it is deployed for "Anyone".' })
  }
  return null
}

// ---- Google Sheet backup ----

/** Only Apps Script web apps: the server will not fetch any other address. */
const SHEET_URL = /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/

/** Sends tabs to the sheet and logs it in the history. Returns the saved doc, or null when the sheet refused. */
async function postSheet(store: Store, tabs: Record<string, unknown[]>, by: string): Promise<Doc | null> {
  const url = (await loadDoc(store)).settings.sheet.url
  if (!SHEET_URL.test(url)) return null
  const res = await fetch(url, { method: 'POST', body: JSON.stringify({ tabs }), headers: { 'Content-Type': 'application/json' } }).catch((e) => e as Error)
  const ok = res instanceof Response && res.ok && (await res.json().catch(() => ({}))).ok === true
  const fresh = await loadDoc(store)
  const rows = Object.values(tabs).reduce((n, t) => n + Math.max(0, (t?.length ?? 0) - 1), 0)
  fresh.history = [{ what: 'Google Sheet backup', detail: ok ? `${rows} rows copied` : 'The sheet did not answer', ok, at: new Date().toISOString(), by }, ...fresh.history].slice(0, 100)
  if (ok) fresh.settings.sheet.last = new Date().toISOString()
  await saveDoc(store, fresh)
  return ok ? fresh : null
}

/**
 * The sheet's tabs built on the server, for the nightly backup: leads, purchases, tasks, studio visits
 * and activity, per the parts and layout chosen in Sync Data. The Campaigns tab (Meta spend and sales
 * per campaign) comes only from a backup run in the browser.
 */
export function sheetTabs(doc: Doc, m?: MetaData | null): Record<string, unknown[][]> {
  const sh = doc.settings.sheet
  const on = (id: string) => sh.parts[id] ?? id !== 'activity'
  // Sheet tab names: at most 100 characters, none of [ ] * ? / \ :
  const tab = (s: string) => String(s ?? '').replace(/[[\]*?/\\:]/g, ' ').slice(0, 90).trim() || 'Leads'
  const fromMeta = new Map((m?.leads ?? []).map((l) => [l.id as string, l as Row]))
  const added = new Map(doc.added.map((l) => [l.id as string, l]))
  const field = (l: Row | undefined, ...k: string[]) => (l?.field_data as Row[] | undefined)?.find((f) => k.includes(f.name))?.values?.[0] ?? ''
  const leads = new Map(
    leadList(doc, m).map((x) => {
      const e = doc.leads[x.id] ?? {}
      const ml = fromMeta.get(x.id)
      const a = added.get(x.id)
      return [x.id, {
        name: e.contact?.name || x.name,
        phone: e.contact?.phone || a?.phone || field(ml, 'phone_number', 'phone'),
        email: e.contact?.email || a?.email || field(ml, 'email', 'work_email'),
        campaign: a?.campaign || ml?.campaign_name || '',
        source: a?.source || (ml ? 'Meta form' : x.id.split('|')[0]),
        created: x.created?.slice(0, 10) ?? '',
        stage: stageOf(doc, x.id),
        rep: repOf(doc, x.id),
        category: e.category ?? '',
        no: leadNo(doc.numbers?.[x.id]),
      }]
    }),
  )
  const who = (id: string) => leads.get(id) ?? { name: doc.leads[id]?.contact?.name || id, phone: '', campaign: '', rep: repOf(doc, id) }
  const tabs: Record<string, unknown[][]> = {}
  if (on('leads'))
    for (const l of leads.values())
      (tabs[tab(sh.layout === 'campaign' ? l.campaign : sh.layout === 'rep' ? l.rep : 'Leads')] ??= [
        ['Lead no.', 'Name', 'Phone', 'Email', 'Campaign', 'Source', 'Arrived', 'Stage', 'Salesperson', 'Category'],
      ]).push([l.no, l.name, l.phone, l.email, l.campaign, l.source, l.created, l.stage, l.rep, l.category])
  const edits = Object.entries(doc.leads)
  if (on('purchases'))
    tabs.Purchases = [
      ['Lead', 'Phone', 'Campaign', 'Salesperson', 'Items', 'Weight', 'Amount (₹)', 'Bill no.', 'Date', 'Source'],
      ...edits.flatMap(([id, e]) => purchasesOf(e).map((p) => {
        const l = who(id)
        return [l.name, l.phone, l.campaign, l.rep, p.items, p.weight, p.amount, p.bill, p.at?.slice(0, 10) ?? '', p.source ?? '']
      })),
    ]
  if (on('tasks'))
    tabs.Tasks = [['Date', 'Time', 'Type', 'Task', 'Lead', 'For', 'Done'], ...doc.tasks.map((t) => [t.date ?? '', t.at ?? '', t.type, t.title, t.lead, t.rep, t.done ? 'Yes' : 'No'])]
  if (on('calendar'))
    tabs['Studio visits'] = [
      ['Visit', 'Lead', 'Salesperson', 'Confirmed', 'Came', 'Consultant', 'Outcome'],
      ...edits.filter(([, e]) => e.visitAt).map(([id, e]) => [
        e.visitAt!.replace('T', ' '), who(id).name, who(id).rep, e.visit?.confirmed ? 'Yes' : 'No',
        e.visit?.arrived ? 'Yes' : e.visit?.noShow ? 'No-show' : '', e.visit?.consultant ?? '', e.visit?.outcome ?? (purchasesOf(e).length ? 'Bought' : ''),
      ]),
    ]
  if (on('activity'))
    tabs.Activity = [
      ['When', 'Lead', 'Who', 'What'],
      ...edits.flatMap(([id, e]) => (e.log ?? []).map((x) => [x.at.replace('T', ' ').slice(0, 16), who(id).name, x.who, x.text])),
    ]
  return tabs
}

/**
 * The Worker cron calls this every 10 minutes: from 10 pm store time, once a day, it backs up to the
 * Google Sheet when automatic backup is on, with nobody signed in. Skipped if a backup ran in the last 2 hours.
 */
export async function nightlySheet(store: Store, meta: () => Promise<MetaData | null | undefined>, now = new Date()) {
  // The hour first: the cron runs every 10 minutes, and the doc is a read of every CRM table.
  if (local(now).slice(11, 13) < '22') return
  const doc = await loadDoc(store)
  const sh = doc.settings.sheet
  const today = localDay(now)
  if (!sh.auto || !SHEET_URL.test(sh.url)) return
  if ((await store.get('sheet.nightly', 'json')) === today || now.getTime() - new Date(sh.last || 0).getTime() < 2 * 3600e3) return
  // One try a night: a sheet that refuses is logged once in the history, not every 10 minutes.
  await store.put('sheet.nightly', JSON.stringify(today))
  const m = await meta()
  doc.numbers = await numberLeads(store, doc, m).catch(() => undefined)
  await postSheet(store, sheetTabs(doc, m), 'Nightly backup')
}
