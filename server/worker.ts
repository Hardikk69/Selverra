// Cloudflare Worker: serves /api/meta and /api/score (the Vite middleware's job in dev);
// every other path is the built app in dist/ (see wrangler.jsonc). Secrets are Worker secrets, not .env.
import { fetchMeta, keepLost, type MetaData } from './meta.ts'
import { checkNew, type Saved } from './score.ts'
import { runCopilot } from './copilot.ts'
import { handleAuth, loadAccounts, sessionUser } from './auth.ts'
import { scopeMeta, scopeScores } from './scope.ts'
import { handleCrm, loadDoc, nightlySheet, scopeCrm, tick } from './crm.ts'
import { supabaseStore } from './db.ts'
import type { Store } from './auth.ts'

type Env = {
  ASSETS: { fetch(req: Request): Promise<Response> }
  META_ACCESS_TOKEN?: string
  META_AD_ACCOUNT_ID?: string
  OPENAI_API_KEY?: string
  OPENAI_MODEL?: string
  /** The owner's sign-in. Set with: wrangler secret put ADMIN_EMAIL (and ADMIN_PASSWORD, optional ADMIN_NAME). */
  ADMIN_EMAIL?: string
  ADMIN_PASSWORD?: string
  ADMIN_NAME?: string
  /** Meta webhooks: the app secret signs each call; the verify token is any string, typed in both places. */
  META_APP_SECRET?: string
  META_VERIFY_TOKEN?: string
  /** The database (server/supabase.ts). Set with: wrangler secret put SUPABASE_URL (and SUPABASE_SERVICE_ROLE_KEY). */
  SUPABASE_URL?: string
  SUPABASE_SERVICE_ROLE_KEY?: string
}
/** One store per request or cron run: a save is compared with what that same store last read (server/db.ts). */
const storeOf = (env: Env) => supabaseStore(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY)
type Ctx = { waitUntil(p: Promise<unknown>): void }

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

/** Pulls Meta and saves it to Supabase. The cron runs this every 10 minutes, so visitors read the saved pull. */
async function pull(env: Env, store: Store): Promise<MetaData> {
  if (!env.META_ACCESS_TOKEN) throw new Error('META_ACCESS_TOKEN is not set on the Worker')
  const next = keepLost(await fetchMeta(env.META_ACCESS_TOKEN, env.META_AD_ACCOUNT_ID), await store.get('meta', 'json'))
  await store.put('meta', JSON.stringify(next))
  return next
}

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('')

/**
 * Meta's leadgen and messages webhooks: a new form lead or DM pulls Meta at once, so it shows (and is
 * auto-assigned) in seconds instead of at the next 10-minute cron. Signed with the app secret.
 * ponytail: each call re-runs the whole pull, at most once per 30 s; fetch just the one lead if volume grows.
 */
async function metaWebhook(req: Request, env: Env, ctx: Ctx): Promise<Response> {
  if (!env.META_APP_SECRET || !env.META_VERIFY_TOKEN) return new Response('Not set up', { status: 404 })
  const q = new URL(req.url).searchParams
  if (req.method === 'GET')
    return q.get('hub.mode') === 'subscribe' && q.get('hub.verify_token') === env.META_VERIFY_TOKEN
      ? new Response(q.get('hub.challenge') ?? '')
      : new Response('Wrong verify token', { status: 403 })
  const body = await req.text()
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.META_APP_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const sig = 'sha256=' + hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body)))
  const got = req.headers.get('x-hub-signature-256') ?? ''
  // Compared in constant time, so the answer time gives nothing away.
  let diff = sig.length ^ got.length
  for (let i = 0; i < sig.length; i++) diff |= sig.charCodeAt(i) ^ got.charCodeAt(i)
  if (diff) return new Response('Bad signature', { status: 401 })
  const store = storeOf(env)
  const last = Number((await store.get('meta.hook', 'json')) ?? 0)
  if (Date.now() - last > 30e3)
    ctx.waitUntil(
      store.put('meta.hook', String(Date.now())).then(async () => tick(store, await pull(env, store), await loadAccounts(store))),
    )
  return new Response('ok')
}

export default {
  async fetch(req: Request, env: Env, ctx: Ctx): Promise<Response> {
    const { pathname } = new URL(req.url)
    if (pathname === '/api/meta/webhook') return metaWebhook(req, env, ctx)
    const store = storeOf(env)
    const auth = { store, ADMIN_EMAIL: env.ADMIN_EMAIL, ADMIN_PASSWORD: env.ADMIN_PASSWORD, ADMIN_NAME: env.ADMIN_NAME }
    const authed = await handleAuth(req, auth)
    if (authed) return authed
    // Lead data is for signed-in staff only.
    const user = pathname.startsWith('/api/') ? await sessionUser(req, auth) : null
    if (pathname.startsWith('/api/') && !user) return json(401, { error: 'Please sign in.' })
    // Managers and salespeople get only their assigned campaigns' data (server/scope.ts);
    // a salesperson set to "Only their own" gets only leads assigned to them (server/crm.ts).
    const raw = async (): Promise<MetaData> => (await store.get('meta', 'json')) ?? (await pull(env, store))
    const meta = async (): Promise<MetaData> => scopeCrm(scopeMeta(await raw(), user!), user!, await loadDoc(store))
    const crm = await handleCrm(req, user!, store, raw, async () => loadAccounts(store))
    if (crm) return crm
    if (pathname === '/api/meta') {
      // Only the very first visit, before any cron run, waits for Meta.
      return meta().then(
        (d) => json(200, d),
        (e) => json(502, { error: String(e?.message ?? e) }),
      )
    }
    if (pathname === '/api/score') {
      const saved: Saved = (await store.get('scores', 'json')) ?? {}
      if (req.method !== 'POST') return json(200, user!.role === 'owner' ? saved : scopeScores(saved, await meta()))
      const { status, body } = await checkNew(saved, await req.text(), env.OPENAI_API_KEY, env.OPENAI_MODEL || 'gpt-5-mini')
      // ponytail: read-modify-write, two checks finishing together can drop one's new scores (re-checked next time).
      if (status === 200) await store.put('scores', JSON.stringify(saved))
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
    const store = storeOf(env)
    // New leads get assigned within 10 minutes even when nobody has the app open.
    const m = await pull(env, store)
    await tick(store, m, await loadAccounts(store))
    // From 10 pm, once a night: the automatic Google Sheet backup.
    await nightlySheet(store, m)
  },
}
