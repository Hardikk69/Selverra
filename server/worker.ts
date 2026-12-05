// Cloudflare Worker: serves /api/meta and /api/score (the Vite middleware's job in dev);
// every other path is the built app in dist/ (see wrangler.jsonc). Secrets are Worker secrets, not .env.
import { fetchMeta, keepLost, type MetaData } from './meta'
import { checkNew, type Saved } from './score'
import { runCopilot } from './copilot'
import { handleAuth, loadAccounts, sessionUser } from './auth'
import { scopeMeta, scopeScores } from './scope'
import { handleCrm, loadDoc, scopeCrm, tick } from './crm'

// No @cloudflare/workers-types here: just the parts used.
type KV = {
  get(key: string, type: 'json'): Promise<any>
  put(key: string, value: string, opts?: { expirationTtl?: number }): Promise<void>
  delete(key: string): Promise<void>
}
type Env = {
  ASSETS: { fetch(req: Request): Promise<Response> }
  KV: KV
  META_ACCESS_TOKEN?: string
  META_AD_ACCOUNT_ID?: string
  OPENAI_API_KEY?: string
  OPENAI_MODEL?: string
  /** The owner's sign-in. Set with: wrangler secret put ADMIN_EMAIL (and ADMIN_PASSWORD, optional ADMIN_NAME). */
  ADMIN_EMAIL?: string
  ADMIN_PASSWORD?: string
  ADMIN_NAME?: string
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

/** Pulls Meta and saves it to KV. The cron runs this every 10 minutes, so visitors read the saved pull. */
async function pull(env: Env): Promise<MetaData> {
  if (!env.META_ACCESS_TOKEN) throw new Error('META_ACCESS_TOKEN is not set on the Worker')
  const next = keepLost(await fetchMeta(env.META_ACCESS_TOKEN, env.META_AD_ACCOUNT_ID), await env.KV.get('meta', 'json'))
  await env.KV.put('meta', JSON.stringify(next))
  return next
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(req.url)
    const auth = { store: env.KV, ADMIN_EMAIL: env.ADMIN_EMAIL, ADMIN_PASSWORD: env.ADMIN_PASSWORD, ADMIN_NAME: env.ADMIN_NAME }
    const authed = await handleAuth(req, auth)
    if (authed) return authed
    // Lead data is for signed-in staff only.
    const user = pathname.startsWith('/api/') ? await sessionUser(req, auth) : null
    if (pathname.startsWith('/api/') && !user) return json(401, { error: 'Please sign in.' })
    // Managers and salespeople get only their assigned campaigns' data (server/scope.ts);
    // a salesperson set to "Only their own" gets only leads assigned to them (server/crm.ts).
    const raw = async (): Promise<MetaData> => (await env.KV.get('meta', 'json')) ?? (await pull(env))
    const meta = async (): Promise<MetaData> => scopeCrm(scopeMeta(await raw(), user!), user!, await loadDoc(env.KV))
    const crm = await handleCrm(req, user!, env.KV, raw, async () => loadAccounts(env.KV))
    if (crm) return crm
    if (pathname === '/api/meta') {
      // Only the very first visit, before any cron run, waits for Meta.
      return meta().then(
        (d) => json(200, d),
        (e) => json(502, { error: String(e?.message ?? e) }),
      )
    }
    if (pathname === '/api/score') {
      const saved: Saved = (await env.KV.get('scores', 'json')) ?? {}
      if (req.method !== 'POST') return json(200, user!.role === 'owner' ? saved : scopeScores(saved, await meta()))
      const { status, body } = await checkNew(saved, await req.text(), env.OPENAI_API_KEY, env.OPENAI_MODEL || 'gpt-5-mini')
      // ponytail: read-modify-write, two checks finishing together can drop one's new scores (re-checked next time).
      if (status === 200) await env.KV.put('scores', JSON.stringify(saved))
      // The answer carries every saved score: trim it to the leads this user may see.
      if (status === 200 && user!.role !== 'owner') (body as { scores: Saved }).scores = scopeScores(saved, await meta())
      return json(status, body)
    }
    if (pathname === '/api/copilot' && req.method === 'POST') {
      const { status, body } = await runCopilot(await req.text(), env.OPENAI_API_KEY, env.OPENAI_MODEL || 'gpt-5-mini')
      return json(status, body)
    }
    return env.ASSETS.fetch(req)
  },

  async scheduled(_event: unknown, env: Env) {
    // New leads get assigned within 10 minutes even when nobody has the app open.
    await tick(env.KV, await pull(env), await loadAccounts(env.KV))
  },
}
