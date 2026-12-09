// Cloudflare Worker: serves the built app in dist/ and forwards /api/ to the Supabase Edge Function
// (supabase/functions/api, running server/api.ts). The free plan gives a Worker 10 ms of CPU, too little
// for the API itself; forwarding costs almost none. Only unchanged polls are answered here, with a 304.
import { notModified, type Env as ApiEnv } from './api.ts'

type Env = ApiEnv & {
  ASSETS: { fetch(req: Request): Promise<Response> }
  /** https://<project ref>.supabase.co/functions/v1 (wrangler.jsonc vars) */
  API_URL: string
  /** The Supabase project's region, where the function should run (wrangler.jsonc vars) */
  API_REGION: string
  /** Shared with the Edge Function, so only this cron can start a Meta pull. wrangler secret put CRON_SECRET */
  CRON_SECRET?: string
}
type Ctx = { waitUntil(p: Promise<unknown>): void }

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const { pathname, search } = new URL(req.url)
    if (!pathname.startsWith('/api/')) return env.ASSETS.fetch(req)
    // A failed check just forwards: the Edge Function answers the same poll in full.
    const same = await notModified(req, env).catch(() => null)
    if (same) return same
    const fwd = new Request(env.API_URL + pathname + search, req)
    // Run next to the database (Mumbai): left to itself the function runs near this Worker, which can be
    // another continent, and each request makes ~25 database calls.
    fwd.headers.set('x-region', env.API_REGION)
    return fetch(fwd)
  },

  // Every 10 minutes (wrangler.jsonc): the Edge Function pulls Meta and saves it.
  async scheduled(_event: unknown, env: Env, ctx: Ctx) {
    ctx.waitUntil(fetch(env.API_URL + '/api/cron', { method: 'POST', headers: { 'x-cron-secret': env.CRON_SECRET ?? '' } }))
  },
}
