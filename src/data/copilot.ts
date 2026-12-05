import type { CopilotInput, CopilotResult } from '../../server/copilot'
import type { Lead } from './types'

const CACHE_KEY = 'crm.copilot.v1'

function readCache(): Record<string, { sig: string; data: CopilotResult }> {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) ?? '{}')
  } catch {
    return {}
  }
}

function writeCache(cache: Record<string, { sig: string; data: CopilotResult }>) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(cache))
  } catch {
    // ignore quota
  }
}

const sigOf = (l: Lead) => `${l.thread.length}:${l.answers.length}:${l.collection}`

export function getCachedCopilot(l: Lead): CopilotResult | null {
  const entry = readCache()[l.id]
  return entry && entry.sig === sigOf(l) ? entry.data : null
}

export async function analyzeLead(l: Lead): Promise<CopilotResult> {
  const payload: CopilotInput = {
    id: l.id,
    name: l.name,
    collection: l.collection,
    source: l.source,
    campaign: l.campaign,
    answers: l.answers,
    thread: l.thread,
  }
  const res = await fetch('/api/copilot', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  const data = (await res.json().catch(() => null)) as CopilotResult | null
  if (!res.ok || !data || !Array.isArray(data.summary)) {
    throw new Error('Could not analyze lead')
  }
  const cache = readCache()
  cache[l.id] = { sig: sigOf(l), data }
  writeCache(cache)
  return data
}
