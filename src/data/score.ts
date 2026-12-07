// AI genuineness scores: how likely a lead is a real person with a real enquiry (not whether they buy).
// The server (/api/score, see server/score.ts) asks OpenAI and keeps the results; this file loads and requests them.
import { useSyncExternalStore } from 'react'
import { PARTS, type Label, type Score, type ScoreInput } from '../../server/score'
import { LEADS, SCORES, isEventImport, phoneKey } from './store'
import type { Lead } from './types'

export type { Label, Score }
export { PARTS }

export { SCORES }
export const AI_LABELS: Label[] = ['Genuine', 'Doubtful', 'Not genuine']

// SCORES changes outside React: screens that show scores call useScores() to re-render when it does.
let version = 0
let busy = false
const subs = new Set<() => void>()
const changed = () => {
  version++
  subs.forEach((f) => f())
}
/** Re-renders the caller when scores change. Returns a number that changes with them, for memo deps. */
export const useScores = () =>
  useSyncExternalStore(
    (f) => (subs.add(f), () => void subs.delete(f)),
    () => version,
  )
/** Whether a background check is running. */
export const scoreBusy = () => busy

/** Saved scores. A failure leaves them empty: the app works without them. */
export const loadScores = () =>
  fetch('/api/score')
    .then((r) => (r.ok ? r.json() : {}))
    .then((s) => void Object.assign(SCORES, s))
    .catch(() => undefined)

const input = (l: Lead, phoneCounts: Map<string, number>): ScoreInput => {
  const key = phoneKey(l.phone)
  const count = key ? (phoneCounts.get(key) ?? 0) : 0
  return {
    id: l.id,
    name: l.name,
    metaName: l.metaName,
    phone: l.phone,
    email: l.email,
    source: l.source,
    campaign: l.campaign,
    collection: l.collection,
    created: l.created,
    answers: l.answers,
    thread: l.thread,
    samePhone: count > 1 ? count - 1 : 0,
  }
}

/** Scores these leads; the server skips any already scored and unchanged. Returns a line for a toast. */
export async function checkLeads(leads: Lead[]): Promise<string> {
  // Event guests imported from Excel are never sent to the AI.
  leads = leads.filter((l) => !isEventImport(l))
  if (!leads.length) return 'Nothing new to check.'
  const phoneCounts = new Map<string, number>()
  for (const x of LEADS) {
    const k = phoneKey(x.phone)
    if (k) phoneCounts.set(k, (phoneCounts.get(k) ?? 0) + 1)
  }
  const res = await fetch('/api/score', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ leads: leads.map((l) => input(l, phoneCounts)) }),
  })
  const body = await res.json().catch(() => ({ error: `Server answered ${res.status}` }))
  if (!res.ok || body.error) return `AI check failed: ${body.error}`
  Object.assign(SCORES, body.scores)
  changed()
  const flagged = leads.filter((l) => SCORES[l.id] && SCORES[l.id].label !== 'Genuine').length
  const what = body.checked ? `Checked ${body.checked} lead${body.checked === 1 ? '' : 's'}.` : 'Nothing new to check.'
  return `${what} ${flagged} flagged as doubtful or not genuine.${body.errors.length ? ` Some failed: ${body.errors[0]}` : ''}`
}

/**
 * Checks every lead in the background, 500 per request; the server skips any already scored and unchanged.
 * Runs on every app load and after an import or add. Failures (no key, OpenAI down) only log.
 */
export async function checkAll() {
  if (busy) return
  busy = true
  changed()
  try {
    for (let i = 0; i < LEADS.length; i += 500) {
      const line = await checkLeads(LEADS.slice(i, i + 500))
      if (line.startsWith('AI check failed')) {
        console.warn(line)
        break
      }
    }
  } catch (e) {
    console.warn('AI check failed:', e)
  } finally {
    busy = false
    changed()
  }
}
