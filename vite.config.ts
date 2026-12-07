import { defineConfig, loadEnv, type Connect, type PreviewServer, type ViteDevServer } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { fetchMeta, keepLost, type MetaData as Pull } from './server/meta.ts'
import { checkNew, type Saved } from './server/score.ts'
import { runCopilot } from './server/copilot.ts'
import { handleAuth, loadAccounts, sessionUser, type AuthEnv, type PublicUser } from './server/auth.ts'
import { scopeMeta, scopeScores } from './server/scope.ts'
import { handleCrm, loadDoc, scopeCrm } from './server/crm.ts'
import { supabaseStore } from './server/db.ts'

/** The signed-in user authApi put on the request before metaApi and scoreApi run. */
const userOf = (req: unknown) => (req as { user: PublicUser }).user

/** A database error answers 500 instead of taking the dev server down. */
const fail = (res: { statusCode: number; setHeader(k: string, v: string): unknown; end(b: string): unknown }) => (e: unknown) => {
  console.error(String((e as Error)?.message ?? e))
  res.statusCode = 500
  res.setHeader('Content-Type', 'application/json')
  res.end(JSON.stringify({ error: String((e as Error)?.message ?? e) }))
}

export default defineConfig(async ({ mode }) => {
  // META_* and OPENAI_* vars stay on the server: only VITE_* vars are ever sent to the browser.
  const env = loadEnv(mode, '.', ['META_', 'OPENAI_', 'ADMIN_', 'SUPABASE_'])
  // The same Supabase tables as the Worker: dev and production share accounts, CRM data, the Meta pull and scores.
  // ponytail: one store for the whole dev server, so two saves in the same instant can still drop one's edits;
  // the Worker makes one per request.
  const store = supabaseStore(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY)
  const warn = (what: string) => (e: unknown) => console.warn(what, String((e as Error)?.message ?? e))

  let cache: { at: number; data: Promise<Pull> } | undefined
  // Last successful pull, saved in the database: served while a refresh runs, so only the very first load ever waits.
  let last: Pull | undefined = (await store.get('meta', 'json').catch(warn('Could not read the saved Meta pull:'))) ?? undefined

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
          store.put('meta', JSON.stringify(d)).catch(warn('Could not save the Meta pull:'))
        },
        () => void (cache = undefined),
      )
    }
    const user = userOf(req)
    const scoped = async (d: Pull) => scopeCrm(scopeMeta(d, user), user, await loadDoc(authEnv.store))
    if (last) return void scoped(last).then((d) => send(200, d)).catch(fail(res))
    cache.data.then(
      (data) => scoped(data).then((d) => send(200, d)).catch(fail(res)),
      (e) => send(502, { error: String(e?.message ?? e) }),
    )
  }

  // AI genuineness scores by lead id, with a hash of what was scored: a lead is only sent again when it changes.
  let scores: Saved = (await store.get('scores', 'json').catch(warn('Could not read the saved scores:'))) ?? {}
  // Checks run one at a time, so two open tabs never pay twice for the same lead.
  let queue: Promise<unknown> = Promise.resolve()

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
    if (r.method !== 'POST') return void mine().then((m) => send(200, m)).catch(fail(res))
    let raw = ''
    r.on('data', (c) => void (raw += String(c)))
    r.on('end', () => void (queue = queue.then(async () => {
      const { status, body } = await checkNew(scores, raw, env.OPENAI_API_KEY, env.OPENAI_MODEL || 'gpt-5-mini')
      if (status === 200) {
        await store.put('scores', JSON.stringify(scores))
        ;(body as { scores: Saved }).scores = await mine()
      }
      send(status, body)
    }).catch(fail(res))))
  }

  const authEnv: AuthEnv = {
    ADMIN_EMAIL: env.ADMIN_EMAIL,
    ADMIN_PASSWORD: env.ADMIN_PASSWORD,
    ADMIN_NAME: env.ADMIN_NAME,
    store,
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
      r.on('end', () => {
        const body = r.method === 'GET' || r.method === 'HEAD' ? undefined : raw
        handleAuth(new Request(url, { method: r.method, headers, body }), authEnv).then((out) => send(out!)).catch(fail(res))
      })
      return
    }
    // Headers only: the body stays unread for the /api/score handler after this one.
    void sessionUser(new Request(url, { headers }), authEnv).then((u) =>
      u ? ((req as { user?: PublicUser }).user = u, next()) : send(new Response(JSON.stringify({ error: 'Please sign in.' }), { status: 401, headers: { 'Content-Type': 'application/json' } })),
    ).catch(fail(res))
  }

  // /api/crm and /api/sheet: server/crm.ts, with the Supabase store above and the last Meta pull.
  const crmApi: Connect.NextHandleFunction = (req, res, next) => {
    const r = req as { url?: string; method?: string; headers: Record<string, string | string[] | undefined>; on(e: string, f: (c?: unknown) => void): void }
    if (r.url !== '/api/crm' && r.url !== '/api/sheet') return next()
    let raw = ''
    r.on('data', (c) => void (raw += String(c)))
    r.on('end', () => void (async () => {
      const body = r.method === 'GET' || r.method === 'HEAD' ? undefined : raw
      const out = await handleCrm(new Request(`http://localhost${r.url}`, { method: r.method, body }), userOf(req), authEnv.store, async () => last, () => loadAccounts(authEnv.store))
      res.statusCode = out?.status ?? 404
      res.setHeader('Content-Type', 'application/json')
      res.end(out ? await out.text() : '{"error":"Not found"}')
    })().catch(fail(res)))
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
