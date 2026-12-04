import { defineConfig, loadEnv, type Connect, type PreviewServer, type ViteDevServer } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { fetchMeta } from './server/meta'
import { PROMPT, scoreLeads, type Score, type ScoreInput } from './server/score'

type Pull = Awaited<ReturnType<typeof fetchMeta>>

// The last good pull, kept on disk so a server restart serves it at once instead of waiting
// a minute or more for Meta. Holds lead names and messages, no tokens; node_modules is git-ignored.
const SAVED = 'node_modules/.cache/meta-pull.json'
// AI genuineness scores by lead id, with a hash of what was scored: a lead is only sent again when it changes.
const SCORES = 'node_modules/.cache/lead-scores-2.json'

/** A pull that lost a whole source to an error (Messenger "fetch failed") keeps that source's rows from the last pull. */
export function keepLost(next: Pull, prev?: Pull): Pull {
  if (!prev || !next.warnings.length) return next
  const have = new Set(next.social.map((s) => s.source))
  const lost = prev.social.filter((s) => !have.has(s.source))
  return lost.length ? { ...next, social: [...next.social, ...lost], warnings: [...next.warnings, `Kept ${lost.length} rows from the previous sync.`] } : next
}

export default defineConfig(async ({ mode }) => {
  // META_* and OPENAI_* vars stay on the server: only VITE_* vars are ever sent to the browser.
  const env = loadEnv(mode, '.', ['META_', 'OPENAI_'])
  // No @types/node in this project, so fs is loaded untyped.
  const fs: { readFileSync(p: string, e: 'utf8'): string; writeFileSync(p: string, d: string): void; mkdirSync(p: string, o: object): void } =
    await import('node:' + 'fs')
  const { createHash }: { createHash(a: string): { update(s: string): { digest(e: 'hex'): string } } } =
    await import('node:' + 'crypto')

  let cache: { at: number; data: Promise<Pull> } | undefined
  // Last successful pull: served while a refresh runs, so only the very first load ever waits.
  let last: Pull | undefined
  try {
    last = JSON.parse(fs.readFileSync(SAVED, 'utf8'))
  } catch {
    // No saved pull yet.
  }

  const metaApi: Connect.NextHandleFunction = (req, res, next) => {
    // No @types/node here, so IncomingMessage is untyped.
    if ((req as { url?: string }).url !== '/api/meta') return next()
    const send = (status: number, body: unknown) => {
      res.statusCode = status
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify(body))
    }
    if (!env.META_ACCESS_TOKEN) return send(501, { error: 'META_ACCESS_TOKEN is not set in .env' })
    // One Meta pull per 10 minutes, shared by every reload, to stay far from rate limits.
    if (!cache || Date.now() - cache.at > 10 * 60e3) {
      const data = fetchMeta(env.META_ACCESS_TOKEN, env.META_AD_ACCOUNT_ID).then((d) => keepLost(d, last))
      cache = { at: Date.now(), data }
      data.then(
        (d) => {
          last = d
          try {
            fs.mkdirSync('node_modules/.cache', { recursive: true })
            fs.writeFileSync(SAVED, JSON.stringify(d))
          } catch (e) {
            console.warn('Could not save the Meta pull:', e)
          }
        },
        () => void (cache = undefined),
      )
    }
    if (last) return send(200, last)
    cache.data.then(
      (data) => send(200, data),
      (e) => send(502, { error: String(e?.message ?? e) }),
    )
  }

  let scores: Record<string, Score & { hash: string }> = {}
  // Checks run one at a time, so two open tabs never pay twice for the same lead.
  let queue: Promise<unknown> = Promise.resolve()
  try {
    scores = JSON.parse(fs.readFileSync(SCORES, 'utf8'))
  } catch {
    // Nothing scored yet.
  }

  // GET: every saved score. POST {leads}: score the ones that are new or changed since their last check.
  const scoreApi: Connect.NextHandleFunction = (req, res, next) => {
    // No @types/node here, so IncomingMessage is untyped.
    const r = req as { url?: string; method?: string; on(e: string, f: (c?: unknown) => void): void }
    if (r.url !== '/api/score') return next()
    const send = (status: number, body: unknown) => {
      res.statusCode = status
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify(body))
    }
    if (r.method !== 'POST') return send(200, scores)
    if (!env.OPENAI_API_KEY) return send(501, { error: 'OPENAI_API_KEY is not set in .env' })
    let raw = ''
    r.on('data', (c) => void (raw += String(c)))
    r.on('end', () => void (queue = queue.then(async () => {
      let leads: ScoreInput[]
      try {
        leads = JSON.parse(raw).leads
        if (!Array.isArray(leads) || leads.length > 2000 || !leads.every((l) => typeof l?.id === 'string')) throw 0
      } catch {
        return send(400, { error: 'Send {"leads": [...]} with at most 2000 leads.' })
      }
      // The prompt is part of the hash, so editing it re-scores leads on their next check.
      const hashOf = (l: ScoreInput) => createHash('sha1').update(PROMPT + JSON.stringify(l)).digest('hex')
      const todo = leads.filter((l) => scores[l.id]?.hash !== hashOf(l))
      try {
        const out = await scoreLeads(env.OPENAI_API_KEY, env.OPENAI_MODEL || 'gpt-5-mini', todo)
        for (const l of todo) if (out.scores[l.id]) scores[l.id] = { ...out.scores[l.id], hash: hashOf(l) }
        fs.mkdirSync('node_modules/.cache', { recursive: true })
        fs.writeFileSync(SCORES, JSON.stringify(scores))
        send(200, { scores, checked: Object.keys(out.scores).length, errors: out.errors })
      } catch (e) {
        send(502, { error: String((e as Error)?.message ?? e) })
      }
    })))
  }

  return {
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'meta-api',
        configureServer: (s: ViteDevServer) => void s.middlewares.use(metaApi).use(scoreApi),
        configurePreviewServer: (s: PreviewServer) => void s.middlewares.use(metaApi).use(scoreApi),
      },
    ],
  }
})
