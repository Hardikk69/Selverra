import { defineConfig, loadEnv, type Connect, type PreviewServer, type ViteDevServer } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { fetchMeta, keepLost, type MetaData as Pull } from './server/meta'
import { checkNew, type Saved } from './server/score'
import { runCopilot } from './server/copilot'
import { handleAuth, loadAccounts, sessionUser, type AuthEnv, type PublicUser } from './server/auth'
import { scopeMeta, scopeScores } from './server/scope'
import { handleCrm, loadDoc, scopeCrm } from './server/crm'

/** The signed-in user authApi put on the request before metaApi and scoreApi run. */
const userOf = (req: unknown) => (req as { user: PublicUser }).user

// The last good pull, kept on disk so a server restart serves it at once instead of waiting
// a minute or more for Meta. Holds lead names and messages, no tokens; node_modules is git-ignored.
const SAVED = 'node_modules/.cache/meta-pull.json'
// AI genuineness scores by lead id, with a hash of what was scored: a lead is only sent again when it changes.
const SCORES = 'node_modules/.cache/lead-scores-2.json'
// Dev stand-in for the Worker's KV: staff accounts and sessions (password hashes, never plain passwords).
const AUTH = 'node_modules/.cache/auth.json'

export default defineConfig(async ({ mode }) => {
  // META_* and OPENAI_* vars stay on the server: only VITE_* vars are ever sent to the browser.
  const env = loadEnv(mode, '.', ['META_', 'OPENAI_', 'ADMIN_'])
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
    const user = userOf(req)
    const scoped = async (d: Pull) => scopeCrm(scopeMeta(d, user), user, await loadDoc(authEnv.store))
    if (last) return void scoped(last).then((d) => send(200, d))
    cache.data.then(
      (data) => scoped(data).then((d) => send(200, d)),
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
    const user = userOf(req)
    // Managers and salespeople get scores for their own campaigns' leads only.
    const mine = async () =>
      user.role === 'owner' ? scores : last ? scopeScores(scores, scopeCrm(scopeMeta(last, user), user, await loadDoc(authEnv.store))) : {}
    if (r.method !== 'POST') return void mine().then((m) => send(200, m))
    let raw = ''
    r.on('data', (c) => void (raw += String(c)))
    r.on('end', () => void (queue = queue.then(async () => {
      const { status, body } = await checkNew(scores, raw, env.OPENAI_API_KEY, env.OPENAI_MODEL || 'gpt-5-mini')
      if (status === 200) {
        fs.mkdirSync('node_modules/.cache', { recursive: true })
        fs.writeFileSync(SCORES, JSON.stringify(scores))
        ;(body as { scores: Saved }).scores = await mine()
      }
      send(status, body)
    })))
  }

  // KV stand-in kept in a JSON file: { key: { v, exp } }, so accounts survive a dev-server restart.
  let kv: Record<string, { v: string; exp?: number }> = {}
  try {
    kv = JSON.parse(fs.readFileSync(AUTH, 'utf8'))
  } catch {
    // No accounts yet.
  }
  const flush = () => {
    fs.mkdirSync('node_modules/.cache', { recursive: true })
    fs.writeFileSync(AUTH, JSON.stringify(kv))
  }
  const authEnv: AuthEnv = {
    ADMIN_EMAIL: env.ADMIN_EMAIL,
    ADMIN_PASSWORD: env.ADMIN_PASSWORD,
    ADMIN_NAME: env.ADMIN_NAME,
    store: {
      async get(key) {
        const e = kv[key]
        if (!e || (e.exp && e.exp < Date.now())) return null
        return JSON.parse(e.v)
      },
      async put(key, v, opts) {
        kv[key] = { v, exp: opts?.expirationTtl ? Date.now() + opts.expirationTtl * 1000 : undefined }
        flush()
      },
      async delete(key) {
        delete kv[key]
        flush()
      },
    },
  }

  // Same rules as server/worker.ts: /api/auth and /api/users answered here, every other /api/ path needs a session.
  const authApi: Connect.NextHandleFunction = (req, res, next) => {
    // No @types/node here, so IncomingMessage is untyped.
    const r = req as { url?: string; method?: string; headers: Record<string, string | string[] | undefined>; on(e: string, f: (c?: unknown) => void): void }
    if (!r.url?.startsWith('/api/')) return next()
    const headers = new Headers()
    for (const [k, v] of Object.entries(r.headers)) if (typeof v === 'string') headers.set(k, v)
    const url = `http://${headers.get('host') ?? 'localhost'}${r.url}`
    const send = async (out: Response) => {
      res.statusCode = out.status
      out.headers.forEach((v, k) => res.setHeader(k, v))
      res.end(await out.text())
    }
    if (r.url.startsWith('/api/auth/') || r.url.startsWith('/api/users')) {
      let raw = ''
      r.on('data', (c) => void (raw += String(c)))
      r.on('end', async () => {
        const body = r.method === 'GET' || r.method === 'HEAD' ? undefined : raw
        await send((await handleAuth(new Request(url, { method: r.method, headers, body }), authEnv))!)
      })
      return
    }
    // Headers only: the body stays unread for the /api/score handler after this one.
    void sessionUser(new Request(url, { headers }), authEnv).then((u) =>
      u ? ((req as { user?: PublicUser }).user = u, next()) : send(new Response(JSON.stringify({ error: 'Please sign in.' }), { status: 401, headers: { 'Content-Type': 'application/json' } })),
    )
  }

  // /api/crm and /api/sheet: server/crm.ts, with the KV stand-in above and the last Meta pull.
  const crmApi: Connect.NextHandleFunction = (req, res, next) => {
    const r = req as { url?: string; method?: string; headers: Record<string, string | string[] | undefined>; on(e: string, f: (c?: unknown) => void): void }
    if (r.url !== '/api/crm' && r.url !== '/api/sheet') return next()
    let raw = ''
    r.on('data', (c) => void (raw += String(c)))
    r.on('end', async () => {
      const body = r.method === 'GET' || r.method === 'HEAD' ? undefined : raw
      const out = await handleCrm(new Request(`http://localhost${r.url}`, { method: r.method, body }), userOf(req), authEnv.store, async () => last, () => loadAccounts(authEnv.store))
      res.statusCode = out?.status ?? 404
      res.setHeader('Content-Type', 'application/json')
      res.end(out ? await out.text() : '{"error":"Not found"}')
    })
  }

  const copilotApi: Connect.NextHandleFunction = (req, res, next) => {
    const r = req as { url?: string; method?: string; on(e: string, f: (c?: unknown) => void): void }
    if (r.url !== '/api/copilot') return next()
    if (r.method !== 'POST') {
      res.statusCode = 405
      res.end(JSON.stringify({ error: 'Method not allowed' }))
      return
    }
    let raw = ''
    r.on('data', (c) => void (raw += String(c)))
    r.on('end', () => {
      void runCopilot(raw, env.OPENAI_API_KEY, env.OPENAI_MODEL || 'gpt-5-mini').then(({ status, body }) => {
        res.statusCode = status
        res.setHeader('Content-Type', 'application/json')
        res.end(JSON.stringify(body))
      })
    })
  }

  return {
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'meta-api',
        configureServer: (s: ViteDevServer) => void s.middlewares.use(authApi).use(crmApi).use(metaApi).use(scoreApi).use(copilotApi),
        configurePreviewServer: (s: PreviewServer) => void s.middlewares.use(authApi).use(crmApi).use(metaApi).use(scoreApi).use(copilotApi),
      },
    ],
  }
})
