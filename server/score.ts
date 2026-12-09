// Runs on the server only (Vite middleware in dev, server/worker.ts on Cloudflare), so the OpenAI key never reaches the browser.
// Asks the model how likely each lead is a real person with a real enquiry, not whether they will buy.

export type ScoreInput = {
  id: string
  name: string
  metaName: string
  phone: string
  email: string
  source: string
  campaign: string
  collection: string
  created: string
  answers: [string, string][]
  thread: { me: boolean; text: string; at: string }[]
  /** How many other leads share this phone number. */
  samePhone: number
}

export type Label = 'Genuine' | 'Doubtful' | 'Not genuine'
/** The four rated parts of a score, each out of PARTS[k]. */
export type Parts = { intent: number; contact: number; identity: number; clarity: number }
export type Score = { score: number; label: Label; parts: Parts; redFlag: boolean; reasons: string[] }

export const PARTS: Parts = { intent: 35, contact: 25, identity: 20, clarity: 20 }

/** The label follows from the score, so the two can never disagree. */
export const labelFor = (score: number): Label => (score >= 70 ? 'Genuine' : score >= 40 ? 'Doubtful' : 'Not genuine')

/** Adds the parts (each clamped to its maximum). A red flag caps the total at 15. */
export function total(parts: Parts, redFlag: boolean) {
  const sum = (Object.keys(PARTS) as (keyof Parts)[]).reduce(
    (a, k) => a + Math.max(0, Math.min(PARTS[k], Math.round(parts[k] || 0))),
    0,
  )
  return redFlag ? Math.min(sum, 15) : sum
}

export const PROMPT = `You check incoming sales leads for a retail brand in India that advertises on Facebook and Instagram.
Leads come from Meta instant forms, Messenger / Instagram DMs, ad comments, the website and manual entry.

A GENUINE lead is a real person showing real interest in the brand's products who can be followed up.
You judge genuineness, NOT purchase likelihood: budget, urgency or "just browsing" do not matter.
A reaction without an enquiry (a single word, "wow", "nice", an emoji, tagging a friend) is NOT a genuine lead.

Rate each lead on four parts. Use the full range of each part, any integer, not only round numbers.

intent (0-35): did they show interest in a product?
  30-35 asks about a product, price, design, availability, studio visit or delivery
  20-29 submitted a lead form with sensible answers, or a clear but general interest ("interested", "details please")
  8-19 vague: "price?" with no context, a compliment that hints at interest
  0-7 no enquiry: one word, emoji, tag, reaction, off-topic

contact (0-25): can the business reach them?
  22-25 valid Indian mobile (10 digits starting 6-9, optional +91)
  14-21 real email only, or a DM chat where they replied
  5-13 only a comment or a one-way DM to reply to
  0-4 fake or impossible number (repeated or sequential digits, wrong length), fake email

identity (0-20): does this look like a real person?
  16-20 real-looking name, Meta name consistent (nickname, initials, family member are fine)
  9-15 handle or first name only, not suspicious
  0-8 gibberish, keyboard mash, placeholder ("test", "asdf", "xyz"), brand or page name

clarity (0-20): do the answers and messages make sense together?
  16-20 coherent and consistent
  8-15 very little content but nothing odd
  0-7 junk answers, contradictions, accidental taps

redFlag (true/false): spam, links, bots, job seekers, vendors or agencies pitching services, self-promotion,
abuse or trolling, competitors or resellers fishing for prices. A red flag caps the lead at 15.

samePhone > 0 means other leads use the same number: a few is a normal repeat enquiry, many is suspicious.
Do NOT penalise: missing phone or email on DM, comment or walk-in leads beyond the contact part, Hindi,
Gujarati, Hinglish or other Indian languages, spelling mistakes, short but real questions.

Give 1-3 reasons, each under 15 words, in plain English a salesperson understands, pointing at the evidence.
Return exactly one result per lead, with the lead's id unchanged.`

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['results'],
  properties: {
    results: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'intent', 'contact', 'identity', 'clarity', 'redFlag', 'reasons'],
        properties: {
          id: { type: 'string' },
          intent: { type: 'integer' },
          contact: { type: 'integer' },
          identity: { type: 'integer' },
          clarity: { type: 'integer' },
          redFlag: { type: 'boolean' },
          reasons: { type: 'array', items: { type: 'string' } },
        },
      },
    },
  },
}

/** What the model sees of a lead: long threads and answers are cut to keep each request small. */
const brief = (l: ScoreInput) => ({
  id: l.id,
  name: l.name,
  metaName: l.metaName,
  phone: l.phone,
  email: l.email,
  source: l.source,
  campaign: l.campaign,
  collection: l.collection,
  received: l.created,
  samePhone: l.samePhone,
  answers: l.answers.map(([q, a]) => [q.slice(0, 200), a.slice(0, 300)]),
  messages: l.thread.slice(-40).map((m) => ({ from: m.me ? 'business' : 'lead', text: m.text.slice(0, 400) })),
})

async function ask(key: string, model: string, leads: ScoreInput[]): Promise<Record<string, Score>> {
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      messages: [
        { role: 'system', content: PROMPT },
        { role: 'user', content: JSON.stringify(leads.map(brief)) },
      ],
      response_format: { type: 'json_schema', json_schema: { name: 'lead_scores', strict: true, schema: SCHEMA } },
    }),
  })
  const body = await res.json()
  if (body.error) throw new Error(`OpenAI: ${body.error.message}`)
  const msg = body.choices?.[0]?.message
  if (!msg?.content) throw new Error(`OpenAI gave no answer${msg?.refusal ? `: ${msg.refusal}` : ''}`)
  const ids = new Set(leads.map((l) => l.id))
  const out: Record<string, Score> = {}
  for (const r of JSON.parse(msg.content).results as (Parts & { id: string; redFlag: boolean; reasons: string[] })[]) {
    if (!ids.has(r.id)) continue
    const parts = { intent: r.intent, contact: r.contact, identity: r.identity, clarity: r.clarity }
    const score = total(parts, r.redFlag)
    out[r.id] = { score, label: labelFor(score), parts, redFlag: r.redFlag, reasons: r.reasons.slice(0, 3) }
  }
  return out
}

/**
 * Scores leads in batches of 15, four batches at a time. A failed batch is reported, not fatal.
 * ponytail: fixed batch size and concurrency; tune if OpenAI rate limits bite.
 */
export async function scoreLeads(key: string, model: string, leads: ScoreInput[]) {
  const batches: ScoreInput[][] = []
  for (let i = 0; i < leads.length; i += 15) batches.push(leads.slice(i, i + 15))
  const scores: Record<string, Score> = {}
  const errors: string[] = []
  for (let i = 0; i < batches.length; i += 4) {
    const done = await Promise.allSettled(batches.slice(i, i + 4).map((b) => ask(key, model, b)))
    for (const d of done) d.status === 'fulfilled' ? Object.assign(scores, d.value) : errors.push(String(d.reason?.message ?? d.reason))
  }
  return { scores, errors: [...new Set(errors)] }
}

/** Saved scores by lead id, with a hash of what was scored: a lead is only sent again when it changes. */
export type Saved = Record<string, Score & { hash: string }>

const sha1 = async (s: string) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-1', new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join('')

/** POST /api/score with body {leads}: scores the new or changed ones into `saved` (mutated). */
export async function checkNew(saved: Saved, raw: string, key: string | undefined, model: string): Promise<{ status: number; body: unknown }> {
  if (!key) return { status: 501, body: { error: 'OPENAI_API_KEY is not set' } }
  let leads: ScoreInput[]
  try {
    leads = JSON.parse(raw).leads
    if (!Array.isArray(leads) || leads.length > 2000 || !leads.every((l) => typeof l?.id === 'string')) throw 0
  } catch {
    return { status: 400, body: { error: 'Send {"leads": [...]} with at most 2000 leads.' } }
  }
  // The prompt is part of the hash, so editing it re-scores leads on their next check.
  const hash = new Map(await Promise.all(leads.map(async (l) => [l.id, await sha1(PROMPT + JSON.stringify(l))] as const)))
  // At most 120 leads (8 OpenAI calls) per request: Cloudflare's free plan allows 50 outgoing calls per request.
  // The rest are scored on the next app loads, 120 at a time.
  const todo = leads.filter((l) => saved[l.id]?.hash !== hash.get(l.id)).slice(0, 120)
  try {
    const out = await scoreLeads(key, model, todo)
    for (const l of todo) if (out.scores[l.id]) saved[l.id] = { ...out.scores[l.id], hash: hash.get(l.id)! }
    return { status: 200, body: { scores: saved, checked: Object.keys(out.scores).length, errors: out.errors } }
  } catch (e) {
    return { status: 502, body: { error: String((e as Error)?.message ?? e) } }
  }
}
