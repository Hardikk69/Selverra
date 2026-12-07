// Run: node --experimental-strip-types server/meta.check.ts
// Checks that get() batches same-tick calls into one Graph request, keeps each call's token,
// maps answers and errors back to the right caller, and resends items Meta left out.
import assert from 'node:assert/strict'
import { get } from './meta.ts'

const sent: { url: string; batch: { relative_url: string }[] }[] = []
const alone: string[] = []
let dropFirst = true
globalThis.fetch = (async (url: string | URL, init?: { body: URLSearchParams }) => {
  // A plain GET: an item that failed with a 5xx inside the batch.
  if (!init?.body) return alone.push(String(url)), Response.json({ id: 'heavy, alone' })
  const batch = JSON.parse(init.body.get('batch')!) as { relative_url: string }[]
  sent.push({ url, batch })
  return Response.json(
    batch.map((b) => {
      if (b.relative_url.startsWith('slow') && dropFirst) return (dropFirst = false), null
      if (b.relative_url.startsWith('bad')) return { code: 400, body: JSON.stringify({ error: { message: 'nope' } }) }
      if (b.relative_url.startsWith('heavy')) return { code: 500, body: JSON.stringify({ error: { message: 'Timeout' } }) }
      return { code: 200, body: JSON.stringify({ id: b.relative_url.split('?')[0] }) }
    }),
  )
}) as typeof fetch

const [a, b, bad, slow, heavy] = await Promise.allSettled([
  get('act_1', 'T1', { fields: 'name' }),
  get('https://graph.facebook.com/v23.0/42/leads?after=x&access_token=PAGE', 'ignored'),
  get('bad', 'T1'),
  get('slow', 'T1'),
  get('heavy', 'T1'),
])
assert.deepEqual(a, { status: 'fulfilled', value: { id: 'act_1' } })
assert.deepEqual(b, { status: 'fulfilled', value: { id: '42/leads' } })
assert.equal(bad.status === 'rejected' && bad.reason.message, '/bad: nope')
assert.deepEqual(slow, { status: 'fulfilled', value: { id: 'slow' } })
assert.deepEqual(heavy, { status: 'fulfilled', value: { id: 'heavy, alone' } })
assert.deepEqual(alone, ['https://graph.facebook.com/v23.0/heavy?access_token=T1'])

// Five calls, one request; the dropped item went again in a second batch, the 5xx one alone.
assert.equal(sent.length, 2)
assert.equal(sent[0].url, 'https://graph.facebook.com/v23.0')
assert.equal(sent[0].batch.length, 5)
assert.match(sent[0].batch[0].relative_url, /^act_1\?fields=name&access_token=T1$/)
// A paging URL keeps its own token and loses the version prefix.
assert.match(sent[0].batch[1].relative_url, /^42\/leads\?after=x&access_token=PAGE$/)
assert.equal(sent[1].batch.length, 1)

// 120 calls in one tick go out as 3 requests of at most 50.
sent.length = 0
await Promise.all(Array.from({ length: 120 }, (_, i) => get(`n${i}`, 'T')))
assert.deepEqual(sent.map((s) => s.batch.length), [50, 50, 20])

console.log('meta.check: ok')
