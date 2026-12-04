// Run: node --experimental-strip-types server/score.check.ts
// With OPENAI_API_KEY set (and optionally OPENAI_MODEL) it also sends four made-up leads to the model.
import assert from 'node:assert/strict'
import { labelFor, scoreLeads, total, type ScoreInput } from './score.ts'

assert.equal(labelFor(100), 'Genuine')
assert.equal(labelFor(70), 'Genuine')
assert.equal(labelFor(69), 'Doubtful')
assert.equal(labelFor(40), 'Doubtful')
assert.equal(labelFor(39), 'Not genuine')
assert.equal(labelFor(0), 'Not genuine')
// Parts are clamped to their maximums; a red flag caps the total at 15.
assert.equal(total({ intent: 99, contact: 25, identity: 20, clarity: 20 }, false), 100)
assert.equal(total({ intent: 30, contact: 22, identity: 18, clarity: 17 }, true), 15)
assert.equal(total({ intent: -5, contact: 5, identity: 12, clarity: 8 }, false), 25)

const key = process.env.OPENAI_API_KEY
if (key) {
  const base = { metaName: '', email: '', campaign: 'Diwali', collection: 'Regalia', created: '2026-12-01T10:00:00Z', samePhone: 0 }
  const leads: ScoreInput[] = [
    { ...base, id: 'real', name: 'Priya Shah', phone: '+91 98250 12345', source: 'Instagram DM', answers: [],
      thread: [{ me: false, text: 'Hi, is the Regalia necklace available in rose gold? What is the price?', at: '' }] },
    { ...base, id: 'junk', name: 'asdf', phone: '1234567890', source: 'Instant Form · Facebook', thread: [],
      answers: [['When do you plan to buy?', 'xyz'], ['City', 'aaaa']] },
    { ...base, id: 'vendor', name: 'Growth Digital', phone: '', source: 'Facebook Messenger', answers: [],
      thread: [{ me: false, text: 'We help brands get 10x sales with ads. Book a free call: bit.ly/xx', at: '' }] },
    { ...base, id: 'reaction', name: 'riya.k', phone: 'No phone', source: 'Instagram comment', answers: [],
      thread: [{ me: false, text: 'Wo', at: '' }] },
  ]
  const { scores, errors } = await scoreLeads(key, process.env.OPENAI_MODEL || 'gpt-5-mini', leads)
  console.log(JSON.stringify(scores, null, 2), errors)
  assert.deepEqual(errors, [])
  assert.equal(scores.real?.label, 'Genuine')
  assert.notEqual(scores.junk?.label, 'Genuine')
  assert.notEqual(scores.vendor?.label, 'Genuine')
  assert.equal(scores.reaction?.label, 'Not genuine')
}
console.log(key ? 'score checks passed (with model)' : 'score checks passed (offline; set OPENAI_API_KEY to test the model)')
