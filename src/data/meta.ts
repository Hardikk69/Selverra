// Pulls live Meta data from /api/meta (see server/meta.ts) and writes it into the
// arrays in store.ts, so every screen reads real campaigns, ad sets, ads and leads.
// Must finish before App is imported: some pages derive lookups at module load.
// CRM-only data (stages moved, reps, tasks, visits, team) has no Meta source and stays empty.
import type { MetaData, Social } from '../../server/meta'
import { inr } from '../lib/format'
import { AD_SETS, CAMPAIGNS, LEADS, SYNC, leadBase as base } from './store'
import { COLLECTIONS, SOURCES, type Ad, type AdSet, type Campaign, type Lead } from './types'

type Row = Record<string, any>

const OBJECTIVE: Record<string, Campaign['objective']> = {
  OUTCOME_LEADS: 'Leads',
  LEAD_GENERATION: 'Leads',
  MESSAGES: 'Messages',
  OUTCOME_TRAFFIC: 'Traffic',
  LINK_CLICKS: 'Traffic',
  OUTCOME_APP_PROMOTION: 'Traffic',
  APP_INSTALLS: 'Traffic',
  OUTCOME_AWARENESS: 'Awareness',
  BRAND_AWARENESS: 'Awareness',
  REACH: 'Awareness',
  OUTCOME_ENGAGEMENT: 'Engagement',
  POST_ENGAGEMENT: 'Engagement',
  VIDEO_VIEWS: 'Engagement',
  PAGE_LIKES: 'Engagement',
  OUTCOME_SALES: 'Sales',
  CONVERSIONS: 'Sales',
  PRODUCT_CATALOG_SALES: 'Sales',
}

/** This month's numbers from an object's inline insights. Leads = form leads, else chats started. */
const stats = (r: Row) => {
  const i: Row = r.insights?.data?.[0] ?? {}
  const act = (t: string) => Number(i.actions?.find((a: Row) => a.action_type === t)?.value ?? 0)
  return {
    spend: Number(i.spend ?? 0),
    impressions: Number(i.impressions ?? 0),
    clicks: Number(i.clicks ?? 0),
    ctr: Number(i.ctr ?? 0),
    leads: act('lead') || act('onsite_conversion.messaging_conversation_started_7d'),
  }
}

const running = (r: Row) => r.effective_status === 'ACTIVE'
const time = (d: Date) => d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })
/** The collection named in any of these (form, campaign, ad set, ad, message). */
export const collectionIn = (...texts: (string | undefined)[]) => {
  const text = texts.join(' ').toLowerCase()
  return COLLECTIONS.find((c) => text.includes(c.toLowerCase())) ?? '—'
}
/** Ad set destinations that open a chat, by the source a lead from them gets. */
const DEST: Record<string, RegExp> = { 'Instagram DM': /INSTAGRAM_DIRECT|IG_DIRECT/, 'Facebook Messenger': /MESSENGER/ }
const words = (s?: string) => (s ? s[0] + s.slice(1).toLowerCase().replace(/_/g, ' ') : '')

/** Form fields shown as contact details rather than as answers. */
const CONTACT_FIELDS = ['full_name', 'first_name', 'last_name', 'phone_number', 'phone', 'email', 'work_email']

/**
 * Which campaign and ad set a DM or comment came from. The Conversations API carries no
 * ad, so: a comment on an ad's post is that ad's; a DM goes to the click-to-message ad set
 * (Messenger or Instagram Direct destination) that was running when it arrived; when several
 * were, the one launched most recently before it.
 * ponytail: "latest launch wins" is a guess when ad sets overlap, and DMs are dated by their
 * last message; exact per-chat attribution needs the messaging_referrals webhook.
 */
function attribute(m: MetaData) {
  const campaign = (id?: string) => m.campaigns.find((c) => c.id === id)?.name as string | undefined
  const named = (s?: Row, ad?: Row) =>
    s ? { campaign: campaign(s.campaign_id), adset: s.name as string, ad: ad?.name as string | undefined } : {}
  const byPost = new Map<string, Row>()
  for (const a of m.ads)
    for (const k of ['effective_object_story_id', 'effective_instagram_media_id'])
      if (a.creative?.[k]) byPost.set(a.creative[k], a)

  return (s: Social) => {
    if (s.post) {
      const ad = byPost.get(s.post)
      return named(ad && m.adsets.find((x) => x.id === ad.adset_id), ad)
    }
    const want = DEST[s.source]
    if (!want) return {}
    const t = new Date(s.created_time)
    const at = (x: Row) => new Date(x.start_time ?? 0).getTime()
    const fits = m.adsets.filter(
      (x) => want.test(String(x.destination_type ?? '')) && at(x) <= +t && (!x.end_time || new Date(x.end_time) >= t),
    )
    return named(fits.sort((a, b) => at(b) - at(a))[0])
  }
}

/** A DM or comment as a lead: no phone yet, the conversation is what they said. */
const toSocialLead = (s: Social, from: { campaign?: string; adset?: string; ad?: string }): Lead => ({
  ...base(s.created_time),
  id: `${s.source}|${s.id}`,
  name: s.name,
  metaName: s.name,
  phone: 'No phone',
  email: '',
  source: s.source,
  campaign: from.campaign ?? 'No campaign',
  adset: from.adset ?? '—',
  // The ad's own collection first, then what the person wrote, then the Page's replies
  // (its auto-replies name collections in every chat).
  collection: [
    collectionIn(from.campaign, from.adset, from.ad),
    collectionIn(...s.thread.filter((m) => !m.me).map((m) => m.text)),
    collectionIn(...s.thread.filter((m) => m.me).map((m) => m.text)),
  ].find((c) => c !== '—') ?? '—',
  answers: s.link ? [['Link', s.link]] : [],
  thread: s.thread,
})

/** The Messenger user id in a form lead's inbox_url (business.facebook.com/latest/<psid>?...), if the form opened a chat. */
const psidOf = (l: Row) =>
  String((l.field_data as Row[] | undefined)?.find((f) => f.name === 'inbox_url')?.values?.[0] ?? '').match(/latest\/(\d+)/)?.[1]

/** A form lead. chat = their Messenger conversation, which carries their Meta profile name. */
function toLead(l: Row, adsets: Row[], chat?: Social): Lead {
  const field = (...names: string[]) =>
    (l.field_data as Row[] | undefined)?.find((f) => names.includes(f.name))?.values?.[0] ?? ''
  // Lead ads that run in Instagram Direct report platform "fb"; their ad set's destination shows they are Instagram form leads.
  const dest = String(adsets.find((x) => x.id === l.adset_id)?.destination_type ?? '')
  return {
    ...base(l.created_time),
    id: l.id,
    // Some forms ask no name (Diwali Appointment): fall back to email, then phone.
    name:
      field('full_name') ||
      `${field('first_name')} ${field('last_name')}`.trim() ||
      chat?.name ||
      field('email', 'work_email') ||
      field('phone_number', 'phone') ||
      'No name',
    metaName: chat?.name ?? '',
    phone: field('phone_number', 'phone') || 'No phone',
    email: field('email'),
    source: l.platform === 'ig' || DEST['Instagram DM'].test(dest) ? SOURCES[0] : SOURCES[1],
    campaign: l.campaign_name ?? 'No campaign',
    adset: l.adset_name ?? '—',
    collection: collectionIn(l.form, l.campaign_name, l.adset_name, l.ad_name),
    answers: [
      ['Form', l.form] as [string, string],
      ...(l.ad_name ? [['Ad', l.ad_name] as [string, string]] : []),
      ...((l.field_data ?? []) as Row[])
        .filter((f) => !CONTACT_FIELDS.includes(f.name) && f.values?.some(Boolean))
        .map((f): [string, string] => [words(f.name.toUpperCase()), f.values.filter(Boolean).join(', ')]),
    ],
    thread: chat?.thread ?? [],
  }
}

function toAdSet(s: Row, ads: Row[]): AdSet {
  const t: Row = s.targeting ?? {}
  const g: Row = t.geo_locations ?? {}
  const geo = [...(g.cities ?? []), ...(g.regions ?? [])].map((x: Row) => x.name).concat(g.countries ?? [])
  const mine = ads.filter((a) => a.adset_id === s.id)
  const st = stats(s)
  return {
    id: s.id,
    campaignId: s.campaign_id,
    name: s.name,
    audience: [`Age ${t.age_min ?? 18}–${t.age_max ?? 65}`, geo.join(', ')].filter(Boolean).join(', '),
    // Budgets come in the account currency's minor unit (paise).
    budget: s.daily_budget
      ? `${inr(s.daily_budget / 100)}/day`
      : s.lifetime_budget
        ? `${inr(s.lifetime_budget / 100)} total`
        : 'Campaign budget',
    adsLine: `${mine.filter(running).length} of ${mine.length} ads running`,
    spend: st.spend,
    ctr: st.ctr,
    leads: st.leads,
    visits: 0,
    won: 0,
    ads: mine.map((a): Ad => {
      const as = stats(a)
      const type = a.creative?.object_type
      return {
        name: a.name,
        format: type === 'VIDEO' ? 'Video' : 'Image',
        headline: a.creative?.title ?? '',
        cta: words(a.creative?.call_to_action_type) || '—',
        status: running(a) ? 'Active' : 'Paused',
        spend: as.spend,
        impressions: as.impressions,
        ctr: as.ctr,
        leads: as.leads,
      }
    }),
  }
}

function toCampaign(c: Row, adsets: Row[], ads: Row[]): Campaign {
  const objective = OBJECTIVE[c.objective] ?? 'Traffic'
  const st = stats(c)
  const mine = ads.filter((a) => a.campaign_id === c.id)
  const lead = st.leads > 0 || objective === 'Leads' || objective === 'Messages'
  return {
    id: c.id,
    name: c.name,
    objective,
    status: running(c) ? 'Active' : 'Paused',
    desc: c.start_time ? `Started ${new Date(c.start_time).toLocaleDateString('en-IN', { dateStyle: 'medium' })}` : '',
    adsets: adsets.filter((s) => s.campaign_id === c.id).length,
    adsRunning: mine.filter(running).length,
    adsTotal: mine.length,
    spend: st.spend,
    impressions: st.impressions,
    clicks: st.clicks,
    leads: lead ? st.leads : null,
    // Visits, purchases and sales value live in the CRM, which has no backend yet.
    visits: lead ? 0 : null,
    won: lead ? 0 : null,
    value: null,
  }
}

const fill = <T,>(target: T[], rows: T[]) => void target.splice(0, target.length, ...rows)

export async function loadMeta() {
  const res = await fetch('/api/meta')
  // A static host answers an unknown path with index.html and 200: that is no API, not "no data".
  const body = await res.json().catch(() => ({ error: `/api/meta is not served here (HTTP ${res.status}, not JSON)` }))
  if (!res.ok || body.error || !Array.isArray(body.ads)) throw new Error(body.error ?? `HTTP ${res.status}`)
  const m = body as MetaData

  const from = attribute(m)
  // A form lead whose form opened a Messenger chat is one person: fold the chat into it.
  const chats = new Map(m.social.filter((s) => s.psid).map((s) => [s.psid, s]))
  const folded = new Set<Social>()
  const forms = m.leads.map((l) => {
    const chat = chats.get(psidOf(l))
    if (chat) folded.add(chat)
    return toLead(l, m.adsets, chat)
  })
  fill(
    LEADS,
    [...forms, ...m.social.filter((s) => !folded.has(s)).map((s) => toSocialLead(s, from(s)))].sort((a, b) =>
      b.created.localeCompare(a.created),
    ),
  )
  fill(CAMPAIGNS, m.campaigns.map((c) => toCampaign(c, m.adsets, m.ads)))
  fill(AD_SETS, m.adsets.map((s) => toAdSet(s, m.ads)))

  const now = new Date()
  Object.assign(SYNC, {
    live: true,
    warnings: m.warnings,
    lastSync: `Today, ${time(now)}`,
    nextSync: 'within 10 minutes',
    account: `${m.account.name} · act_${m.account.account_id}`,
    pages: m.pages,
    forms: m.forms.map((f: Row) => ({
      name: f.name,
      page: f.page,
      leads: f.leads_count ?? m.leads.filter((l) => l.form === f.name).length,
      mapped: collectionIn(f.name) !== '—',
    })),
    history: [
      {
        at: `Today, ${time(now)}`,
        pulled: LEADS.length,
        status: m.warnings.length ? ('warn' as const) : ('ok' as const),
        note: m.warnings.length
          ? `${LEADS.length} leads · ${m.warnings.join(' · ')}`
          : `${LEADS.length} leads · ${CAMPAIGNS.length} campaigns`,
      },
    ],
  })
}
