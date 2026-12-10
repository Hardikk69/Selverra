// Runs on the server only (Vite middleware in dev, server/worker.ts on Cloudflare), so the access token and page tokens
// never reach the browser. Returns raw Graph API rows; src/data/meta.ts maps them.

const GRAPH = 'https://graph.facebook.com/v23.0'

type Row = Record<string, any>

type Job = { url: URL; resolve: (r: Row) => void; reject: (e: Error) => void; tries: number }
let waiting: Job[] = []
const enqueue = (j: Job) => {
  if (!waiting.length) setTimeout(flush)
  waiting.push(j)
}
const where = (u: URL) => u.pathname.replace(/^\/v[\d.]+/, '')

/**
 * One Graph GET. Calls made in the same tick go out together as batch requests of up to 50
 * (each carries its own token), so a whole pull is a few dozen HTTP requests: Cloudflare's
 * free plan allows 50 per run. Exported for meta.check.ts.
 */
export function get(path: string, token: string, params: Record<string, string> = {}): Promise<Row> {
  const url = new URL(path.startsWith('http') ? path : `${GRAPH}/${path}`)
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v)
  if (!url.searchParams.has('access_token')) url.searchParams.set('access_token', token)
  return new Promise((resolve, reject) => enqueue({ url, resolve, reject, tries: 0 }))
}

function flush() {
  const jobs = waiting
  waiting = []
  // A batch that throws fails its own requests, so a pull never waits forever on them.
  for (let i = 0; i < jobs.length; i += 50) {
    const batch = jobs.slice(i, i + 50)
    void send(batch).catch((e: Error) => batch.forEach((j) => j.reject(e)))
  }
}

async function send(jobs: Job[]) {
  const body = new URLSearchParams({
    access_token: jobs[0].url.searchParams.get('access_token')!,
    include_headers: 'false',
    batch: JSON.stringify(jobs.map((j) => ({ method: 'GET', relative_url: where(j.url).slice(1) + j.url.search }))),
  })
  // A dropped connection ("fetch failed") is retried twice: one blip would otherwise lose
  // every request in the batch. Meta's own errors are not retried.
  let res: Response | undefined
  for (let attempt = 0; !res; attempt++) {
    try {
      // A stalled connection counts as dropped after a minute, so it is retried instead of hanging the pull.
      res = await fetch(GRAPH, { method: 'POST', body, signal: AbortSignal.timeout(60e3) })
    } catch (e) {
      if (attempt >= 2) return jobs.forEach((j) => j.reject(e as Error))
      await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)))
    }
  }
  const out: unknown = await res.json().catch(() => null)
  if (!Array.isArray(out)) {
    const why = (out as Row | null)?.error?.message ?? `HTTP ${res.status}`
    return jobs.forEach((j) => j.reject(new Error(`Graph batch: ${why}`)))
  }
  jobs.forEach((j, i) => {
    const r = out[i] as { code: number; body: string } | null
    // Meta leaves out (null) an item that took too long: it goes again in the next batch.
    if (!r) return j.tries++ < 2 ? enqueue(j) : j.reject(new Error(`${where(j.url)}: timed out`))
    // Batch items get less time than a plain request: a heavy one (Messenger conversations with
    // their messages) fails with a 5xx "Timeout" there, so it goes again on its own.
    if (r.code >= 500) return void alone(j)
    settle(j, JSON.parse(r.body))
  })
}

const settle = (j: Job, b: Row) => (b?.error ? j.reject(new Error(`${where(j.url)}: ${b.error.message}`)) : j.resolve(b))

async function alone(j: Job) {
  try {
    settle(j, await (await fetch(j.url, { signal: AbortSignal.timeout(60e3) })).json())
  } catch (e) {
    j.reject(e as Error)
  }
}

/** Every row of an edge, following paging.next. ponytail: stops at 20 pages (4,000 rows); raise if an edge is bigger. */
async function all(path: string, token: string, params: Record<string, string> = {}): Promise<Row[]> {
  const out: Row[] = []
  let page = await get(path, token, { limit: '200', ...params })
  for (let i = 0; ; i++) {
    out.push(...(page.data ?? []))
    if (!page.paging?.next || i >= 19) return out
    page = await get(page.paging.next, token)
  }
}

const INSIGHTS = 'insights.date_preset(this_month){spend,impressions,clicks,ctr,actions}'

/**
 * The whole account, or with `since` (ISO time) only the Messenger chats updated since then: a full pull
 * (1,900 chats with their threads) takes minutes, past the Edge Function's 150 s. Saving a pull with
 * socialSince adds and updates conversation rows and removes none (server/db.ts writeMeta).
 */
export async function fetchMeta(token: string, accountId?: string, since?: string) {
  const act =
    (accountId && (accountId.startsWith('act_') ? accountId : `act_${accountId}`)) ||
    (await get('me/adaccounts', token, { fields: 'id', limit: '1' })).data?.[0]?.id
  if (!act) throw new Error('This token has no ad account. Set META_AD_ACCOUNT_ID.')

  // Day-by-day campaign numbers, so the Campaigns page can show any date range inside the last 90 days.
  // ponytail: 90 days caps the rows (and Worker subrequests); widen the window if older ranges are needed.
  const day = (n: number) => new Date(Date.now() + 5.5 * 3600e3 - n * 864e5).toISOString().slice(0, 10)
  const [account, campaigns, adsets, ads, pages, daily] = await Promise.all([
    get(act, token, { fields: 'name,account_id,currency' }),
    all(`${act}/campaigns`, token, { fields: `name,objective,effective_status,start_time,${INSIGHTS}` }),
    all(`${act}/adsets`, token, {
      fields: `name,campaign_id,effective_status,daily_budget,lifetime_budget,targeting,destination_type,start_time,end_time,${INSIGHTS}`,
    }),
    all(`${act}/ads`, token, {
      fields: `name,adset_id,campaign_id,effective_status,creative{title,call_to_action_type,object_type,effective_object_story_id,effective_instagram_media_id},${INSIGHTS}`,
    }),
    all('me/accounts', token, { fields: 'name,access_token,instagram_business_account{id,username}' }),
    all(`${act}/insights`, token, {
      level: 'campaign',
      time_increment: '1',
      time_range: JSON.stringify({ since: day(89), until: day(0) }),
      fields: 'campaign_id,spend,impressions,clicks,actions',
    }).catch(() => [] as Row[]),
  ])

  // Lead forms and leads need each Page's own token. One failing Page or form
  // (missing leads_retrieval, not an admin) is reported, not fatal.
  const warnings: string[] = []
  const forms = (
    await Promise.all(
      pages.map((p) =>
        all(`${p.id}/leadgen_forms`, p.access_token, { fields: 'name,leads_count,status' }).then(
          (fs) => fs.map((f): Row => ({ ...f, page: p.name, token: p.access_token })),
          (e) => (warnings.push(String(e.message)), []),
        ),
      ),
    )
  ).flat()
  const leads = (
    await Promise.all(
      forms.map((f) =>
        all(`${f.id}/leads`, f.token, {
          fields: 'created_time,field_data,ad_name,adset_id,adset_name,campaign_name,platform',
        }).then(
          (ls) => ls.map((l): Row => ({ ...l, form: f.name })),
          (e) => (warnings.push(String(e.message)), []),
        ),
      ),
    )
  ).flat()

  // Ad comments sit on the ads' own posts, which the Page feed does not list.
  const adPosts = (k: string) => [...new Set(ads.map((a) => a.creative?.[k]).filter(Boolean) as string[])]
  const social = (
    await Promise.all(
      pages.map((p) => fetchSocial(p, warnings, adPosts('effective_object_story_id'), adPosts('effective_instagram_media_id'), since)),
    )
  ).flat()

  return {
    account,
    campaigns,
    adsets,
    ads,
    daily,
    pages: pages.map((p) => p.name as string),
    forms: forms.map(({ token: _t, ...f }) => f),
    leads,
    social,
    warnings,
    /** Set when social holds only what changed since then (see above). */
    socialSince: since,
  }
}

/** Several objects, 10 requests at a time. One that fails (a deleted ad post) is skipped. */
async function byIds(ids: string[], token: string, fields: string): Promise<Row[]> {
  const out: Row[] = []
  for (let i = 0; i < ids.length; i += 10)
    out.push(...(await Promise.all(ids.slice(i, i + 10).map((id) => get(id, token, { fields }).catch(() => null)))).filter((r): r is Row => !!r))
  return out
}

/** One message in a lead's conversation. me = sent by the Page. */
export type Msg = { me: boolean; text: string; at: string }

/** A person who reached the Page outside a lead form: a DM or a comment. created_time is their first message. */
export type Social = { id: string; name: string; psid?: string; source: string; created_time: string; link: string; post?: string; thread: Msg[] }

// Meta sends a private-use character for stickers, likes and attachments.
const says = (text: string | undefined, attached = false) =>
  (text ?? '').replace(/[\u{E000}-\u{F8FF}\u{F0000}-\u{10FFFF}]/gu, '').trim() ||
  (attached ? 'Sent an attachment' : 'Sent a sticker or reaction')

/**
 * Messenger and Instagram DMs, plus Facebook and Instagram comments, one row per
 * person per source, carrying their whole conversation: every Messenger message
 * both ways, or every comment they left.
 * Comments come from the latest 100 posts / 100 IG media plus every ad's post.
 * ponytail: 100 comments per post; page through comments if a post gets more.
 */
async function fetchSocial(p: Row, warnings: string[], adStories: string[], adMedia: string[], since?: string): Promise<Social[]> {
  const t = p.access_token as string
  const ig = p.instagram_business_account as Row | undefined
  const out: Social[] = []
  const add = (r: Omit<Social, 'created_time'> & { created_time?: string }) =>
    out.push({ ...r, created_time: r.created_time ?? r.thread.reduce((a, m) => (m.at < a ? m.at : a), r.thread[0]?.at ?? '') })
  const safe = (what: string, job: () => Promise<void>) =>
    job().catch((e) => void warnings.push(`${p.name} ${what}: ${e.message}`))

  await Promise.all([
    safe('Messenger', async () => {
      const fields = 'link,updated_time,participants,messages.limit(50){message,from,created_time,attachments.limit(1){name}}'
      // Meta lists the most recently updated chats first: with `since`, stop at the first older one.
      const convs: Row[] = []
      let page = await get(`${p.id}/conversations`, t, { fields, limit: since ? '25' : '100' })
      for (let i = 0; ; i++) {
        const rows = (page.data ?? []) as Row[]
        const fresh = since ? rows.filter((c) => !c.updated_time || new Date(c.updated_time).toISOString() >= since) : rows
        convs.push(...fresh)
        if (fresh.length < rows.length || !page.paging?.next || i >= 39) break
        page = await get(page.paging.next, t)
      }
      await Promise.all(
        convs.map(async (c) => {
          const who = (c.participants?.data as Row[] | undefined)?.find((x) => x.id !== p.id)
          if (!who) return
          // Most chats fit in the first 50; longer ones page through the rest.
          const next = c.messages?.paging?.next as string | undefined
          const ms: Row[] = [...(c.messages?.data ?? []), ...(next ? await all(next, t, { limit: '100' }) : [])]
          add({
            id: c.id,
            name: who.name ?? 'Messenger user',
            psid: who.id,
            source: 'Facebook Messenger',
            link: c.link ? `https://facebook.com${c.link}` : '',
            // Meta lists newest first; oldest first keeps same-second messages in order through the stable sort below.
            thread: ms.reverse().map((m) => ({ me: m.from?.id === p.id, text: says(m.message, !!m.attachments), at: m.created_time })),
          })
        }),
      )
    }),
    ig &&
      safe('Instagram DMs', async () => {
        // Meta serves only the 20 newest messages of an Instagram chat, newest first.
        const fields = 'updated_time,participants,messages.limit(20){message,from,created_time,attachments.limit(1)}'
        for (const c of await all(`${p.id}/conversations`, t, { platform: 'instagram', fields, limit: '10' })) {
          const who = (c.participants?.data as Row[] | undefined)?.find((x) => x.username !== ig.username)
          if (!who) continue
          const ms = ((c.messages?.data ?? []) as Row[]).reverse()
          add({
            id: c.id,
            name: who.username ? `@${who.username}` : 'Instagram user',
            psid: who.id,
            source: 'Instagram DM',
            created_time: ms.length ? undefined : c.updated_time,
            link: '',
            thread: ms.map((m) => ({ me: m.from?.username === ig.username, text: says(m.message, !!m.attachments), at: m.created_time })),
          })
        }
      }),
    safe('Facebook comments', async () => {
      const fields = 'permalink_url,comments.limit(100){from,message,created_time}'
      const feed = ((await get(`${p.id}/feed`, t, { fields, limit: '100' })).data ?? []) as Row[]
      const mine = adStories.filter((id) => id.startsWith(`${p.id}_`) && !feed.some((f) => f.id === id))
      for (const post of [...feed, ...(await byIds(mine, t, fields))])
        for (const c of post.comments?.data ?? [])
          if (c.from?.id !== p.id)
            add({ id: c.from?.id ?? c.id, name: c.from?.name ?? 'Facebook user', source: 'Facebook comment', link: post.permalink_url ?? '', post: post.id, thread: [{ me: false, text: says(c.message), at: c.created_time }] })
    }),
    ig &&
      safe('Instagram comments', async () => {
        const fields = 'permalink,comments.limit(100){username,text,timestamp}'
        const media = ((await get(`${ig.id}/media`, t, { fields, limit: '100' })).data ?? []) as Row[]
        // ponytail: assumes the ads' Instagram media belong to this Page's IG account (one Page here).
        const mine = adMedia.filter((id) => !media.some((m) => m.id === id))
        for (const m of [...media, ...(await byIds(mine, t, fields))])
          for (const c of m.comments?.data ?? [])
            if (c.username !== ig.username)
              add({ id: `ig:${c.username}`, name: `@${c.username}`, source: 'Instagram comment', link: m.permalink ?? '', post: m.id, thread: [{ me: false, text: says(c.text), at: c.timestamp }] })
      }),
  ])

  // One row per person and source: all their messages, oldest first; link and post from the first.
  const people = new Map<string, Social>()
  for (const r of out) {
    const k = `${r.source}|${r.id}`
    const had = people.get(k)
    if (!had) people.set(k, r)
    else {
      had.thread.push(...r.thread)
      if (r.created_time < had.created_time) Object.assign(had, { created_time: r.created_time, link: r.link, post: r.post })
    }
  }
  // Meta's paging can return a chat twice: drop repeated messages.
  const once = (ms: Msg[]) => [...new Map(ms.map((m) => [`${m.at}|${m.me}|${m.text}`, m])).values()]
  return [...people.values()].map((s) => ({ ...s, thread: once(s.thread).sort((a, b) => a.at.localeCompare(b.at)) }))
}

export type MetaData = Awaited<ReturnType<typeof fetchMeta>>

/** A pull that lost a whole source to an error (Messenger "fetch failed") keeps that source's rows from the last pull. */
export function keepLost(next: MetaData, prev?: MetaData | null): MetaData {
  if (!prev || !next.warnings.length) return next
  const have = new Set(next.social.map((s) => s.source))
  const lost = prev.social.filter((s) => !have.has(s.source))
  return lost.length ? { ...next, social: [...next.social, ...lost], warnings: [...next.warnings, `Kept ${lost.length} rows from the previous sync.`] } : next
}
