// Run: node --experimental-strip-types server/crm.check.ts
import assert from 'node:assert/strict'
import type { MetaData } from './meta.ts'
import { applyOps, autoAssign, fillDoc, freshDoc, maskPhone, scopeCrm, viewDoc } from './crm.ts'

const owner = { name: 'Rushabh', role: 'owner' }
const priya = { name: 'Priya', role: 'sales' }
const amit = { name: 'Amit', role: 'sales' }
// 11:00 IST, so the off-hours hold does not apply.
const now = new Date('2026-12-05T05:30:00Z')

// Stage moves make the follow-up tasks; a visit asks for its time and adds a confirm call 2 hours before.
const d = freshDoc(new Date('2026-12-01T00:00:00Z'))
assert.equal(applyOps(d, [{ t: 'lead', id: 'L1', name: 'Neha', patch: { rep: 'Priya' } }], owner, now), null)
assert.equal(applyOps(d, [{ t: 'lead', id: 'L1', patch: { stage: 'Visit scheduled' } }], priya, now), 'Pick the visit date and time.')
assert.equal(applyOps(d, [{ t: 'lead', id: 'L1', name: 'Neha', patch: { stage: 'Visit scheduled', visitAt: '2026-12-06T16:00' } }], priya, now), null)
assert.deepEqual(d.tasks.map((t) => [t.type, t.date, t.at, t.rep]), [
  ['Site visit', '2026-12-06', '16:00', 'Priya'],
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

// No answer walks Call 1 → 2 → 3, then the fourth miss is No reply, with a call task each time.
const c = freshDoc()
for (let i = 0; i < 4; i++) assert.equal(applyOps(c, [{ t: 'call', id: 'L2', name: 'Om', outcome: 'No answer' }], owner, now), null)
assert.equal(c.leads.L2.stage, 'No reply')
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

// Rotation: turns across salespeople, skipping a paused one and anyone at their cap; the backlog stays put.
const m = {
  leads: [
    { id: 'old', created_time: '2026-11-01T00:00:00Z', field_data: [] },
    { id: 'a', created_time: '2026-12-05T05:00:00Z', field_data: [{ name: 'full_name', values: ['A'] }] },
    { id: 'b', created_time: '2026-12-05T05:01:00Z', field_data: [] },
    { id: 'c', created_time: '2026-12-05T05:02:00Z', field_data: [] },
    { id: 'e', created_time: '2026-12-05T05:03:00Z', field_data: [] },
  ],
  social: [],
} as unknown as MetaData
const staff = [
  { name: 'Priya', role: 'sales', active: true },
  { name: 'Amit', role: 'sales', active: true },
  { name: 'Zara', role: 'sales', active: true },
  { name: 'Mona', role: 'manager', active: true },
]
const r = fillDoc({ settings: { ...freshDoc().settings, assign: { ...freshDoc().settings.assign, method: 'turns', since: '2026-12-01T00:00:00Z', pool: { Zara: { on: false, cap: 0 }, Amit: { on: true, cap: 1 } } } } })
assert.equal(autoAssign(r, m, staff, now), true)
assert.deepEqual(['old', 'a', 'b', 'c', 'e'].map((id) => r.leads[id]?.rep), [undefined, 'Priya', 'Amit', 'Priya', 'Priya'])
assert.ok(r.tasks.some((x) => x.id === 'assigned-a' && x.title === 'First message to A' && x.at === '11:15'))

// Not contacted within the reassign time: goes to the next person.
const later = new Date(now.getTime() + 61 * 60e3)
autoAssign(r, m, staff, later)
assert.equal(r.leads.a.rep, 'Priya', 'Amit is at his cap and Zara is paused, so nobody else can take it')
r.settings.assign.pool.Amit.cap = 10
autoAssign(r, m, staff, later)
assert.equal(r.leads.a.rep, 'Amit')
assert.match(r.leads.a.log!.at(-1)!.text, /Reassigned from Priya to Amit/)

// Manual mode: a lead waiting past the alert time gets a task for the manager, once.
const s = freshDoc(new Date('2026-12-01T00:00:00Z'))
autoAssign(s, m, staff, new Date(now.getTime() + 2.5 * 60e3))
autoAssign(s, m, staff, new Date(now.getTime() + 2.5 * 60e3))
assert.deepEqual(s.tasks.map((x) => [x.id, x.rep]), [['unassigned-a', 'Mona'], ['unassigned-b', 'Mona'], ['unassigned-c', 'Mona']])

// A salesperson on "Only their own" sees only their leads and tasks; phones masked when switched off.
const v = freshDoc()
applyOps(v, [{ t: 'lead', id: 'a', patch: { rep: 'Priya' } }, { t: 'lead', id: 'b', patch: { rep: 'Amit' } }], owner, now)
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

// Contact details typed by hand: saved, cleared when empty, masked phones refused, hidden from no-phone teams.
const k = freshDoc()
assert.equal(applyOps(k, [{ t: 'lead', id: 'a', patch: { rep: 'Priya', contact: { city: 'Surat', alt: '+91 98250 11111' } } }], owner, now), null)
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

console.log('crm.check: ok')
