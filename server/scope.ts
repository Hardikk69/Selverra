// Which part of the Meta pull each account may see. The owner sees everything. Every manager gets
// every campaign's leads, but no spend or other numbers; a salesperson gets only leads assigned to them;
// a BDM keeps the campaigns the owner gave them before campaigns stopped being handed out. Shared by the Worker, the Vite dev server and the browser.
import type { MetaData, Social } from './meta.ts'
import type { Saved } from './score.ts'

type Row = Record<string, any>

/** Ad set destinations that open a chat, by the source a lead from them gets. */
export const DEST: Record<string, RegExp> = { 'Instagram DM': /INSTAGRAM_DIRECT|IG_DIRECT/, 'Facebook Messenger': /MESSENGER/ }

/** The Messenger user id in a form lead's inbox_url (business.facebook.com/latest/<psid>?...), if the form opened a chat. */
export const psidOf = (l: Row) =>
  String((l.field_data as Row[] | undefined)?.find((f) => f.name === 'inbox_url')?.values?.[0] ?? '').match(/latest\/(\d+)/)?.[1]

/**
 * Which campaign and ad set a DM or comment came from. The Conversations API carries no
 * ad, so: a comment on an ad's post is that ad's; a DM goes to the click-to-message ad set
 * (Messenger or Instagram Direct destination) that was running when it arrived; when several
 * were, the one launched most recently before it.
 * ponytail: "latest launch wins" is a guess when ad sets overlap, and DMs are dated by their
 * last message; exact per-chat attribution needs the messaging_referrals webhook.
 */
export function attribute(m: MetaData) {
  const campaign = (id?: string) => m.campaigns.find((c) => c.id === id) as Row | undefined
  const named = (s?: Row, ad?: Row) =>
    s
      ? { campaignId: s.campaign_id as string, campaign: campaign(s.campaign_id)?.name as string | undefined, adset: s.name as string, ad: ad?.name as string | undefined }
      : {}
  const byPost = new Map<string, Row>()
  for (const a of m.ads)
    for (const k of ['effective_object_story_id', 'effective_instagram_media_id'])
      if (a.creative?.[k]) byPost.set(a.creative[k], a)

  return (s: Social): { campaignId?: string; campaign?: string; adset?: string; ad?: string } => {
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

/**
 * The pull as this user may see it. `assigned` keeps a lead (by CRM id) whatever its campaign: a lead handed to
 * someone, or to their team, reaches them even from a campaign they were not given.
 */
export function scopeMeta(m: MetaData, user: { role: string; campaigns?: string[] }, assigned: (id: string) => boolean = () => false): MetaData {
  if (user.role === 'owner') return m
  // Campaign names stay so each lead can show where it came from; spend, clicks and daily numbers go.
  if (user.role === 'manager') {
    const bare = ({ insights, ...r }: Row) => r
    return { ...m, campaigns: m.campaigns.map(bare), adsets: m.adsets.map(bare), ads: m.ads.map(bare), daily: [] } as MetaData
  }
  const ids = new Set(user.role === 'bdm' ? (user.campaigns ?? []) : [])
  const campaigns = m.campaigns.filter((c) => ids.has(c.id))
  const names = new Set(campaigns.map((c) => c.name))
  const adsets = m.adsets.filter((s) => ids.has(s.campaign_id))
  const setIds = new Set(adsets.map((s) => s.id))
  const ads = m.ads.filter((a) => ids.has(a.campaign_id))
  // A BDM works HNI leads from any campaign: every lead goes on to scopeCrm (server/crm.ts), which keeps
  // their own and the HNI ones. Campaign numbers stay limited to their assigned campaigns.
  const daily = (m.daily ?? []).filter((d) => ids.has(d.campaign_id))
  if (user.role === 'bdm') return { ...m, campaigns, adsets, ads, daily }
  const leads = m.leads.filter((l) => setIds.has(l.adset_id) || names.has(l.campaign_name) || assigned(l.id))
  // A chat folded into a visible form lead comes along with it, whatever its own guess says.
  const psids = new Set(leads.map(psidOf).filter(Boolean))
  const from = attribute(m)
  const social = m.social.filter((s) => (s.psid && psids.has(s.psid)) || ids.has(from(s).campaignId ?? '') || assigned(`${s.source}|${s.id}`))
  const formNames = new Set(leads.map((l) => l.form))
  return {
    ...m,
    campaigns,
    adsets,
    ads,
    daily,
    forms: m.forms.filter((f) => formNames.has(f.name)),
    leads,
    social,
  }
}

/** Saved AI scores for the leads in this (already scoped) pull only. */
export function scopeScores(saved: Saved, m: MetaData): Saved {
  const keep = new Set([...m.leads.map((l) => l.id as string), ...m.social.map((s) => `${s.source}|${s.id}`)])
  return Object.fromEntries(Object.entries(saved).filter(([id]) => keep.has(id)))
}
