import { defineConfig, loadEnv, type Connect, type PreviewServer, type ViteDevServer } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { fetchMeta, keepLost, type MetaData as Pull } from './server/meta'
import { checkNew, type Saved } from './server/score'

// The last good pull, kept on disk so a server restart serves it at once instead of waiting
// a minute or more for Meta. Holds lead names and messages, no tokens; node_modules is git-ignored.
const SAVED = 'node_modules/.cache/meta-pull.json'
// AI genuineness scores by lead id, with a hash of what was scored: a lead is only sent again when it changes.
const SCORES = 'node_modules/.cache/lead-scores-2.json'

export default defineConfig(async ({ mode }) => {
  // META_* and OPENAI_* vars stay on the server: only VITE_* vars are ever sent to the browser.
  const env = loadEnv(mode, '.', ['META_', 'OPENAI_'])
  // No @types/node in this project, so fs is loaded untyped.
  const fs: { readFileSync(p: string, e: 'utf8'): string; writeFileSync(p: string, d: string): void; mkdirSync(p: string, o: object): void } =
    await import('node:' + 'fs')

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

  let scores: Saved = {}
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
    let raw = ''
    r.on('data', (c) => void (raw += String(c)))
    r.on('end', () => void (queue = queue.then(async () => {
      const { status, body } = await checkNew(scores, raw, env.OPENAI_API_KEY, env.OPENAI_MODEL || 'gpt-5-mini')
      if (status === 200) {
        fs.mkdirSync('node_modules/.cache', { recursive: true })
        fs.writeFileSync(SCORES, JSON.stringify(scores))
      }
      send(status, body)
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
