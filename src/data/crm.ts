// Client-side CRM persistence for modules beyond Meta sync:
// product wishlist, occasions & LTV, price estimates, custom orders,
// re-engagement batches, and the activity/audit log.
import { useSyncExternalStore } from 'react'
import { COLLECTIONS, STAGES, STAGE_COLOR, type Lead, type Stage } from './types'
import { DOC, onDoc, save } from './db'
import { LEADS, MEMBERS, TASKS, dayIso, saveTasks, taskWhen } from './store'

export type CatalogueItem = {
  id: string
  sku: string
  name: string
  collection: string
  category: 'Necklace' | 'Bangles' | 'Earrings' | 'Ring' | 'Bridal Set' | 'Pendant'
  metal: '22K Yellow Gold' | '18K Rose Gold' | '18K White Gold' | 'Platinum'
  weight: string
  approxPrice: number
  tagline: string
  accent: string
}

export type LeadProfile = {
  birthday?: string
  anniversary?: string
  weddingDate?: string
  occasion?: string
  budget?: string
  metal?: string
  wishlist: string[]
  totalSpend: number
  referrals: number
}

export type Estimate = {
  id: string
  leadId: string
  item: string
  metal: string
  weightGrams: number
  ratePerGram: number
  makingCharges: number
  gstPct: number
  total: number
  createdAt: string
}

export const ORDER_STAGES = [
  'Advance Paid',
  'In Workshop',
  'QC / Hallmarking',
  'Ready for Pickup',
  'Delivered',
] as const
export type OrderStage = (typeof ORDER_STAGES)[number]

export type CustomOrder = {
  id: string
  leadId: string
  title: string
  stage: OrderStage
  dueDate: string
  advance: number
  total: number
  notes: string
  createdAt: string
}

export type ActivityType =
  | 'stage'
  | 'assign'
  | 'note'
  | 'estimate'
  | 'order'
  | 'wishlist'
  | 'occasion'
  | 'reengage'
  | 'copilot'
  | 'call'
  | 'visit'
  | 'purchase'
  | 'edit'

export type ActivityEntry = {
  id: string
  leadId: string
  leadName: string
  at: string
  actor: string
  type: ActivityType
  summary: string
  detail?: string
}

export type ReengageBatch = {
  id: string
  name: string
  occasion: string
  count: number
  createdAt: string
  template: string
}

const DEFAULT_CATALOGUE: CatalogueItem[] = [
  {
    id: 'cat-1',
    sku: 'SLV-BRD-101',
    name: 'Maharani Jadau Bridal Choker',
    collection: COLLECTIONS[0] ?? 'Bridal',
    category: 'Bridal Set',
    metal: '22K Yellow Gold',
    weight: '84.5 g',
    approxPrice: 745000,
    tagline: 'Handcrafted uncut polki with South Sea pearl drops',
    accent: '#5A2A35',
  },
  {
    id: 'cat-2',
    sku: 'SLV-RNG-204',
    name: 'Aurelia Solitaire Halo Ring',
    collection: COLLECTIONS[1] ?? 'Solitaire',
    category: 'Ring',
    metal: '18K Rose Gold',
    weight: '4.8 g',
    approxPrice: 185000,
    tagline: '1.10 ct VVS-EF center diamond with pavé band',
    accent: '#355E7A',
  },
  {
    id: 'cat-3',
    sku: 'SLV-BNG-312',
    name: 'Noor Polki Kada Pair',
    collection: COLLECTIONS[2] ?? 'Polki',
    category: 'Bangles',
    metal: '22K Yellow Gold',
    weight: '42.0 g',
    approxPrice: 365000,
    tagline: 'Meenakari reverse work with flat-cut polki',
    accent: '#7A5A1F',
  },
  {
    id: 'cat-4',
    sku: 'SLV-EAR-408',
    name: 'Zoya Chandbali Drops',
    collection: COLLECTIONS[0] ?? 'Bridal',
    category: 'Earrings',
    metal: '22K Yellow Gold',
    weight: '22.4 g',
    approxPrice: 198000,
    tagline: 'Heritage crescent silhouette with ruby cabochons',
    accent: '#7A3B4A',
  },
  {
    id: 'cat-5',
    sku: 'SLV-NCK-515',
    name: 'Ivory Atelier Tennis Necklace',
    collection: COLLECTIONS[3] ?? 'Diamond',
    category: 'Necklace',
    metal: '18K White Gold',
    weight: '19.2 g',
    approxPrice: 490000,
    tagline: 'Graduated round brilliants in four-prong setting',
    accent: '#0F5F58',
  },
  {
    id: 'cat-6',
    sku: 'SLV-PND-602',
    name: 'Tara Everyday Diamond Pendant',
    collection: COLLECTIONS[4] ?? 'Everyday',
    category: 'Pendant',
    metal: '18K Rose Gold',
    weight: '3.6 g',
    approxPrice: 68000,
    tagline: 'Minimalist floating solitaire on an adjustable chain',
    accent: '#5B6B2E',
  },
]


export type TeamRole = {
  id: string
  name: string
  blurb: string
  baseRole: 'owner' | 'manager' | 'sales' | 'bdm'
  reportsTo: string
  members: string[]
  builtIn?: boolean
}

const DEFAULT_TEAMS: TeamRole[] = [
  { id: 'owners', name: 'Owners', blurb: 'Full access to everything', baseRole: 'owner', reportsTo: 'Nobody', members: [], builtIn: true },
  { id: 'managers', name: 'Managers', blurb: 'Run the sales team, assign leads and tasks', baseRole: 'manager', reportsTo: 'Owners', members: [], builtIn: true },
  { id: 'sales', name: 'Sales team', blurb: 'Work their own leads, calls and visits', baseRole: 'sales', reportsTo: 'Managers', members: [], builtIn: true },
  { id: 'bdm', name: 'BDM', blurb: 'HNI and Ultra HNI leads, plus events', baseRole: 'bdm', reportsTo: 'Owners', members: [], builtIn: true },
  { id: 'agency', name: 'Marketing agency', blurb: 'Sees campaign results only, no customer data', baseRole: 'sales', reportsTo: 'Owners', members: [], builtIn: true },
]

type StoreState = {
  profiles: Record<string, LeadProfile>
  estimates: Estimate[]
  orders: CustomOrder[]
  activity: ActivityEntry[]
  catalogue: CatalogueItem[]
  batches: ReengageBatch[]
  teams?: TeamRole[]
  /** Settings → Pipeline stages: board order and colours. Names are fixed: the automatic tasks key on them. */
  pipeline?: { order: string[]; colors: Record<string, string> }
  /** Settings → Collections. Hidden ones leave filters and forms; their leads keep them. */
  collections?: CollectionSetting[]
  /** Today's gold rate per gram, by metal, set by an owner or manager; the estimate builder starts from it. */
  rates?: { day: string; by: string; perGram: Record<string, number> }
  /** Repairs, old-gold exchanges and savings-scheme memberships, per lead. */
  services?: Service[]
}
export const SERVICE_KINDS = ['Repair / resizing', 'Old gold exchange', 'Savings scheme'] as const
export type Service = {
  id: string
  leadId: string
  kind: (typeof SERVICE_KINDS)[number]
  title: string
  /** Repair charge, exchange credit, or monthly instalment (₹). */
  amount: number
  /** Repair or exchange: Open / Done. Scheme: instalments paid so far. */
  status: string
  /** Repair ready date, or scheme maturity date. */
  due: string
  createdAt: string
}
export type CollectionSetting = { name: string; team: string; words: string; on: boolean }

// Kept in the CRM doc (data/db.ts), so every device sees the same.
function loadState(): StoreState {
  const parsed = (DOC.modules ?? {}) as Partial<StoreState>
  return {
    profiles: parsed.profiles ?? {},
    estimates: parsed.estimates ?? [],
    orders: parsed.orders ?? [],
    activity: parsed.activity ?? [],
    catalogue: parsed.catalogue?.length ? parsed.catalogue : DEFAULT_CATALOGUE,
    batches: parsed.batches ?? [],
    teams: parsed.teams?.length ? parsed.teams : undefined,
    pipeline: parsed.pipeline,
    collections: parsed.collections?.length ? parsed.collections : undefined,
    rates: parsed.rates,
    services: parsed.services ?? [],
  }
}

const DEFAULT_ORDER = [...STAGES]
const DEFAULT_COLORS = { ...STAGE_COLOR }
const ALL_COLLECTIONS = [...COLLECTIONS]
/** Lay the saved pipeline and collection settings over STAGES, STAGE_COLOR and COLLECTIONS, which every page reads. */
function applySettings() {
  const p = state.pipeline
  const order = [...(p?.order ?? []).filter((x) => DEFAULT_ORDER.includes(x as Stage)), ...DEFAULT_ORDER.filter((x) => !p?.order?.includes(x))]
  ;(STAGES as unknown as string[]).splice(0, STAGES.length, ...order)
  Object.assign(STAGE_COLOR, DEFAULT_COLORS, p?.colors)
  const cs = state.collections
  COLLECTIONS.splice(0, COLLECTIONS.length, ...(cs ? cs.filter((c) => c.on).map((c) => c.name) : ALL_COLLECTIONS))
  // Match words: a Meta lead with no collection takes the first whose word is in its campaign, ad set or answers.
  const ws = (cs ?? ALL_COLLECTIONS.map((name) => ({ name, team: '', words: name.toLowerCase(), on: true }))).filter((c) => c.on).map((c) => ({ name: c.name, words: c.words.split(',').map((w) => w.trim().toLowerCase()).filter(Boolean) }))
  if (ws.length)
    for (const l of LEADS) {
      if (l.collection !== '—') continue
      const text = [l.campaign, l.adset, ...l.answers.map(([, a]) => a)].join(' ').toLowerCase()
      l.collection = ws.find((c) => c.words.some((w) => text.includes(w)))?.name ?? '—'
    }
}
export const getCollectionSettings = () => state.collections
export const getAllCollections = () => ALL_COLLECTIONS

let state: StoreState = loadState()
applySettings()
let version = 0
const listeners = new Set<() => void>()

function emit() {
  version++
  const err = save([{ t: 'modules', v: state }])
  listeners.forEach((f) => f())
  return err
}
onDoc.add(() => {
  state = loadState()
  applySettings()
  version++
  listeners.forEach((f) => f())
})

export function useCrmStore() {
  return useSyncExternalStore(
    (f) => {
      listeners.add(f)
      return () => void listeners.delete(f)
    },
    () => version,
  )
}

export function savePipeline(order: string[], colors: Record<string, string>) {
  state = { ...state, pipeline: { order, colors } }
  applySettings()
  return emit()
}
export function saveCollections(list: CollectionSetting[]) {
  state = { ...state, collections: list }
  applySettings()
  return emit()
}

export const getRates = () => state.rates
export function saveRates(perGram: Record<string, number>, by: string) {
  state = { ...state, rates: { day: new Date().toLocaleDateString('en-CA'), by, perGram: { ...state.rates?.perGram, ...perGram } } }
  return emit()
}

export const getServices = (leadId: string) => (state.services ?? []).filter((x) => x.leadId === leadId)
export function saveService(x: Omit<Service, 'id' | 'createdAt'> & { id?: string }, leadName: string, actor: string) {
  const all = state.services ?? []
  const was = x.id ? all.find((y) => y.id === x.id) : undefined
  const next: Service = { ...x, id: was?.id ?? `svc-${Date.now()}`, createdAt: was?.createdAt ?? new Date().toISOString() }
  state = {
    ...state,
    services: was ? all.map((y) => (y.id === next.id ? next : y)) : [next, ...all],
    activity: [
      makeActivity({ leadId: x.leadId, leadName, actor, type: 'order', summary: `${was ? 'Updated' : 'Added'} ${x.kind.toLowerCase()}: ${x.title} (${x.status})` }),
      ...state.activity,
    ].slice(0, 1000),
  }
  return emit()
}

const EMPTY_PROFILE: LeadProfile = { wishlist: [], totalSpend: 0, referrals: 0 }

export const getProfile = (leadId: string): LeadProfile => state.profiles[leadId] ?? EMPTY_PROFILE
export const getCatalogue = (): CatalogueItem[] => state.catalogue
export const getEstimates = (leadId?: string): Estimate[] =>
  leadId ? state.estimates.filter((e) => e.leadId === leadId) : state.estimates
export const getOrders = (leadId?: string): CustomOrder[] =>
  leadId ? state.orders.filter((o) => o.leadId === leadId) : state.orders
export const getActivity = (leadId?: string): ActivityEntry[] =>
  leadId ? state.activity.filter((a) => a.leadId === leadId) : state.activity
export const getBatches = (): ReengageBatch[] => state.batches

/**
 * The access groups, with members from People: a person's role there is the only thing that puts them in a team,
 * so the two screens cannot disagree. Custom teams saved by older versions are left out: sign-in has no way to give
 * anyone their access.
 */
export function getTeams(): TeamRole[] {
  const ROLE = { owners: 'Owner', managers: 'Manager', sales: 'Salesperson', bdm: 'BDM' } as Record<string, string>
  return DEFAULT_TEAMS.map((t) => (ROLE[t.id] ? { ...t, members: MEMBERS.filter((m) => m.role === ROLE[t.id]).map((m) => m.name) } : t))
}

const makeActivity = (entry: Omit<ActivityEntry, 'id' | 'at'>): ActivityEntry => ({
  ...entry,
  id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
  at: new Date().toISOString(),
})

export function logActivity(entry: Omit<ActivityEntry, 'id' | 'at'>) {
  state = {
    ...state,
    activity: [makeActivity(entry), ...state.activity].slice(0, 1000),
  }
  emit()
}

export function updateProfile(leadId: string, leadName: string, patch: Partial<LeadProfile>, actor = 'Salesperson') {
  const prev = getProfile(leadId)
  const next = { ...prev, ...patch }
  state = { ...state, profiles: { ...state.profiles, [leadId]: next } }
  if (patch.birthday || patch.anniversary || patch.weddingDate) {
    const label = patch.birthday
      ? `Birthday (${patch.birthday})`
      : patch.anniversary
        ? `Anniversary (${patch.anniversary})`
        : `Wedding (${patch.weddingDate})`
    state = {
      ...state,
      activity: [
        makeActivity({ leadId, leadName, actor, type: 'occasion', summary: `Saved occasion: ${label}` }),
        ...state.activity,
      ].slice(0, 1000),
    }
  }
  emit()
}

export function toggleWishlistItem(leadId: string, leadName: string, itemId: string, actor = 'Salesperson') {
  const prev = getProfile(leadId)
  const has = prev.wishlist.includes(itemId)
  const wishlist = has ? prev.wishlist.filter((x) => x !== itemId) : [...prev.wishlist, itemId]
  const item = state.catalogue.find((c) => c.id === itemId)
  state = {
    ...state,
    profiles: { ...state.profiles, [leadId]: { ...prev, wishlist } },
    activity: [
      makeActivity({
        leadId,
        leadName,
        actor,
        type: 'wishlist',
        summary: `${has ? 'Removed from' : 'Added to'} wishlist: ${item?.name ?? itemId}`,
      }),
      ...state.activity,
    ].slice(0, 1000),
  }
  emit()
}

export function addEstimate(
  est: Omit<Estimate, 'id' | 'total' | 'createdAt'>,
  leadName: string,
  actor = 'Salesperson',
) {
  const subtotal = est.weightGrams * est.ratePerGram + est.makingCharges
  const total = Math.round(subtotal * (1 + est.gstPct / 100))
  const created: Estimate = {
    ...est,
    id: `est-${Date.now()}`,
    total,
    createdAt: new Date().toISOString(),
  }
  state = {
    ...state,
    estimates: [created, ...state.estimates],
    activity: [
      makeActivity({
        leadId: est.leadId,
        leadName,
        actor,
        type: 'estimate',
        summary: `Created estimate for ${est.item} (₹${total.toLocaleString('en-IN')})`,
        detail: `${est.weightGrams}g ${est.metal} · +${est.gstPct}% GST`,
      }),
      ...state.activity,
    ].slice(0, 1000),
  }
  emit()
  return created
}

export function addCustomOrder(
  order: Omit<CustomOrder, 'id' | 'createdAt'>,
  leadName: string,
  actor = 'Salesperson',
) {
  const created: CustomOrder = {
    ...order,
    id: `ord-${Date.now()}`,
    createdAt: new Date().toISOString(),
  }
  state = {
    ...state,
    orders: [created, ...state.orders],
    activity: [
      makeActivity({
        leadId: order.leadId,
        leadName,
        actor,
        type: 'order',
        summary: `Created custom order: ${order.title}`,
        detail: `Stage: ${order.stage} · Due ${order.dueDate || 'TBD'}`,
      }),
      ...state.activity,
    ].slice(0, 1000),
  }
  emit()
  return created
}

export function updateOrderStage(orderId: string, stage: OrderStage, leadName: string, actor = 'Salesperson') {
  const target = state.orders.find((o) => o.id === orderId)
  if (!target) return
  state = {
    ...state,
    orders: state.orders.map((o) => (o.id === orderId ? { ...o, stage } : o)),
    activity: [
      makeActivity({
        leadId: target.leadId,
        leadName,
        actor,
        type: 'order',
        summary: `Custom order "${target.title}" moved to ${stage}`,
      }),
      ...state.activity,
    ].slice(0, 1000),
  }
  emit()
}

/** Schedule an occasion reminder task 14 days before the next occurrence of a YYYY-MM-DD date. */
export function scheduleOccasionTask(leadName: string, occasionLabel: string, dateStr: string, rep: string) {
  const [, m, d] = dateStr.split('-').map(Number)
  if (!m || !d) return null
  const now = new Date()
  let target = new Date(now.getFullYear(), m - 1, d)
  if (target.getTime() < now.getTime()) target = new Date(now.getFullYear() + 1, m - 1, d)
  target.setDate(target.getDate() - 14)
  const reminderIso = target.toLocaleDateString('en-CA')
  const finalDate = reminderIso < dayIso() ? dayIso(1) : reminderIso
  const at = '10:30'
  const task = {
    id: `occ-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    type: 'Future contact' as const,
    title: `${occasionLabel} outreach for ${leadName}`,
    lead: leadName,
    context: `${occasionLabel} on ${dateStr}`,
    rep: rep || 'Unassigned',
    done: false,
    date: finalDate,
    at,
    ...taskWhen(finalDate, at),
  }
  saveTasks([...TASKS, task])
  return finalDate
}

/** A re-engagement message for one lead: {name} is their first name, {collection} what they looked at, {rep} their salesperson. */
export const fillTemplate = (text: string, l: Pick<Lead, 'name' | 'collection' | 'rep'>) =>
  text
    .replaceAll('{name}', l.name.trim().split(/\s+/)[0] || 'there')
    .replaceAll('{collection}', !l.collection || l.collection === '—' ? 'signature' : l.collection)
    .replaceAll('{rep}', l.rep && l.rep !== 'Unassigned' ? l.rep.split(/\s+/)[0] : 'the Selverra team')

export function scheduleReengageBatch(
  name: string,
  occasion: string,
  template: string,
  leadIds: string[],
  date: string,
  /** Spread the tasks evenly over this many days from date, so reps are not flooded on one day. */
  spreadDays = 1,
) {
  const byId = new Map(LEADS.map((l) => [l.id, l]))
  const days = Math.max(1, Math.floor(spreadDays))
  const [y, m, d] = date.split('-').map(Number)
  const dayOf = (i: number) => new Date(y, m - 1, d + (i % days)).toLocaleDateString('en-CA')
  const newTasks = []
  const newActs: ActivityEntry[] = []
  for (const id of leadIds) {
    const l = byId.get(id)
    if (!l) continue
    const when = dayOf(newTasks.length)
    newTasks.push({
      id: `re-${Date.now()}-${id.slice(-4)}-${Math.random().toString(36).slice(2, 5)}`,
      type: 'Message' as const,
      title: `${occasion}: message ${l.name}`,
      lead: l.name,
      leadId: l.id,
      context: fillTemplate(template, l),
      rep: l.rep || 'Unassigned',
      done: false,
      date: when,
      at: '11:00',
      ...taskWhen(when, '11:00'),
    })
    newActs.push({
      id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      leadId: l.id,
      leadName: l.name,
      at: new Date().toISOString(),
      actor: 'Manager',
      type: 'reengage',
      summary: `Added to "${name}" (${occasion})`,
    })
  }
  // The server takes at most 500 edits a save, so big segments go in chunks.
  for (let i = 0; i < newTasks.length; i += 400) saveTasks([...TASKS, ...newTasks.slice(i, i + 400)])
  const batch: ReengageBatch = {
    id: `bat-${Date.now()}`,
    name,
    occasion,
    count: newTasks.length,
    createdAt: new Date().toISOString(),
    template,
  }
  state = {
    ...state,
    batches: [batch, ...state.batches],
    activity: [...newActs, ...state.activity].slice(0, 1000),
  }
  emit()
  return batch
}
