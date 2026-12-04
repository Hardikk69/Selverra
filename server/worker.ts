// Cloudflare Worker: serves /api/meta and /api/score (the Vite middleware's job in dev);
// every other path is the built app in dist/ (see wrangler.jsonc). Secrets are Worker secrets, not .env.
import { fetchMeta, keepLost, type MetaData } from './meta'
import { checkNew, type Saved } from './score'

// No @cloudflare/workers-types here: just the parts used.
type KV = { get(key: string, type: 'json'): Promise<any>; put(key: string, value: string): Promise<void> }
type Env = {
  ASSETS: { fetch(req: Request): Promise<Response> }
  KV: KV
  META_ACCESS_TOKEN?: string
  META_AD_ACCOUNT_ID?: string
  OPENAI_API_KEY?: string
  OPENAI_MODEL?: string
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
    if (pathname === '/api/meta') {
      const saved = await env.KV.get('meta', 'json')
      if (saved) return json(200, saved)
      // Only the very first visit, before any cron run, waits for Meta.
      return pull(env).then(
        (d) => json(200, d),
        (e) => json(502, { error: String(e?.message ?? e) }),
      )
    }
    if (pathname === '/api/score') {
      const saved: Saved = (await env.KV.get('scores', 'json')) ?? {}
      if (req.method !== 'POST') return json(200, saved)
      const { status, body } = await checkNew(saved, await req.text(), env.OPENAI_API_KEY, env.OPENAI_MODEL || 'gpt-5-mini')
      // ponytail: read-modify-write, two checks finishing together can drop one's new scores (re-checked next time).
      if (status === 200) await env.KV.put('scores', JSON.stringify(saved))
      return json(status, body)
    }
    return env.ASSETS.fetch(req)
  },

  async scheduled(_event: unknown, env: Env) {
    await pull(env)
  },
}
