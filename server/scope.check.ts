// Run: node --experimental-strip-types server/scope.check.ts
import assert from 'node:assert/strict'
import type { MetaData } from './meta.ts'
import { scopeMeta, scopeScores } from './scope.ts'

const m = {
  account: {},
  pages: [],
  warnings: [],
  campaigns: [{ id: '1', name: 'Diwali' }, { id: '2', name: 'Bridal' }],
  adsets: [
    { id: '11', campaign_id: '1', name: 'Diwali DM', destination_type: 'MESSENGER', start_time: '2026-10-01' },
    { id: '22', campaign_id: '2', name: 'Bridal form', destination_type: 'ON_AD', start_time: '2026-09-01' },
  ],
  ads: [
    { id: 'a1', adset_id: '11', campaign_id: '1' },
    { id: 'a2', adset_id: '22', campaign_id: '2', creative: { effective_object_story_id: 'post2' } },
  ],
  forms: [{ name: 'Bridal form' }, { name: 'Other form' }],
  leads: [
    { id: 'L2', adset_id: '22', campaign_name: 'Bridal', form: 'Bridal form', field_data: [{ name: 'inbox_url', values: ['https://business.facebook.com/latest/999?x'] }] },
    { id: 'L9', adset_id: '77', campaign_name: 'Old', form: 'Other form' },
  ],
  social: [
    { id: 's1', source: 'Facebook Messenger', created_time: '2026-11-01', name: 'A', link: '', thread: [] },
    { id: 's2', source: 'Facebook comment', post: 'post2', created_time: '2026-11-01', name: 'B', link: '', thread: [] },
    { id: 's3', source: 'Instagram DM', psid: '999', created_time: '2026-11-01', name: 'C', link: '', thread: [] },
  ],
} as unknown as MetaData

assert.equal(scopeMeta(m, { role: 'owner' }), m)

const none = scopeMeta(m, { role: 'sales' })
assert.deepEqual([none.campaigns.length, none.leads.length, none.social.length, none.ads.length], [0, 0, 0, 0])

const diwali = scopeMeta(m, { role: 'manager', campaigns: ['1'] })
assert.deepEqual(diwali.campaigns.map((c) => c.id), ['1'])
assert.deepEqual(diwali.leads, [])
// The Messenger DM is guessed to the running Messenger ad set, which is Diwali's.
assert.deepEqual(diwali.social.map((s) => s.id), ['s1'])

const bridal = scopeMeta(m, { role: 'sales', campaigns: ['2'] })
assert.deepEqual(bridal.leads.map((l) => l.id), ['L2'])
// A comment on Bridal's ad post, and the chat folded into Bridal's form lead.
assert.deepEqual(bridal.social.map((s) => s.id), ['s2', 's3'])
assert.deepEqual(bridal.forms.map((f) => f.name), ['Bridal form'])

const saved = { L2: { hash: 'x' }, L9: { hash: 'y' }, 'Facebook Messenger|s1': { hash: 'z' } } as any
assert.deepEqual(Object.keys(scopeScores(saved, bridal)), ['L2'])
assert.deepEqual(Object.keys(scopeScores(saved, diwali)), ['Facebook Messenger|s1'])

console.log('scope.check: ok')
