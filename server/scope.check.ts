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

// A salesperson gets no campaign leads, even from campaigns granted before: only leads assigned to them.
const none = scopeMeta(m, { role: 'sales', campaigns: ['2'] })
assert.deepEqual([none.campaigns.length, none.leads.length, none.social.length, none.ads.length], [0, 0, 0, 0])

// Every manager gets every lead and campaign name, but no spend.
const mgr = scopeMeta({ ...m, campaigns: [{ id: '1', name: 'Diwali', insights: { spend: '9' } }, ...m.campaigns.slice(1)], daily: [{ campaign_id: '1' }] } as any, { role: 'manager' })
assert.deepEqual(mgr.leads.map((l) => l.id), ['L2', 'L9'])
assert.deepEqual(mgr.campaigns.map((c) => c.name), ['Diwali', 'Bridal'])
assert.equal((mgr.campaigns[0] as any).insights, undefined)
assert.deepEqual(mgr.daily, [])

// The chat folded into an assigned form lead comes with it; the Bridal comment is not assigned.
const bridal = scopeMeta(m, { role: 'sales' }, (id) => id === 'L2')
assert.deepEqual(bridal.leads.map((l) => l.id), ['L2'])
assert.deepEqual(bridal.social.map((s) => s.id), ['s3'])
assert.deepEqual(bridal.forms.map((f) => f.name), ['Bridal form'])

const saved = { L2: { hash: 'x' }, L9: { hash: 'y' }, 'Facebook Messenger|s1': { hash: 'z' } } as any
assert.deepEqual(Object.keys(scopeScores(saved, bridal)), ['L2'])

console.log('scope.check: ok')
