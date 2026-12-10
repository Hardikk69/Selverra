// Run: node --experimental-strip-types server/crm.check.ts
import assert from 'node:assert/strict'
import type { MetaData } from './meta.ts'
import { AUTO_RULES, applyOps, autoAssign, reachedOf, can, fillDoc, freshDoc as blankDoc, fromLeadSource, leadNo, maskPhone, nightlySheet, numberLeads, scopeCrm, scopeFor, sheetTabs, viewDoc } from './crm.ts'

// Automatic rules start off; the checks below run with every rule switched on.
const freshDoc = (now?: Date) => {
  const doc = blankDoc(now)
  doc.settings.auto = Object.fromEntries(AUTO_RULES.flatMap((g) => g.rules).map((r) => [r.id, true]))
  return doc
}

const owner = { name: 'Rushabh', role: 'owner' }
const mira = { name: 'Mira', role: 'manager' }
const priya = { name: 'Priya', role: 'sales' }
const amit = { name: 'Amit', role: 'sales' }
// 11:00 IST, so the off-hours hold does not apply.
const now = new Date('2026-12-05T05:30:00Z')

{
  const plain = blankDoc()
  applyOps(plain, [{ t: 'call', id: 'X', outcome: 'Messaged' }], owner, now)
  assert.equal(plain.tasks.length, 0, 'rules are off until switched on')
  // A stored 'No reply' stage reads as Call 4.
  assert.equal(fillDoc({ leads: { a: { stage: 'No reply' } } }).leads.a.stage, 'Call 4')
  // Busy times: the owner and managers set them and see each other's; salespeople do neither.
  assert.equal(applyOps(plain, [{ t: 'slot', slot: { id: 's1', date: '2026-12-09', from: '15:00', to: '17:00' } }], priya, now), 'Only the owner and managers can block time.')
  assert.equal(applyOps(plain, [{ t: 'slot', slot: { id: 's1', date: '2026-12-09', from: '17:00', to: '15:00' } }], owner, now), 'Pick a start time before the end time.')
  assert.equal(applyOps(plain, [{ t: 'slot', slot: { id: 's1', date: '2026-12-09', from: '15:00', to: '17:00' } }], owner, now), null)
  assert.equal(applyOps(plain, [{ t: 'slot', slot: { id: 's2', date: '2026-12-10', endDate: '2026-12-09', from: '09:00', to: '18:00' } }], owner, now), 'Pick an end date on or after the start date.')
  assert.equal(applyOps(plain, [{ t: 'slot', slot: { id: 's2', date: '2026-12-10', endDate: '2026-12-12', from: '18:00', to: '09:00' } }], owner, now), null)
  assert.equal(plain.slots.find((x) => x.id === 's2')?.endDate, '2026-12-12')
  assert.equal(plain.slots.find((x) => x.id === 's2')?.by, owner.name)
  assert.equal(applyOps(plain, [{ t: 'unslot', id: 's2' }], owner, now), null)
  assert.equal(applyOps(plain, [{ t: 'slot', slot: { id: 'm1', date: '2026-12-09', from: '10:00', to: '11:00' } }], mira, now), null)
  assert.equal(applyOps(plain, [{ t: 'slot', slot: { id: 's1', date: '2026-12-09', from: '15:00', to: '16:00' } }], mira, now), 'You can only change your own busy time.')
  assert.equal(applyOps(plain, [{ t: 'unslot', id: 's1' }], mira, now), 'You can only free your own busy time.')
  assert.equal(viewDoc(plain, mira).slots.length, 2)
  assert.equal(viewDoc(plain, priya).slots.length, 0)
}

// Stage moves make the follow-up tasks; a visit asks for its time and adds a confirm call 2 hours before.
const d = freshDoc(new Date('2026-12-01T00:00:00Z'))
// The owner and managers assign.
assert.equal(applyOps(freshDoc(new Date('2026-12-01T00:00:00Z')), [{ t: 'lead', id: 'L1', name: 'Neha', patch: { rep: 'Priya' } }], owner, now), null)
assert.equal(applyOps(d, [{ t: 'lead', id: 'L1', name: 'Neha', patch: { rep: 'Priya' } }], mira, now), null)
// A manager with a team assigns only within it.
assert.equal(applyOps(freshDoc(), [{ t: 'lead', id: 'L1', patch: { rep: 'Amit' } }], { ...mira, team: ['Priya'] }, now), 'You can assign leads only to your own salespeople.')
assert.equal(applyOps(freshDoc(), [{ t: 'lead', id: 'L1', patch: { rep: 'Priya' } }], { ...mira, team: ['Priya'] }, now), null)
assert.equal(applyOps(d, [{ t: 'lead', id: 'L1', patch: { stage: 'Visit scheduled' } }], priya, now), 'Pick the visit date and time.')
assert.equal(applyOps(d, [{ t: 'lead', id: 'L1', name: 'Neha', patch: { stage: 'Visit scheduled', visitAt: '2026-12-06T16:00' } }], priya, now), null)
assert.deepEqual(d.tasks.map((t) => [t.type, t.date, t.at, t.rep]), [
  ['Studio visit', '2026-12-06', '16:00', 'Priya'],
  ['Call', '2026-12-06', '14:00', 'Priya'],
])

// A salesperson cannot touch someone else's lead, assign, or buy without a bill.
assert.match(applyOps(d, [{ t: 'note', id: 'L1', text: 'hi' }], amit, now)!, /own leads/)
assert.match(applyOps(d, [{ t: 'lead', id: 'L1', patch: { rep: 'Amit' } }], priya, now)!, /assign/)
assert.match(applyOps(d, [{ t: 'lead', id: 'L1', patch: { stage: 'Purchased' } }], priya, now)!, /bought/)
assert.equal(
  applyOps(d, [{ t: 'lead', id: 'L1', name: 'Neha', patch: { stage: 'Purchased', purchase: { items: 'Choker', weight: '24g', amount: 185000, bill: 'B-12' } } }], priya, now),
  null,
)
assert.equal(d.leads.L1.purchase!.amount, 185000)
assert.ok(d.tasks.filter((t) => t.type !== 'Call' || !/Thank/.test(t.title)).every((t) => t.done), 'a sale closes the open tasks')
assert.ok(d.tasks.some((t) => /Thank-you/.test(t.title) && t.date === '2026-12-08'))

// No answer walks Call 1 → 2 → 3, then the fourth miss stays on Call 4 (No reply is not a stage), with a call task each time.
const c = freshDoc()
for (let i = 0; i < 4; i++) assert.equal(applyOps(c, [{ t: 'call', id: 'L2', name: 'Om', outcome: 'No answer' }], owner, now), null)
assert.equal(c.leads.L2.stage, 'Call 4')
assert.equal(c.tasks.filter((t) => t.auto === 'noAnswer').length, 3)
assert.ok(c.tasks.every((t) => t.done))
assert.ok(c.leads.L2.contactedAt)

// Switching a rule off stops its task.
const off = freshDoc()
off.settings.auto.messaged = false
applyOps(off, [{ t: 'call', id: 'L3', outcome: 'Messaged' }], owner, now)
assert.deepEqual([off.leads.L3.stage, off.tasks.length], ['Messaged', 0])

// A failing op leaves the caller to discard the copy; tasks only for yourself without assign rights.
const t = freshDoc()
assert.match(applyOps(t, [{ t: 'task', task: { id: 'x', title: 'Call', rep: 'Amit' } }], priya, now)!, /others/)
assert.equal(applyOps(t, [{ t: 'task', task: { id: 'x', title: 'Call', rep: 'Priya' } }], priya, now), null)
assert.match(applyOps(t, [{ t: 'untask', id: 'x' }], priya, now)!, /delete/)
// Editing a task is for the owner and managers; a salesperson may only tick theirs off.
assert.match(applyOps(t, [{ t: 'task', task: { id: 'x', title: 'Call later', rep: 'Priya' } }], priya, now)!, /edit/)
assert.equal(applyOps(t, [{ t: 'task', task: { id: 'x', title: 'Call', rep: 'Priya', done: true } }], priya, now), null)
assert.equal(applyOps(t, [{ t: 'task', task: { id: 'x', title: 'Call later', rep: 'Priya' } }], mira, now), null)
// The owner can take edit and delete away from managers.
t.settings.access.managers = { 'tasks.edit': false, 'tasks.delete': false }
assert.match(applyOps(t, [{ t: 'task', task: { id: 'x', title: 'Call soon', rep: 'Priya' } }], mira, now)!, /edit/)
assert.match(applyOps(t, [{ t: 'untask', id: 'x' }], mira, now)!, /delete/)
assert.equal(applyOps(t, [{ t: 'untask', id: 'x' }], owner, now), null)

const m = {
  leads: [
    { id: 'old', created_time: '2026-11-01T00:00:00Z', field_data: [] },
    { id: 'a', created_time: '2026-12-05T05:00:00Z', field_data: [{ name: 'full_name', values: ['A'] }] },
    { id: 'b', created_time: '2026-12-05T05:01:00Z', field_data: [] },
    { id: 'c', created_time: '2026-12-05T05:02:00Z', field_data: [] },
    { id: 'e', created_time: '2026-12-05T05:03:00Z', field_data: [] },
  ],
  social: [], ads: [], adsets: [], campaigns: [],
} as unknown as MetaData
// Auto-assign is off: managers hand out every lead, whatever the saved method.
const r = fillDoc({ settings: { ...freshDoc().settings, assign: { ...freshDoc().settings.assign, method: 'turns', since: '2026-12-01T00:00:00Z' } } })
assert.equal(autoAssign(r, m, [{ name: 'Priya', role: 'sales', active: true, campaigns: [] }], now), false)
assert.equal(r.leads.a?.rep, undefined)
// Old per-lead assignment tasks are dropped when the doc loads.
assert.equal(fillDoc({ tasks: [{ id: 'unassigned-a', auto: 'unassigned' }, { id: 'k', type: 'Site visit' }] }).tasks.map((x) => x.type).join(), 'Studio visit')

// A salesperson on "Only their own" sees only their leads and tasks; phones masked when switched off.
const v = freshDoc()
applyOps(v, [{ t: 'lead', id: 'a', patch: { rep: 'Priya' } }, { t: 'lead', id: 'b', patch: { rep: 'Amit' } }], mira, now)
v.added.push({ id: 'h1', name: 'Walk', rep: 'Priya', phone: '+91 98250 12345' })
v.settings.access = { sales: { 'leads.phone': false } }
const seen = viewDoc(v, priya)
assert.deepEqual(Object.keys(seen.leads), ['a'])
assert.equal(seen.added[0].phone, '+91 98••• •••45')
const pull = { ...m, leads: [{ id: 'a', field_data: [{ name: 'phone_number', values: ['+919825012345'] }] }, { id: 'b', field_data: [] }] } as unknown as MetaData
const scoped = scopeCrm(pull, priya, v)
assert.deepEqual(scoped.leads.map((l) => l.id), ['a'])
assert.equal(scoped.leads[0].field_data[0].values[0], '+91982•••••45')
assert.equal(maskPhone('No phone'), 'No phone')

// A lead assigned to someone reaches them even from a campaign they were not given.
{
  const far = { ...m, campaigns: [], adsets: [], ads: [], social: [], forms: [], leads: [{ id: 'a', adset_id: 'x', field_data: [] }, { id: 'b', adset_id: 'x', field_data: [] }, { id: 'u', adset_id: 'x', field_data: [] }] } as unknown as MetaData
  assert.deepEqual(scopeFor(far, { ...priya, campaigns: [] }, v).leads.map((l) => l.id), ['a'])
  // Every manager sees every lead, their team's or not.
  assert.deepEqual(scopeFor(far, { ...mira, campaigns: [], team: ['Priya'] }, v).leads.map((l) => l.id), ['a', 'b', 'u'])
}
// Shared module settings reach a salesperson; per-lead records only for their own leads, and their save keeps others'.
v.modules = { rates: { '22K Yellow Gold': 7800 }, services: [{ leadId: 'a', id: 's1' }, { leadId: 'b', id: 's2' }] }
assert.deepEqual(viewDoc(v, priya).modules, { rates: { '22K Yellow Gold': 7800 }, services: [{ leadId: 'a', id: 's1' }], catalogue: undefined, estimates: [], orders: [], activity: [], profiles: {} })
applyOps(v, [{ t: 'modules', v: { rates: { '22K Yellow Gold': 1 }, services: [] } }], priya, now)
assert.deepEqual([v.modules.rates, v.modules.services], [{ '22K Yellow Gold': 7800 }, [{ leadId: 'b', id: 's2' }]])

// Contact details typed by hand: saved, cleared when empty, masked phones refused, hidden from no-phone teams.
const k = freshDoc()
assert.equal(applyOps(k, [{ t: 'lead', id: 'a', patch: { rep: 'Priya', contact: { city: 'Surat', alt: '+91 98250 11111' } } }], mira, now), null)
assert.equal(applyOps(k, [{ t: 'lead', id: 'a', patch: { contact: { city: ' ' } } }], owner, now), null)
assert.deepEqual(k.leads.a.contact, { alt: '+91 98250 11111' })
assert.match(applyOps(k, [{ t: 'lead', id: 'a', patch: { contact: { phone: '+91 98••• •••11' } } }], owner, now)!, /hidden/)
k.settings.access = { sales: { 'leads.phone': false } }
assert.equal(viewDoc(k, priya).leads.a.contact!.alt, '+91 98••• •••11')

// A move to a call or message stage can carry what happened; it lands in the lead's history.
const o = freshDoc()
assert.equal(applyOps(o, [{ t: 'lead', id: 'L3', name: 'Ria', patch: { stage: 'Call 1', outcome: 'Wants rose gold' } }], owner, now), null)
assert.deepEqual(o.leads.L3.log!.map((x) => [x.kind, x.text]).at(-1), ['call', 'Call 1: Wants rose gold'])
assert.ok(o.leads.L3.contactedAt)

// BDM: own leads plus every HNI / Ultra HNI lead; events visible to owner and BDM, to a manager only when shared.
const bdm = { name: 'Kiran', role: 'bdm' }
const mona = { name: 'Mona', role: 'manager' }
const h = freshDoc()
applyOps(h, [
  { t: 'lead', id: 'a', patch: { rep: 'Priya', category: 'HNI' } },
  { t: 'lead', id: 'b', patch: { rep: 'Amit' } },
  { t: 'lead', id: 'c', patch: { rep: 'Kiran' } },
], mira, now)
assert.deepEqual(Object.keys(viewDoc(h, bdm).leads).sort(), ['a', 'c'])
assert.deepEqual(scopeCrm({ ...m, leads: ['a', 'b', 'c'].map((id) => ({ id, field_data: [] })) } as unknown as MetaData, bdm, h).leads.map((l) => l.id), ['a', 'c'])
assert.equal(applyOps(h, [{ t: 'note', id: 'a', text: 'Called' }], bdm, now), null, 'a BDM works HNI leads')
assert.match(applyOps(h, [{ t: 'note', id: 'b', text: 'x' }], bdm, now)!, /own leads/)
assert.match(applyOps(h, [{ t: 'lead', id: 'c', patch: { category: 'VIP' } }], bdm, now)!, /Ultra HNI/)
assert.match(applyOps(h, [{ t: 'event', event: { id: 'e1', name: 'Diwali preview', date: '2026-12-20' } }], priya, now)!, /events/)
assert.equal(applyOps(h, [{ t: 'event', event: { id: 'e1', name: 'Diwali preview', date: '2026-12-20', sharedWith: ['Mona'], expenses: [{ label: 'Food', on: true, amount: '25000' }] } }], bdm, now), null)
assert.equal(h.events[0].expenses[0].amount, 25000)
assert.equal(applyOps(h, [{ t: 'lead', id: 'b', patch: { event: 'e1' } }], bdm, now), null, 'tagging a guest needs events rights, not the lead')
assert.match(applyOps(h, [{ t: 'event', event: { id: 'e1', name: 'X', date: '2026-12-20' } }], mona, now)!, /events/)
assert.equal(viewDoc(h, mona).events.length, 1)
assert.equal(viewDoc(h, { name: 'Raj', role: 'manager' }).events.length, 0)
assert.equal(viewDoc(h, priya).events.length, 0)
applyOps(h, [{ t: 'unevent', id: 'e1' }], bdm, now)
assert.equal(h.leads.b.event, undefined)

// A salesperson marking an HNI puts a review task on the BDM desk; the salesperson's own follow-ups stay theirs.
const q = freshDoc()
applyOps(q, [{ t: 'lead', id: 'a', patch: { rep: 'Priya' } }], mira, now)
assert.equal(applyOps(q, [{ t: 'lead', id: 'a', name: 'Neha', patch: { category: 'Ultra HNI' } }], priya, now), null)
assert.deepEqual(q.tasks.map((x) => [x.rep, x.title]), [['BDM', 'Review Ultra HNI lead: Neha']])
applyOps(q, [{ t: 'lead', id: 'a', patch: { category: 'HNI' } }], priya, now)
assert.equal(q.tasks.length, 1, 'HNI to HNI is no new escalation')
applyOps(q, [{ t: 'call', id: 'a', name: 'Neha', outcome: 'No answer' }], bdm, now)
const follow = q.tasks.find((x) => x.auto === 'noAnswer')!
assert.equal(follow.rep, 'Priya', 'the follow-up stays with the lead owner')
assert.deepEqual(viewDoc(q, bdm).tasks.map((x) => x.auto), ['hni'], "a BDM does not get the salesperson's tasks")
assert.deepEqual(viewDoc(q, priya).tasks.map((x) => x.auto), ['noAnswer'])
assert.match(applyOps(q, [{ t: 'task', task: { ...follow, done: true } }], bdm, now)!, /own tasks/)
assert.equal(applyOps(q, [{ t: 'task', task: { ...follow, done: true } }], priya, now), null)
assert.match(applyOps(q, [{ t: 'task', task: { ...follow, rep: 'Amit' } }], priya, now)!, /others/)
applyOps(q, [{ t: 'lead', id: 'a', patch: { rep: 'Amit' } }], bdm, now)
assert.equal(q.tasks.find((x) => x.auto === 'hni')!.rep, 'BDM', 'reassigning the lead leaves the BDM desk task')

// Repeat purchases preserve earlier purchases and keep per-purchase source/event attribution.
assert.equal(applyOps(h, [{ t: 'event', event: { id: 'e2', name: 'Bridal Preview', date: '2026-12-22' } }], bdm, now), null)
assert.equal(applyOps(h, [{ t: 'lead', id: 'a', patch: { stage: 'Purchased', event: 'e2', purchase: { items: 'Choker', weight: '40g', amount: 200000, bill: 'B1', source: 'Event', eventId: 'e2' } } }], bdm, now), null)
assert.equal(applyOps(h, [{ t: 'lead', id: 'a', patch: { stage: 'Purchased', purchase: { items: 'Ring', weight: '6g', amount: 150000, bill: 'B2', source: 'Walk-in' } } }], bdm, now), null)
assert.equal(h.leads.a.purchases!.length, 2)
assert.equal(h.leads.a.purchases![0].eventId, 'e2')
assert.equal(h.leads.a.purchases![1].source, 'Walk-in')
assert.equal(h.leads.a.purchases![1].eventId, undefined)


// What each purchase earned for: the ad that brought the lead, or the event / walk-in / repeat visit it was put down to.
assert.equal(fromLeadSource({ items: 'x', weight: '', amount: 1, bill: '' }, 'Instagram DM'), true, 'old purchases count for the lead source')
assert.equal(fromLeadSource({ items: 'x', weight: '', amount: 1, bill: '', source: 'Instagram DM' }, 'Instagram DM'), true)
assert.equal(fromLeadSource(h.leads.a.purchases![0], 'Instagram DM'), false, "an event sale is not the ad's")
assert.equal(fromLeadSource(h.leads.a.purchases![1], 'Instagram DM'), false, "a later walk-in is not the ad's")

// A salesperson sees no events, yet can record a sale on a lead tagged to one: their copy of the doc has no events list.
const g = freshDoc()
applyOps(g, [{ t: 'event', event: { id: 'e3', name: 'Haldi preview', date: '2026-12-01' } }], owner, now)
applyOps(g, [{ t: 'lead', id: 'p1', patch: { rep: 'Priya', event: 'e3' } }], mira, now)
const mineView = viewDoc(g, priya)
assert.equal(mineView.events.length, 0)
const sale = { items: 'Bangles', weight: '20g', amount: 90000, bill: 'B9', source: 'Event', eventId: 'e3' }
assert.equal(applyOps(mineView, [{ t: 'lead', id: 'p1', patch: { stage: 'Purchased', purchase: sale } }], priya, now), null)
assert.equal(applyOps(g, [{ t: 'lead', id: 'p1', patch: { stage: 'Purchased', purchase: sale } }], priya, now), null)
assert.match(applyOps(g, [{ t: 'lead', id: 'p1', patch: { purchase: { ...sale, eventId: 'gone' } } }], priya, now)!, /no longer exists/)

// Nightly Sheet backup: built on the server, sent once a night from 10 pm, logged in the history.
const n = freshDoc()
n.settings.sheet = { ...n.settings.sheet, auto: true, url: 'https://script.google.com/macros/s/abc/exec', last: '' }
applyOps(n, [{ t: 'add', lead: { id: 'w1', name: 'Kavya', phone: '9876543210', campaign: 'Walk-in', source: 'Walk-in', created: '2026-12-05T06:00:00Z' } }], owner, now)
applyOps(n, [{ t: 'lead', id: 'w1', patch: { stage: 'Purchased', purchase: { items: 'Ring', weight: '4g', amount: 30000, bill: 'B1' } } }], owner, now)
const nt = sheetTabs({ ...n, numbers: { w1: 5 } })
assert.deepEqual(nt.Leads[1].slice(0, 3), ['SLN-0005', 'Kavya', '9876543210'])
assert.deepEqual(nt.Purchases[1].slice(0, 1).concat(nt.Purchases[1][6]), ['Kavya', 30000])
const kv = new Map<string, string>([['crm', JSON.stringify(n)]])
const store = { get: async (k: string) => (kv.has(k) ? JSON.parse(kv.get(k)!) : null), put: async (k: string, v: string) => void kv.set(k, v) }
let sent = 0
globalThis.fetch = (async () => (sent++, new Response('{"ok":true}'))) as typeof fetch
await nightlySheet(store, async () => null, new Date('2026-12-05T15:00:00Z')) // 20:30 IST: too early
assert.equal(sent, 0)
await nightlySheet(store, async () => null, new Date('2026-12-05T16:40:00Z')) // 22:10 IST
await nightlySheet(store, async () => null, new Date('2026-12-05T16:50:00Z')) // same night: once only
assert.equal(sent, 1)
assert.equal(JSON.parse(kv.get('crm')!).history[0].by, 'Nightly backup')

console.log('crm.check: ok')

// A manager with a team ('Their team', the default) sees their salespeople's, their own and unassigned leads and tasks only;
// saving modules keeps the entries of leads they cannot see.
{
  const t = freshDoc(now)
  t.leads = { A: { rep: 'Priya' }, B: { rep: 'Amit' }, C: {} }
  t.tasks = [
    { id: 't1', rep: 'Priya', title: 'Call', done: false },
    { id: 't2', rep: 'Amit', title: 'Call', done: false },
  ]
  t.modules = { orders: [{ id: 'o1', leadId: 'B' }] }
  const mgr = { name: 'Kiran', role: 'manager', team: ['Priya'] }
  const seen = viewDoc(t, mgr)
  assert.deepEqual(Object.keys(seen.leads).sort(), ['A', 'C'])
  assert.deepEqual(seen.tasks.map((x: { id: string }) => x.id), ['t1'])
  assert.equal(applyOps(t, [{ t: 'modules', v: { orders: [{ id: 'o2', leadId: 'A' }] } }], mgr, now), null)
  assert.deepEqual(t.modules.orders.map((x: { id: string }) => x.id).sort(), ['o1', 'o2'])
  // Without a team list (old session) a manager still sees everyone.
  assert.equal(Object.keys(viewDoc(t, { name: 'Kiran', role: 'manager' }).leads).length, 3)
}
console.log('manager team scope ok')

// Call results: No reply and Others keep the stage; Others needs a note.
const cr = freshDoc(new Date('2026-12-01T00:00:00Z'))
applyOps(cr, [{ t: 'lead', id: 'R1', name: 'Kiran', patch: { rep: 'Priya', stage: 'Call 2' } }], mira, now)
assert.equal(applyOps(cr, [{ t: 'call', id: 'R1', name: 'Kiran', outcome: 'Other' }], priya, now), 'Write what happened on the call.')
assert.equal(applyOps(cr, [{ t: 'call', id: 'R1', name: 'Kiran', outcome: 'Other', note: 'Wrong number' }], priya, now), null)
assert.equal(cr.leads.R1.stage, 'Call 2')
assert.equal(applyOps(cr, [{ t: 'call', id: 'R1', name: 'Kiran', outcome: 'No reply' }], priya, now), null)
assert.equal(cr.leads.R1.stage, 'Call 2')
console.log('call results ok')

// Picking Call 2 on the stage bar logs that call: No answer stays on Call 2 with a task for Call 3.
const pk = freshDoc(new Date('2026-12-01T00:00:00Z'))
applyOps(pk, [{ t: 'lead', id: 'P1', name: 'Asha', patch: { rep: 'Priya' } }], mira, now)
assert.equal(applyOps(pk, [{ t: 'call', id: 'P1', name: 'Asha', outcome: 'No answer', call: 2 }], priya, now), null)
assert.equal(pk.leads.P1.stage, 'Call 2')
assert.equal(applyOps(pk, [{ t: 'call', id: 'P1', name: 'Asha', outcome: 'Other', note: 'Busy', call: 3 }], priya, now), null)
assert.equal(pk.leads.P1.stage, 'Call 3')
assert.equal(applyOps(pk, [{ t: 'call', id: 'P1', name: 'Asha', outcome: 'No answer', call: 4 }], priya, now), null)
assert.equal(pk.leads.P1.stage, 'Call 4')
console.log('stage bar call ok')

// Managers never open Campaigns, even if an old saved setting says they may.
{
  const s = freshDoc(new Date('2026-12-01T00:00:00Z')).settings
  s.access.managers = { ...s.access.managers, 'campaigns.open': true }
  assert.equal(can({ name: 'Mo', role: 'manager' }, 'campaigns.open', s), false)
  assert.equal(can({ name: 'Ag', role: 'agency' }, 'campaigns.open', s), true)
  console.log('manager campaigns blocked ok')
}

// A salesperson logs only what was bought; a manager adds the price afterwards.
{
  const pd = freshDoc(new Date('2026-12-01T00:00:00Z'))
  applyOps(pd, [{ t: 'lead', id: 'B1', name: 'Ravi', patch: { rep: 'Priya' } }], mira, now)
  assert.equal(applyOps(pd, [{ t: 'lead', id: 'B1', patch: { stage: 'Purchased', purchase: { items: 'Ring', weight: '', amount: 0, bill: '' } } }], priya, now), null)
  assert.equal(pd.leads.B1.purchases![0].amount, 0)
  assert.equal(applyOps(pd, [{ t: 'price', id: 'B1', n: 0, amount: 50000 }], priya, now), 'Only the owner or a manager can price a sale.')
  assert.equal(applyOps(pd, [{ t: 'price', id: 'B1', n: 0, amount: 50000, bill: 'SV-1' }], { name: 'Mo', role: 'manager' }, now), null)
  assert.equal(pd.leads.B1.purchase!.amount, 50000)
  assert.equal(applyOps(pd, [{ t: 'lead', id: 'B1', patch: { purchase: { items: 'Chain', weight: '', amount: 0, bill: '' } } }], owner, now), 'Enter what they bought and the amount.')
  console.log('sale price ok')
}

// Lead numbers: oldest first, Meta and manual leads share one sequence, a number never changes or repeats.
{
  const rows = new Map<string, number>()
  let next = 1
  // Stand-in for the lead_numbers table: identity column, insert ignores ids already numbered.
  const store = {
    get: async () => Object.fromEntries(rows),
    put: async (_k: string, v: string) => void (JSON.parse(v) as string[]).forEach((id) => rows.has(id) || rows.set(id, next++)),
  }
  const nd = blankDoc(new Date('2026-12-01T00:00:00Z'))
  nd.added = [{ id: 'crm-b', name: 'Hand', created: '2026-12-02T10:00:00Z' }]
  const m = { leads: [{ id: 'fb-a', created_time: '2026-12-01T09:00:00Z', field_data: [] }], ads: [], adsets: [], campaigns: [], social: [] } as unknown as MetaData
  const first = await numberLeads(store, nd, m)
  assert.deepEqual(first, { 'fb-a': 1, 'crm-b': 2 })
  nd.added.push({ id: 'crm-c', name: 'Later', created: '2026-12-03T10:00:00Z' })
  // Two requests at once: both see crm-c missing, it still gets one number.
  const [x, y] = await Promise.all([numberLeads(store, nd, m), numberLeads(store, nd, m)])
  assert.equal(x['crm-c'], 3)
  assert.equal(y['crm-c'], 3)
  assert.equal(new Set(rows.values()).size, rows.size)
  assert.equal(leadNo(7), 'SLN-0007')
  assert.equal(leadNo(12345), 'SLN-12345')
  assert.equal(leadNo(undefined), '')
  console.log('lead numbers ok')
}

// Tasks carry who gave them and when; only a new task or a change of person restamps it.
{
  const td = blankDoc(new Date('2026-12-01T00:00:00Z'))
  const t = { id: 'T1', type: 'Call', title: 'Call Asha', rep: 'Priya', done: false, date: '2026-12-05', at: '10:00' }
  assert.equal(applyOps(td, [{ t: 'task', task: { ...t, by: 'Faker', givenAt: '2020-01-01T00:00:00.000Z' } }], owner, now), null)
  assert.equal(td.tasks[0].by, owner.name)
  assert.equal(td.tasks[0].givenAt, now.toISOString())
  const later = new Date(now.getTime() + 60e3)
  assert.equal(applyOps(td, [{ t: 'task', task: { ...td.tasks[0], done: true } }], priya, later), null)
  assert.equal(td.tasks[0].by, owner.name)
  assert.equal(td.tasks[0].givenAt, now.toISOString())
  assert.equal(applyOps(td, [{ t: 'task', task: { ...td.tasks[0], rep: 'Ravi' } }], owner, later), null)
  assert.equal(td.tasks[0].givenAt, later.toISOString())
  console.log('task given-by ok')
}

// Decisions are flags: the stage and its progress stay. Skipped stages are not reached. Soft delete. Extra collections.
{
  const d = blankDoc()
  d.added.push({ id: 'k', name: 'Kavya', rep: 'Priya', stage: 'New lead', collection: 'Bridal' })
  assert.equal(applyOps(d, [{ t: 'lead', id: 'k', patch: { stage: 'Messaged' } }], priya, now), null)
  assert.equal(applyOps(d, [{ t: 'lead', id: 'k', patch: { stage: 'Visit scheduled', visitAt: '2026-12-09T15:00' } }], priya, now), null)
  assert.deepEqual(d.leads.k.reached, ['New lead', 'Messaged', 'Visit scheduled'])
  // Older leads count every stage up to theirs.
  assert.deepEqual(reachedOf({}, 'Call 2'), ['New lead', 'Messaged', 'Call 1', 'Call 2'])
  assert.equal(applyOps(d, [{ t: 'lead', id: 'k', patch: { flag: 'Future contact' } }], priya, now), 'Pick the date to contact them again.')
  assert.equal(applyOps(d, [{ t: 'lead', id: 'k', patch: { flag: 'Future contact', followDate: '2027-01-05' } }], priya, now), null)
  assert.equal(d.leads.k.stage, 'Visit scheduled')
  assert.equal(d.tasks.filter((t) => t.type === 'Future contact' && t.date === '2027-01-05').length, 1, 'future task made even with the rule off')
  assert.equal(applyOps(d, [{ t: 'call', id: 'k', outcome: 'Not interested' }], priya, now), null)
  assert.equal(d.leads.k.flag, 'Not interested')
  assert.equal(applyOps(d, [{ t: 'lead', id: 'k', patch: { flag: '' } }], priya, now), null)
  assert.equal(d.leads.k.flag, undefined)
  assert.equal(applyOps(d, [{ t: 'lead', id: 'k', patch: { stage: 'Not interested' } }], priya, now), 'That stage does not exist.')
  // A stored decision stage turns into a flag on the stage it came from.
  const old = fillDoc({ leads: { z: { stage: 'Not interested', log: [{ at: '', who: '', kind: 'stage', text: 'Stage: Call 2 → Not interested' }] } } })
  assert.deepEqual([old.leads.z.stage, old.leads.z.flag], ['Call 2', 'Not interested'])
  // Collections: the original is the owner's; others add.
  assert.equal(applyOps(d, [{ t: 'lead', id: 'k', patch: { collection: 'Polki' } }], mira, now), 'Only the owner can change the original collection. Add another one instead.')
  assert.equal(applyOps(d, [{ t: 'lead', id: 'k', patch: { collections: ['Polki'] } }], mira, now), null)
  assert.equal(applyOps(d, [{ t: 'lead', id: 'k', patch: { collections: [] } }], mira, now), 'Only the owner can remove a collection.')
  assert.equal(applyOps(d, [{ t: 'lead', id: 'k', patch: { collection: 'Polki' } }], owner, now), null)
  // Delete: owner or manager; restore: owner.
  assert.equal(applyOps(d, [{ t: 'del', id: 'k' }], priya, now), 'Only the owner or a manager can delete a lead.')
  assert.equal(applyOps(d, [{ t: 'del', id: 'k' }], mira, now), null)
  assert.equal(d.leads.k.deleted?.by, 'Mira')
  assert.equal(applyOps(d, [{ t: 'del', id: 'k', restore: true }], mira, now), 'Only the owner can restore a lead.')
  assert.equal(applyOps(d, [{ t: 'del', id: 'k', restore: true }], owner, now), null)
  assert.equal(d.leads.k.deleted, undefined)
  console.log('flags, reached, delete, collections ok')
}

// Phone, email and date checks on contact edits and added leads.
{
  const d = blankDoc()
  d.added.push({ id: 'p', name: 'Pooja', rep: 'Priya', stage: 'New lead', phone: 'No phone' })
  const c = (contact: Record<string, string>) => applyOps(d, [{ t: 'lead', id: 'p', patch: { contact } }], owner, now)
  for (const ok of ['9825012345', '+91 98250 12345', '09825012345', '91-98250-12345', '']) assert.equal(c({ phone: ok }), null, ok)
  for (const bad of ['12345', '5825012345', '+1 9825012345', '98250123456']) assert.match(String(c({ phone: bad })), /10-digit/, bad)
  assert.match(String(c({ email: 'nope@x' })), /valid email/)
  assert.equal(c({ email: 'a@b.co' }), null)
  assert.match(String(c({ birthday: '2026-02-30' })), /valid date/)
  assert.equal(c({ birthday: '1990-02-28' }), null)
  assert.match(String(applyOps(d, [{ t: 'add', lead: { id: 'q', name: 'Q', phone: '123' } }], owner, now)), /10-digit/)
  console.log('validation ok')
}
