// Run: node --experimental-strip-types server/db.check.ts
// server/db.ts against an in-memory stand-in for Supabase's REST API: every key round-trips through
// its tables, and a save writes only the rows that changed.
import assert from 'node:assert/strict'
import { supabaseStore } from './db.ts'
import { freshDoc, type Doc } from './crm.ts'

type Row = Record<string, any>
const tables: Record<string, Row[]> = {}
const writes: string[] = []

/** Just the PostgREST the store uses: eq / like / in / gte filters, order, limit, offset, upsert, delete. */
globalThis.fetch = (async (input: string, init: { method?: string; body?: string } = {}) => {
  const url = new URL(input)
  const table = url.pathname.split('/').pop()!
  const rows = (tables[table] ??= [])
  const method = init.method ?? 'GET'
  const filters = [...url.searchParams].filter(([k]) => !['select', 'order', 'limit', 'offset', 'on_conflict'].includes(k))
  const unq = (v: string) => v.replace(/^"|"$/g, '').replace(/\\(.)/g, '$1')
  const match = (r: Row) =>
    filters.every(([k, f]) => {
      const [op, ...rest] = f.split('.')
      const v = rest.join('.')
      if (op === 'eq') return String(r[k]) === v
      if (op === 'gte') return Number(r[k]) >= Number(v)
      if (op === 'like') return String(r[k]).startsWith(v.replace(/\*$/, ''))
      if (op === 'in') return v.slice(1, -1).split(/,(?=")/).map(unq).includes(String(r[k]))
      throw new Error('filter ' + f)
    })
  if (method === 'GET') {
    const order = (url.searchParams.get('order') ?? '').split(',').filter(Boolean).map((o) => o.split('.'))
    const out = rows.filter(match).sort((a, b) => {
      for (const [c, dir] of order) {
        const d = String(a[c] ?? '').localeCompare(String(b[c] ?? ''), 'en', { numeric: true })
        if (d) return dir === 'desc' ? -d : d
      }
      return 0
    })
    const off = Number(url.searchParams.get('offset') ?? 0)
    return new Response(JSON.stringify(out.slice(off, off + Number(url.searchParams.get('limit') ?? 1e9))))
  }
  writes.push(`${method} ${table}`)
  if (method === 'POST') {
    const keys = url.searchParams.get('on_conflict')!.split(',')
    for (const r of JSON.parse(init.body!) as Row[]) {
      const i = rows.findIndex((x) => keys.every((k) => x[k] === r[k]))
      if (i >= 0) rows[i] = { ...rows[i], ...r }
      else rows.push(r)
    }
  }
  if (method === 'DELETE') tables[table] = rows.filter((r) => !match(r))
  return new Response(null, { status: 204 })
}) as typeof fetch

const store = () => supabaseStore('https://x.supabase.co', 'sb_secret_test')
const at = '2026-12-05T05:30:00.000Z'

// The CRM doc: every part lands in its table and comes back the same.
const doc: Doc = {
  ...freshDoc(new Date(at)),
  leads: {
    L1: {
      stage: 'Purchased', rep: 'Priya', category: 'HNI', event: 'E1', contactedAt: at, auto: true, visitAt: '2026-12-06T16:00',
      visit: { confirmed: true, consultant: 'Amit' }, contact: { name: 'Neha S', phone: '+91 98250 12345' },
      notes: [{ at, who: 'Priya', text: 'Likes polki' }, { at, who: 'Priya', text: 'Called' }],
      log: [{ at, who: 'Priya', kind: 'stage', text: 'Stage: New lead → Purchased' }],
      purchases: [{ items: 'Ring', weight: '4 g', amount: 85000, bill: 'B1', at, by: 'Priya', source: 'Event', eventId: 'E1' }],
      purchase: { items: 'Ring', weight: '4 g', amount: 85000, bill: 'B1', at, by: 'Priya', source: 'Event', eventId: 'E1' },
    },
    L2: { rep: 'Amit' },
  },
  added: [{ id: 'crm-1', name: 'Saanvi', phone: '+91 1', source: 'Walk-in', created: at, answers: [['Event', 'x']], thread: [], when: 'today' }],
  tasks: [
    { id: 'T1', type: 'Call', title: 'Call Neha', lead: 'Neha', leadId: 'L1', context: '', rep: 'Priya', done: false, date: '2026-12-06', at: '11:00', auto: 'messaged' },
    { id: 'T2', type: 'Other', title: 'Review', lead: 'Neha', leadId: 'L1', context: '', rep: 'BDM', done: false, date: '2026-12-07', at: '12:00', urgent: true },
  ],
  events: [{ id: 'E1', name: 'Diwali preview', date: '2026-12-09', host: 'Rushabh', venue: '', notes: '', sharedWith: ['Mira'], came: ['L1'], walkIns: 3,
    expenses: [{ label: 'Venue', on: true, amount: 20000, note: '' }, { label: 'Food', on: false, amount: 0, note: '' }], by: 'Rushabh', at }],
  history: [{ what: 'Google Sheet backup', detail: '9 rows copied', ok: true, at, by: 'Rushabh' }],
  modules: {
    profiles: { L1: { wishlist: ['cat-1'], totalSpend: 85000, referrals: 1, birthday: '1990-03-12' } },
    catalogue: [{ id: 'c2', sku: 'B', name: 'Kada', approxPrice: 365000 }, { id: 'c1', sku: 'A', name: 'Choker', approxPrice: 745000 }],
    estimates: [], orders: [], services: [], batches: [],
    activity: [{ id: 'A1', leadId: 'L1', leadName: 'Neha', at, actor: 'Priya', type: 'note', summary: 'Note' }],
    teams: [{ id: 'sales', name: 'Sales team', members: ['Priya'], builtIn: true }],
    collections: [{ name: 'Bridal', team: 'Sales team', words: 'bridal, wedding', on: true }],
    pipeline: { order: ['New lead'], colors: { 'New lead': '#000' } },
  },
}
const s1 = store()
await s1.put('crm', JSON.stringify(doc))
assert.deepEqual(await store().get('crm', 'json'), JSON.parse(JSON.stringify(doc)))
assert.equal(tables.lead_notes.length, 2)
assert.deepEqual(tables.crm_leads.find((r) => r.id === 'L1')!.contact_phone, '+91 98250 12345')
assert.deepEqual(tables.collections[0].is_on, true)

// A save after a read writes only what changed: one task ticked off, one note added.
const s2 = store()
const d2: Doc = (await s2.get('crm', 'json')) as Doc
d2.tasks[0].done = true
d2.leads.L1.notes = [{ at, who: 'Amit', text: 'New note' }, ...d2.leads.L1.notes!]
d2.events[0].expenses = d2.events[0].expenses.slice(0, 1)
writes.length = 0
await s2.put('crm', JSON.stringify(d2))
// ...then bumps the data version (POST settings), so open tabs fetch again.
assert.deepEqual(writes.sort(), ['DELETE event_expenses', 'DELETE lead_notes', 'POST event_expenses', 'POST lead_notes', 'POST settings', 'POST tasks'])
assert.deepEqual(await store().get('crm', 'json'), JSON.parse(JSON.stringify(d2)))

// A save that changes nothing writes nothing: the version stays, so open tabs keep getting 304.
const rev = await store().get('rev', 'json')
assert.ok(rev.crm)
const s3 = store()
const d3 = await s3.get('crm', 'json')
writes.length = 0
await s3.put('crm', JSON.stringify(d3))
assert.deepEqual(writes, [])
assert.deepEqual(await store().get('rev', 'json'), rev)
// Sessions are not data anyone sees: no new version.
await store().put('session:abc', JSON.stringify({ uid: 'u1', ver: 1 }), { expirationTtl: 60 })
assert.deepEqual(await store().get('rev', 'json'), rev)

// A deleted task and event go from their tables; the event's expenses with it.
d2.tasks = d2.tasks.filter((t) => t.id !== 'T2')
d2.events = []
await s2.put('crm', JSON.stringify(d2))
assert.deepEqual(tables.tasks.map((t) => t.id), ['T1'])
assert.equal(tables.event_expenses.length, 0)

// Staff accounts, scores, the Meta pull and plain settings.
const users = [{ id: 'u1', name: 'Priya', email: 'p@x.in', phone: '', role: 'sales', campaigns: ['1'], managerId: 'm1', active: true, mustChange: false, salt: 's', hash: 'h', ver: 2, createdAt: at, lastLogin: null }]
await s1.put('users', JSON.stringify(users))
assert.deepEqual(await store().get('users', 'json'), [{ ...users[0], lastLogin: undefined }].map((u) => JSON.parse(JSON.stringify(u))))
const scores = { L1: { score: 82, label: 'Genuine', parts: { intent: 30 }, redFlag: false, reasons: ['Real name'], hash: 'abc' } }
await s1.put('scores', JSON.stringify(scores))
assert.deepEqual(await store().get('scores', 'json'), scores)
const meta = {
  account: { id: 'act_1', currency: 'INR' }, pages: ['Selverra Studio'], warnings: [],
  campaigns: [{ id: 'C1', name: 'Q', start_time: '2026-12-02T15:00:00.000Z', insights: { data: [] } }], adsets: [], ads: [],
  forms: [{ id: 'F1', name: 'Form', leads_count: 3, page: 'Selverra Studio' }],
  leads: [{ id: 'M1', created_time: at, field_data: [{ name: 'full_name', values: ['Neha'] }], campaign_name: 'Q' }],
  social: [{ id: 't_1', name: 'Neha', source: 'Facebook Messenger', created_time: at, link: '', thread: [{ me: false, text: 'Hi', at }] }],
}
await s1.put('meta', JSON.stringify(meta))
assert.deepEqual(await store().get('meta', 'json'), meta)
assert.equal(tables.meta_conversations[0].key, 'Facebook Messenger|t_1')
// The same pull again reads no table back, writes nothing and keeps the version: open tabs get 304s.
const metaRev = (await store().get('rev', 'json')).meta
assert.ok(metaRev)
writes.length = 0
await store().put('meta', JSON.stringify(meta))
assert.deepEqual(writes, [])
// Only spend changed, inside the hour: not saved yet.
const spent = { ...meta, campaigns: [{ ...meta.campaigns[0], insights: { data: [{ spend: '10' }] } }] }
await store().put('meta', JSON.stringify(spent))
assert.deepEqual(writes, [])
// A new lead saves at once, with the newer spend; the version moves on.
const more = { ...spent, leads: [...meta.leads, { id: 'M2', created_time: at, field_data: [], campaign_name: 'Q' }] }
await store().put('meta', JSON.stringify(more))
assert.deepEqual(writes.sort(), ['POST meta_campaigns', 'POST meta_leads', 'POST settings', 'POST settings'])
assert.deepEqual(await store().get('meta', 'json'), more)
assert.notEqual((await store().get('rev', 'json')).meta, metaRev)
// A pull of only the chats that changed adds them and keeps the rest; socialSince is not saved.
const dm = { id: 't_2', name: 'Asha', source: 'Facebook Messenger', created_time: at, link: '', thread: [{ me: false, text: 'Price?', at }] }
writes.length = 0
await store().put('meta', JSON.stringify({ ...more, social: [dm], socialSince: at }))
assert.ok(!writes.includes('DELETE meta_conversations'))
assert.deepEqual((await store().get('meta', 'json')).social.map((s: { id: string }) => s.id).sort(), ['t_1', 't_2'])
assert.equal((await store().get('meta', 'json')).socialSince, undefined)
assert.equal(await store().get('meta.hook', 'json'), null)
await s1.put('meta.hook', '123')
assert.equal(await store().get('meta.hook', 'json'), 123)

// Sessions are stored under a hash of the cookie, never the cookie; they and wrong-password counts expire.
const token = 'a'.repeat(64)
await s1.put(`session:${token}`, JSON.stringify({ uid: 'u1', ver: 2 }), { expirationTtl: 60 })
assert.deepEqual(await store().get(`session:${token}`, 'json'), { uid: 'u1', ver: 2 })
assert.ok(!JSON.stringify(tables.sessions).includes(token))
await s1.delete(`session:${token}`)
assert.equal(await store().get(`session:${token}`, 'json'), null)
await s1.put('fail:p@x.in', '3', { expirationTtl: 900 })
assert.equal(await store().get('fail:p@x.in', 'json'), 3)
tables.login_failures[0].expires_at = '2020-01-01T00:00:00.000Z'
assert.equal(await store().get('fail:p@x.in', 'json'), null)

console.log('db.check: all passed')
