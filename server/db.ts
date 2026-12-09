// The app's database: Supabase Postgres, one table per kind of record (supabase/schema.sql).
// server/auth.ts, server/crm.ts and the Worker still read and write whole values by key ('users', 'crm',
// 'meta', 'session:…'); this file maps each key to its tables, and a put writes only the rows that
// changed since this store last read them, so two saves of different leads no longer overwrite each other.
// Make one store per request: what it last read is what the next save is compared with.
//
// Server only: the service_role key bypasses row level security, so it must never reach the browser.
//
// ponytail: a save is several requests, not one transaction; a failure part-way leaves some tables
// written. Move saving the doc into a Postgres function (one rpc call) if that ever bites.
import type { Store } from './auth.ts'
import { CONTACT_FIELDS, purchasesOf, type Doc, type Edit } from './crm.ts'

type Row = Record<string, any>

// ---- PostgREST ----

/** Supabase's default "max rows": a read pages through in steps of this. Keep them equal. */
const PAGE = 1000

function rest(url: string | undefined, secret: string | undefined) {
  const base = `${(url ?? '').replace(/\/+$/, '')}/rest/v1/`
  let writes = 0
  const call = async (path: string, method = 'GET', body?: unknown, prefer?: string) => {
    if (!url || !secret) throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are not set')
    if (method !== 'GET') writes++
    const headers: Record<string, string> = { apikey: secret, Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' }
    if (prefer) headers.Prefer = prefer
    const r = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
    if (!r.ok) {
      const text = await r.text()
      const table = path.split('?')[0]
      if (text.includes('PGRST205')) throw new Error(`Table ${table} is missing: run supabase/schema.sql in Supabase -> SQL Editor`)
      throw new Error(`Supabase ${method} ${table}: ${r.status} ${text}`)
    }
    return r
  }
  const chunks = <T>(xs: T[], n: number) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n))
  const quoted = (vs: string[]) => encodeURIComponent(`(${vs.map((v) => `"${v.replace(/["\\]/g, '\\$&')}"`).join(',')})`)
  return {
    /** How many writes this store has sent: a save that sent none changed nothing. */
    writes: () => writes,
    /** `raw` gets each page's response text, for a snapshot no later edit of the rows can reach. */
    async select(table: string, query: string, raw?: string[]): Promise<Row[]> {
      const out: Row[] = []
      for (;;) {
        const text = await (await call(`${table}?select=*${query}&limit=${PAGE}&offset=${out.length}`)).text()
        raw?.push(text)
        const page: Row[] = JSON.parse(text)
        out.push(...page)
        if (page.length < PAGE) return out
      }
    },
    async upsert(table: string, rows: Row[], onConflict: string, resolution = 'merge-duplicates') {
      for (const c of chunks(rows, 500)) await call(`${table}?on_conflict=${onConflict}`, 'POST', c, `resolution=${resolution},return=minimal`)
    },
    async removeIn(table: string, column: string, values: string[]) {
      for (const c of chunks(values, 50)) await call(`${table}?${column}=in.${quoted(c)}`, 'DELETE')
    },
    remove: (table: string, filter: string) => call(`${table}?${filter}`, 'DELETE'),
  }
}

// ---- Tables ----

type Spec = {
  table: string
  /** The app field that is the primary key; for a list, the parent's id ('' = one list for the whole table). */
  key: string
  /** App fields with their own column: snake_case of the name unless renamed. Any other field goes to `extra`. */
  cols: string[]
  ts?: string[]
  num?: string[]
  rename?: Record<string, string>
  order?: string
  /** Keep the array's order in a `position` column. Lists always do. */
  position?: boolean
}
const T = (table: string, key: string, cols: string, order: string, more: Partial<Spec> = {}): Spec => ({ table, key, cols: cols.split(' '), order, ...more })
const L = (table: string, parent: string, cols: string, more: Partial<Spec> = {}): Spec => ({ table, key: parent, cols: cols.split(' '), position: true, ...more })

const STAFF = T('staff', 'id', 'id name email phone role campaigns active mustChange salt hash ver createdAt lastLogin', 'created_at.asc,id.asc', { ts: ['createdAt', 'lastLogin'] })
const VISIT = ['confirmed', 'arrived', 'noShow', 'consultant', 'outcome'] as const
const cap = (s: string) => s[0].toUpperCase() + s.slice(1)
const CRM_LEADS = T(
  'crm_leads',
  'id',
  ['id stage rep status collection category event refBy contactedAt assignedAt auto visitAt', ...VISIT.map((k) => 'visit' + cap(k)), ...CONTACT_FIELDS.map((k) => 'contact' + cap(k))].join(' '),
  'id.asc',
  { ts: ['contactedAt', 'assignedAt', 'visitArrived'], rename: { event: 'event_id' } },
)
const NOTES = L('lead_notes', 'leadId', 'at who text', { ts: ['at'] })
const LOG = L('lead_log', 'leadId', 'at who kind text', { ts: ['at'] })
const PURCHASES = L('lead_purchases', 'leadId', 'items weight amount bill at source eventId refBy by', { ts: ['at'], num: ['amount'] })
const MANUAL = T('manual_leads', 'id', 'id name metaName phone email source campaign adset collection stage status rep created answers thread', 'created.desc.nullslast,id.asc', { ts: ['created'] })
const TASKS = T('tasks', 'id', 'id type title lead leadId context rep done date at urgent auto', 'date.asc.nullsfirst,at.asc.nullsfirst,id.asc')
const EVENTS = T('events', 'id', 'id name date host venue notes sharedWith came walkIns by at', 'at.desc.nullslast,id.asc', { ts: ['at'], num: ['walkIns'] })
const EXPENSES = L('event_expenses', 'eventId', 'label on amount note', { num: ['amount'], rename: { on: 'is_on' } })
const HISTORY = L('backup_history', '', 'what detail ok at by', { ts: ['at'] })
const CATALOGUE = T('catalogue', 'id', 'id sku name collection category metal weight approxPrice tagline accent', 'position.asc', { num: ['approxPrice'], position: true })
const PROFILES = T('lead_profiles', 'leadId', 'leadId birthday anniversary weddingDate occasion budget metal wishlist totalSpend referrals', 'lead_id.asc', { num: ['totalSpend', 'referrals'] })
const at = { ts: ['createdAt'] }
const MODULES: Record<string, Spec> = {
  catalogue: CATALOGUE,
  estimates: T('estimates', 'id', 'id leadId item metal weightGrams ratePerGram makingCharges gstPct total createdAt', 'created_at.desc.nullslast,id.asc', { ...at, num: ['weightGrams', 'ratePerGram', 'makingCharges', 'gstPct', 'total'] }),
  orders: T('custom_orders', 'id', 'id leadId title stage dueDate advance total notes createdAt', 'created_at.desc.nullslast,id.asc', { ...at, num: ['advance', 'total'] }),
  services: T('services', 'id', 'id leadId kind title amount status due createdAt', 'created_at.desc.nullslast,id.asc', { ...at, num: ['amount'] }),
  activity: T('activity_log', 'id', 'id leadId leadName at actor type summary detail', 'at.desc.nullslast,id.asc', { ts: ['at'] }),
  batches: T('reengage_batches', 'id', 'id name occasion count createdAt template', 'created_at.desc.nullslast,id.asc', { ...at, num: ['count'] }),
  teams: T('teams', 'id', 'id name blurb baseRole reportsTo members builtIn', 'position.asc', { position: true }),
  collections: T('collections', 'name', 'name team words on', 'position.asc', { position: true, rename: { on: 'is_on' } }),
}
const META: Record<string, Spec> = {
  campaigns: T('meta_campaigns', 'id', 'id name objective effective_status start_time insights', 'start_time.desc.nullslast,id.asc', { ts: ['start_time'] }),
  adsets: T('meta_adsets', 'id', 'id campaign_id name effective_status daily_budget lifetime_budget destination_type start_time targeting insights', 'id.asc', { ts: ['start_time'] }),
  ads: T('meta_ads', 'id', 'id adset_id campaign_id name effective_status creative insights', 'id.asc'),
  forms: T('meta_forms', 'id', 'id name status leads_count page', 'id.asc', { num: ['leads_count'] }),
  leads: T('meta_leads', 'id', 'id created_time campaign_name adset_id adset_name ad_name platform form field_data', 'created_time.desc.nullslast,id.asc', { ts: ['created_time'] }),
  social: T('meta_conversations', 'key', 'key id source name psid link post created_time thread', 'created_time.desc.nullslast,key.asc', { ts: ['created_time'] }),
}
const SCORES = T('lead_scores', 'leadId', 'leadId score label parts redFlag reasons hash', 'lead_id.asc', { num: ['score'] })

const col = (s: Spec, f: string) => s.rename?.[f] ?? f.replace(/[A-Z]/g, (c) => '_' + c.toLowerCase())
const iso = (v: unknown) => {
  const d = new Date(v as string)
  return isNaN(d.getTime()) ? null : d.toISOString()
}

/** An app row as table columns. */
function toDb(s: Spec, row: Row, i: number): Row {
  const out: Row = {}
  const rest: Row = { ...row }
  for (const f of s.cols) {
    const v = row[f]
    delete rest[f]
    out[col(s, f)] = v == null ? null : s.ts?.includes(f) ? iso(v) : s.num?.includes(f) ? (v === '' || !isFinite(Number(v)) ? null : Number(v)) : v
  }
  if (s.position) out.position = i
  const extra = JSON.parse(JSON.stringify(rest))
  out.extra = Object.keys(extra).length ? extra : null
  return out
}

/** Table columns as the app row; empty columns are left out, as the app never set them. */
function fromDb(s: Spec, r: Row): Row {
  const out: Row = { ...r.extra }
  for (const f of s.cols) {
    const v = r[col(s, f)]
    if (v != null) out[f] = s.ts?.includes(f) ? iso(v) : v
  }
  return out
}

/** JSON with object keys sorted (jsonb reorders them), for telling changed rows apart. */
const stable = (v: unknown) =>
  JSON.stringify(v, (_, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x))
const arr = (x: unknown): Row[] => (Array.isArray(x) ? x.filter((y) => y && typeof y === 'object') : [])

// ---- Doc <-> rows ----

/** A lead's edit as one crm_leads row: contact and visit spread into their own columns. */
function flatEdit(id: string, e: Edit): Row {
  const { notes: _n, log: _l, purchase: _p, purchases: _ps, contact, visit, ...rest } = e
  const out: Row = { ...rest, id }
  for (const k of CONTACT_FIELDS) out['contact' + cap(k)] = contact?.[k]
  for (const k of VISIT) out['visit' + cap(k)] = visit?.[k]
  return out
}
function editOf(r: Row): Edit {
  const { id: _id, ...rest } = r
  const e: Row = {}
  const contact: Row = {}
  const visit: Row = {}
  for (const [k, v] of Object.entries(rest)) {
    const c = CONTACT_FIELDS.find((f) => k === 'contact' + cap(f))
    const vi = VISIT.find((f) => k === 'visit' + cap(f))
    if (c) contact[c] = v
    else if (vi) visit[vi] = v
    else e[k] = v
  }
  if (Object.keys(contact).length) e.contact = contact
  if (Object.keys(visit).length) e.visit = visit
  return e as Edit
}

// ---- The store ----

export function supabaseStore(url: string | undefined, secret: string | undefined): Store {
  const db = rest(url, secret)
  /**
   * What each table held when this store last read or wrote it: key (or list parent) -> row as JSON.
   * Built only when a save needs it, from the response text (the app edits rows in place before saving):
   * a read-only request (most of them) skips the cost, which alone blew the Worker's CPU limit on a large Meta pull.
   */
  const seen = new Map<string, () => Map<string, string>>()
  const once = <T>(f: () => T) => {
    let v: T | undefined
    return () => (v ??= f())
  }
  const pages = (raw: string[]): Row[] => raw.flatMap((t) => JSON.parse(t))

  async function readTable(s: Spec): Promise<Row[]> {
    const raw: string[] = []
    const rows = await db.select(s.table, `&order=${s.order}`, raw)
    seen.set(s.table, once(() => new Map(pages(raw).map((r) => [String(r[col(s, s.key)]), stable(toDb(s, fromDb(s, r), r.position ?? 0))]))))
    return rows.map((r) => fromDb(s, r))
  }
  async function writeTable(s: Spec, rows: Row[]) {
    const prev = (seen.get(s.table) ?? (await readTable(s), seen.get(s.table)!))()
    const next = new Map<string, Row>()
    rows.filter((r) => r[s.key] != null && r[s.key] !== '').forEach((r, i) => next.set(String(r[s.key]), toDb(s, r, i)))
    const changed = [...next].filter(([k, d]) => prev.get(k) !== stable(d)).map(([, d]) => d)
    const gone = [...prev.keys()].filter((k) => !next.has(k))
    if (changed.length) await db.upsert(s.table, changed, col(s, s.key))
    if (gone.length) await db.removeIn(s.table, col(s, s.key), gone)
    seen.set(s.table, once(() => new Map([...next].map(([k, d]) => [k, stable(d)]))))
  }

  /** A list table: rows grouped by parent, in position order. */
  async function readList(s: Spec): Promise<Map<string, Row[]>> {
    const p = s.key && col(s, s.key)
    const raw: string[] = []
    const rows = await db.select(s.table, `&order=${p ? `${p}.asc,` : ''}position.asc`, raw)
    const group = (rs: Row[]) => {
      const groups = new Map<string, Row[]>()
      for (const r of rs) {
        const g = p ? String(r[p]) : ''
        if (!groups.has(g)) groups.set(g, [])
        groups.get(g)!.push(fromDb(s, r))
      }
      return groups
    }
    seen.set(s.table, once(() => new Map([...group(pages(raw))].map(([g, xs]) => [g, stable(xs.map((x, i) => toDb(s, x, i)))]))))
    return group(rows)
  }
  async function writeList(s: Spec, groups: Map<string, Row[]>) {
    const prev = (seen.get(s.table) ?? (await readList(s), seen.get(s.table)!))()
    const p = s.key && col(s, s.key)
    const now = new Map<string, string>()
    for (const g of new Set([...prev.keys(), ...groups.keys()])) {
      const xs = arr(groups.get(g)).map((x, i) => toDb(s, x, i))
      const str = stable(xs)
      if (xs.length) now.set(g, str)
      if (prev.get(g) === (xs.length ? str : undefined)) continue
      const where = p ? `${p}=eq.${encodeURIComponent(g)}&` : ''
      // Overwrite by position, then trim the tail: a failed call leaves the old list or the new one.
      if (xs.length) await db.upsert(s.table, xs.map((x) => (p ? { [p]: g, ...x } : x)), p ? `${p},position` : 'position')
      await db.remove(s.table, `${where}position=gte.${xs.length}`)
    }
    seen.set(s.table, () => now)
  }

  /** Settings rows under one prefix ('crm.', 'modules.', 'meta_pull.'), as an object. */
  async function readSettings(prefix: string): Promise<Row> {
    const raw: string[] = []
    const rows = await db.select('settings', `&key=like.${encodeURIComponent(prefix + '*')}&order=key.asc`, raw)
    seen.set('settings:' + prefix, once(() => new Map(pages(raw).map((r) => [r.key, stable(r.value)]))))
    return Object.fromEntries(rows.map((r) => [r.key.slice(prefix.length), r.value]))
  }
  async function writeSettings(prefix: string, values: Row) {
    const prev = (seen.get('settings:' + prefix) ?? (await readSettings(prefix), seen.get('settings:' + prefix)!))()
    const next = Object.entries(values)
      .filter(([, v]) => v !== undefined)
      .map(([k, value]) => ({ key: prefix + k, value }))
    const changed = next.filter((r) => prev.get(r.key) !== stable(r.value))
    const gone = [...prev.keys()].filter((k) => !next.some((r) => r.key === k))
    if (changed.length) await db.upsert('settings', changed, 'key')
    if (gone.length) await db.removeIn('settings', 'key', gone)
    seen.set('settings:' + prefix, once(() => new Map(next.map((r) => [r.key, stable(r.value)]))))
  }

  async function readDoc(): Promise<Partial<Doc>> {
    const mods = Object.entries(MODULES)
    const [[edits, added, tasks, events, profiles, ...lists], [notes, log, buys, expenses, history], [settings, modSettings]] = await Promise.all([
      Promise.all([CRM_LEADS, MANUAL, TASKS, EVENTS, PROFILES, ...mods.map(([, s]) => s)].map(readTable)),
      Promise.all([NOTES, LOG, PURCHASES, EXPENSES, HISTORY].map(readList)),
      Promise.all([readSettings('crm.'), readSettings('modules.')]),
    ])
    const leads: Record<string, Edit> = {}
    for (const r of edits) {
      const e = editOf(r)
      if (notes.has(r.id)) e.notes = notes.get(r.id) as Edit['notes']
      if (log.has(r.id)) e.log = log.get(r.id) as Edit['log']
      const p = buys.get(r.id) as Edit['purchases']
      if (p?.length) Object.assign(e, { purchases: p, purchase: p.at(-1) })
      leads[r.id] = e
    }
    // The owner's busy times ride in the settings table under crm.slots: no table of their own.
    const { slots, ...crmSettings } = settings as Row
    const anyModules = profiles.length || Object.keys(modSettings).length || lists.some((l) => l.length)
    return {
      leads,
      added,
      tasks,
      events: events.map((ev) => ({ ...ev, expenses: expenses.get(ev.id) ?? [] })),
      history: history.get('') ?? [],
      settings: crmSettings as Doc['settings'],
      slots: arr(slots),
      modules: anyModules
        ? { ...modSettings, ...Object.fromEntries(mods.map(([k], i) => [k, lists[i]])), profiles: Object.fromEntries(profiles.map(({ leadId, ...p }) => [leadId, p])) }
        : undefined,
    }
  }

  async function writeDoc(doc: Doc) {
    const edits = Object.entries(doc.leads ?? {})
    const events = arr(doc.events)
    const { profiles, ...m } = (doc.modules ?? {}) as Row
    const modSettings = Object.fromEntries(Object.entries(m).filter(([k]) => !MODULES[k]))
    await Promise.all([
      writeTable(CRM_LEADS, edits.map(([id, e]) => flatEdit(id, e))),
      writeTable(EVENTS, events.map(({ expenses: _x, ...ev }) => ev)),
      writeTable(MANUAL, arr(doc.added)),
      writeTable(TASKS, arr(doc.tasks)),
      writeList(HISTORY, new Map([['', arr(doc.history)]])),
      writeSettings('crm.', { ...doc.settings, slots: arr(doc.slots) }),
      writeSettings('modules.', modSettings),
      writeTable(PROFILES, Object.entries(profiles ?? {}).map(([leadId, p]) => ({ ...(p as Row), leadId }))),
      ...Object.entries(MODULES).map(([k, s]) => writeTable(s, arr(m[k]))),
    ])
    // After their parents: the foreign keys need the crm_leads and events rows first.
    await Promise.all([
      writeList(NOTES, new Map(edits.map(([id, e]) => [id, e.notes ?? []]))),
      writeList(LOG, new Map(edits.map(([id, e]) => [id, e.log ?? []]))),
      writeList(PURCHASES, new Map(edits.map(([id, e]) => [id, purchasesOf(e)]))),
      writeList(EXPENSES, new Map(events.map((ev) => [ev.id, ev.expenses]))),
    ])
  }

  async function readMeta(): Promise<Row | null> {
    const keys = Object.keys(META)
    const [rest, lists] = await Promise.all([readSettings('meta_pull.'), Promise.all(keys.map((k) => readTable(META[k])))])
    if (!Object.keys(rest).length && lists.every((l) => !l.length)) return null
    const out: Row = { ...rest, ...Object.fromEntries(keys.map((k, i) => [k, lists[i]])) }
    out.social = out.social.map(({ key: _k, ...s }: Row) => s)
    return out
  }
  /**
   * The cron saves a pull every 10 minutes. Each part's hash (in settings 'meta.sums') says whether it changed,
   * so an unchanged part is neither read back nor written, and an unchanged pull bumps no version: Supabase
   * egress. Insights (spend, clicks: campaigns, adsets, ads, daily) change on nearly every pull while ads run,
   * and each save sends every open tab a fresh copy, so they alone are saved at most every INSIGHTS_MS.
   * New leads, DMs and forms save at once, and carry any newer insights with them.
   */
  const INSIGHTS_MS = 3600e3
  const LIVE = new Set(['leads', 'social', 'forms'])
  async function writeMeta(m: Row) {
    const { socialSince, ...pull } = m
    const rest = Object.fromEntries(Object.entries(pull).filter(([k]) => !META[k]))
    const parts: [string, unknown, () => Promise<void>][] = [
      ['rest', rest, () => writeSettings('meta_pull.', rest)],
      ...Object.entries(META).map(([k, s]): [string, unknown, () => Promise<void>] => {
        const rows = k === 'social' ? arr(m.social).map((x) => ({ ...x, key: `${x.source}|${x.id}` })) : arr(m[k])
        // Only the chats that changed (server/meta.ts fetchMeta): added or updated, none removed, nothing read back.
        if (k === 'social' && socialSince) return [k, rows, () => db.upsert(s.table, rows.map((r, i) => toDb(s, r, i)), col(s, s.key))]
        return [k, rows, () => writeTable(s, rows)]
      }),
    ]
    const was: Row = (await db.select('settings', `&key=eq.meta.sums`))[0]?.value ?? {}
    const sums: Row = Object.fromEntries(await Promise.all(parts.map(async ([k, v]) => [k, await sha(stable(v))])))
    const changed = parts.filter(([k]) => sums[k] !== was[k])
    if (!changed.length || (!changed.some(([k]) => LIVE.has(k)) && Date.now() - (was.at ?? 0) < INSIGHTS_MS)) return
    await Promise.all(changed.map(([, , save]) => save()))
    await db.upsert('settings', [{ key: 'meta.sums', value: { ...sums, at: Date.now() } }], 'key')
  }

  const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('')
  const sha = async (s: string) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))
  const expires = (ttl?: number) => new Date(Date.now() + (ttl ?? 0) * 1000).toISOString()
  const live = (r?: Row) => (r && Date.parse(r.expires_at) > Date.now() ? r : null)
  const eq = (v: string) => `eq.${encodeURIComponent(v)}`

  /**
   * Keys whose save changes what someone sees: a save that wrote anything bumps that kind's version
   * (settings 'rev.<kind>'), so open tabs fetch again only the answers built from it (server/api.ts).
   */
  const DATA: Record<string, string> = { users: 'users', crm: 'crm', lead_numbers: 'crm', meta: 'meta', scores: 'scores' }

  async function write(key: string, value: string, opts?: { expirationTtl?: number }) {
    const v = JSON.parse(value)
    if (key === 'users') return writeTable(STAFF, arr(v))
    if (key === 'crm') return writeDoc(v)
    if (key === 'meta') return writeMeta(v)
    // Lead ids, oldest first: each one not numbered yet gets the next number from Postgres.
    if (key === 'lead_numbers') return db.upsert('lead_numbers', arr(v.map((lead_id: string) => ({ lead_id }))), 'lead_id', 'ignore-duplicates')
    if (key === 'scores') return writeTable(SCORES, Object.entries(v ?? {}).map(([leadId, s]) => ({ ...(s as Row), leadId })))
    if (key.startsWith('session:'))
      return db.upsert('sessions', [{ token_hash: await sha(key.slice(8)), user_id: v.uid, ver: v.ver, expires_at: expires(opts?.expirationTtl) }], 'token_hash')
    if (key.startsWith('fail:'))
      return db.upsert('login_failures', [{ email: key.slice(5), count: Number(v), expires_at: expires(opts?.expirationTtl) }], 'email')
    await db.upsert('settings', [{ key, value: v }], 'key')
  }

  return {
    async get(key) {
      if (key === 'users') return readTable(STAFF)
      if (key === 'crm') return readDoc()
      if (key === 'meta') return readMeta()
      // Lead id -> its number (lead_numbers in supabase/schema.sql).
      if (key === 'lead_numbers') return Object.fromEntries((await db.select('lead_numbers', '&order=no.asc')).map((r) => [r.lead_id, Number(r.no)]))
      if (key === 'scores') return Object.fromEntries((await readTable(SCORES)).map(({ leadId, ...s }) => [leadId, s]))
      if (key.startsWith('session:')) {
        const r = live((await db.select('sessions', `&token_hash=${eq(await sha(key.slice(8)))}`))[0])
        return r && { uid: r.user_id, ver: r.ver }
      }
      if (key.startsWith('fail:')) return live((await db.select('login_failures', `&email=${eq(key.slice(5))}`))[0])?.count ?? null
      // Every kind's data version in one small read: { crm, users, meta, scores }.
      if (key === 'rev') return Object.fromEntries((await db.select('settings', `&key=like.rev.*`)).map((r) => [r.key.slice(4), r.value]))
      return (await db.select('settings', `&key=${eq(key)}`))[0]?.value ?? null
    },
    async put(key, value, opts) {
      const before = db.writes()
      await write(key, value, opts)
      // A new data version, so open tabs know to fetch again (etagOf, server/api.ts).
      if (DATA[key] && db.writes() !== before) await db.upsert('settings', [{ key: 'rev.' + DATA[key], value: crypto.randomUUID() }], 'key')
    },
    async delete(key) {
      if (key.startsWith('session:')) await db.remove('sessions', `token_hash=${eq(await sha(key.slice(8)))}`)
      else if (key.startsWith('fail:')) await db.remove('login_failures', `email=${eq(key.slice(5))}`)
      else await db.remove('settings', `key=${eq(key)}`)
    },
  }
}
