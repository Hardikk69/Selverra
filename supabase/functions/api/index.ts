// Supabase Edge Function "api": the app's whole API (server/api.ts), reached through the Cloudflare
// Worker (server/worker.ts), which forwards every /api/ request here. Deploy:
//   npx supabase functions deploy api --project-ref <ref> --no-verify-jwt --use-api
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY come from Supabase; the rest: npx supabase secrets set.
import { cron, handle } from '../../../server/api.ts'

declare const Deno: { env: { toObject(): Record<string, string> }; serve(f: (req: Request) => Promise<Response>): void }
declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void }

const env = Deno.env.toObject()
const ctx = { waitUntil: (p: Promise<unknown>) => EdgeRuntime.waitUntil(p) }

Deno.serve(async (req) => {
  const url = new URL(req.url)
  // This function is named "api", so its paths are already /api/...; the app itself is served over https,
  // which the session cookie's Secure flag goes by.
  const path = url.pathname.replace(/^\/functions\/v1/, '')
  if (path === '/api/cron') {
    if (!env.CRON_SECRET || req.headers.get('x-cron-secret') !== env.CRON_SECRET) return new Response('Forbidden', { status: 403 })
    ctx.waitUntil(cron(env).catch((e) => console.error('cron:', String(e?.message ?? e))))
    return new Response('started')
  }
  return handle(new Request('https://app' + path + url.search, req), env, ctx)
})
