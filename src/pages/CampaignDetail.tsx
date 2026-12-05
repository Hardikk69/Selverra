import { useMemo, useState } from 'react'
import type { Route } from '../components/Shell'
import { IconBack } from '../components/icons'
import { Card, Pill, Segmented, StatusPill } from '../components/ui'
import { SCORES, useScores } from '../data/score'
import { AD_FORMAT_COLOR, AD_SETS, CAMPAIGNS, LEADS, OPEN_CAMPAIGN } from '../data/store'
import { inr, num, pct } from '../lib/format'
import { presetLeadFilters } from './Leads'

/** Cost per unit, or a dash when there are no units. */
const per = (spend: number, n: number | null) => (n ? inr(spend / n) : '—')

export default function CampaignDetail({ go }: { go: (r: Route) => void }) {
  useScores()
  const c = CAMPAIGNS.find((x) => x.id === OPEN_CAMPAIGN.id) ?? CAMPAIGNS[0]
  const sets = AD_SETS.filter((s) => s.campaignId === c?.id)
  const [view, setView] = useState<'sets' | 'gallery'>('sets')
  const [open, setOpen] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(sets.map((s, i) => [s.id, i < 2])),
  )
  const creativeCards = useMemo(() => {
    if (!c) return []
    return sets.flatMap((s) => {
      const setLeads = LEADS.filter((l) => l.campaign === c.name && l.adset === s.name)
      const scored = setLeads.filter((l) => SCORES[l.id])
      const genuinePct = scored.length
        ? Math.round((scored.filter((l) => SCORES[l.id]?.label === 'Genuine').length / scored.length) * 100)
        : null
      const visits = setLeads.filter((l) => l.stage === 'Visit scheduled').length
      const won = setLeads.filter((l) => l.stage === 'Purchased').length
      return s.ads.map((a) => ({ ad: a, setName: s.name, genuinePct, visits, won }))
    })
  }, [c, sets])
  if (!c) return <p className="m-0 text-sm text-ink-soft">No campaigns in this ad account.</p>

  const KPIS = [
    ['Spend', inr(c.spend)],
    ['Impressions', num(c.impressions)],
    ['Clicks', num(c.clicks)],
    ['CTR', c.impressions ? pct(c.clicks, c.impressions) : '—'],
    ['Leads', c.leads === null ? '—' : num(c.leads)],
    ['Cost per lead', per(c.spend, c.leads)],
    ['Visits scheduled', c.visits === null ? '—' : num(c.visits)],
    ['Cost per visit', per(c.spend, c.visits)],
    ['Purchased', c.won === null ? '—' : num(c.won)],
    ['Sales value', c.value ? inr(c.value) : '—'],
  ]
  const leads = LEADS.filter((l) => l.campaign === c.name)
  const bySource = [...new Set(leads.map((l) => l.source))].map(
    (s) => `${s} ${leads.filter((l) => l.source === s).length}`,
  )
  const ads = sets.flatMap((s) => s.ads)

  return (
    <>
      <a
        href="#/campaigns"
        onClick={(e) => {
          e.preventDefault()
          go('campaigns')
        }}
        className="inline-flex min-h-8 items-center gap-1.5 text-[13px] font-semibold no-underline"
      >
        <IconBack />
        All campaigns
      </a>

      <Card className="flex flex-col gap-3.5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="m-0 text-2xl font-bold">{c.name}</h1>
              <StatusPill active={c.status === 'Active'} />
              <span className="rounded-md bg-[#F3F0EE] px-2 py-[3px] text-xs font-medium text-[#3F3A36]">
                {c.objective}
              </span>
            </div>
            <p className="m-0 text-sm text-ink-soft">{c.desc}</p>
          </div>
          <a
            href="#/leads"
            onClick={(e) => {
              e.preventDefault()
              presetLeadFilters({ campaign: c.name })
              go('leads')
            }}
            className="inline-flex min-h-11 items-center rounded-[10px] bg-rail px-4 text-sm font-semibold text-white no-underline"
          >
            See this campaign's {num(c.leads ?? 0)} leads
          </a>
        </div>

        <dl className="m-0 grid gap-2.5 border-t border-line-soft pt-3.5 [grid-template-columns:repeat(auto-fit,minmax(110px,1fr))]">
          {KPIS.map(([label, value]) => (
            <div key={label}>
              <dt className="mb-[3px] text-xs text-ink-mute">{label}</dt>
              <dd className="m-0 text-lg font-bold">{value}</dd>
            </div>
          ))}
        </dl>

        {bySource.length ? (
          <p className="m-0 text-[13px] text-ink-soft">Leads by source: {bySource.join(' · ')}</p>
        ) : null}
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="m-0 text-lg font-semibold">Ad sets and ads</h2>
          <span className="text-[13px] text-ink-mute">
            {sets.length} ad sets · {ads.filter((a) => a.status === 'Active').length} of {ads.length} ads running
          </span>
        </div>
        <Segmented
          label="Campaign view"
          value={view}
          onChange={setView}
          options={[
            { id: 'sets', label: 'Ad sets' },
            { id: 'gallery', label: 'Creative ROI gallery' },
          ]}
        />
      </div>

      {view === 'gallery' ? (
        <div className="grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(280px,1fr))]">
          {creativeCards.map(({ ad: a, setName, genuinePct, visits, won }, i) => (
            <Card key={`${setName}-${a.name}-${i}`} className="flex flex-col gap-3">
              <div
                className="flex h-28 flex-col justify-between rounded-xl p-3 text-white"
                style={{ background: AD_FORMAT_COLOR[a.format] }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="rounded bg-black/25 px-2 py-0.5 text-[11px] font-bold">{a.format}</span>
                  <StatusPill active={a.status === 'Active'} />
                </div>
                <span className="line-clamp-2 text-xs font-medium opacity-95">
                  {a.headline || a.name}
                </span>
              </div>
              <div className="flex flex-col gap-0.5">
                <span className="text-sm font-semibold text-ink">{a.name}</span>
                <span className="text-xs text-ink-mute">
                  {setName} · CTA: {a.cta}
                </span>
              </div>
              <dl className="m-0 grid grid-cols-3 gap-2 border-t border-line-soft pt-2.5 text-xs">
                <div>
                  <dt className="text-ink-mute">Spend</dt>
                  <dd className="m-0 font-semibold">{inr(a.spend)}</dd>
                </div>
                <div>
                  <dt className="text-ink-mute">Leads</dt>
                  <dd className="m-0 font-semibold text-plum">{num(a.leads)}</dd>
                </div>
                <div>
                  <dt className="text-ink-mute">Cost/lead</dt>
                  <dd className="m-0 font-semibold">{per(a.spend, a.leads)}</dd>
                </div>
                <div>
                  <dt className="text-ink-mute">Genuine %</dt>
                  <dd className="m-0 font-semibold text-good">{genuinePct === null ? '—' : `${genuinePct}%`}</dd>
                </div>
                <div>
                  <dt className="text-ink-mute">Visits</dt>
                  <dd className="m-0 font-semibold">{visits}</dd>
                </div>
                <div>
                  <dt className="text-ink-mute">Purchased</dt>
                  <dd className="m-0 font-semibold text-good">{won}</dd>
                </div>
              </dl>
            </Card>
          ))}
        </div>
      ) : null}

      {view === 'sets' ? sets.map((s) => {
        const isOpen = !!open[s.id]
        const metrics = [
          ['Spend', inr(s.spend)],
          ['CTR', s.ctr.toFixed(2) + '%'],
          ['Leads', num(s.leads)],
          ['Cost/lead', per(s.spend, s.leads)],
          ['Visits', num(s.visits)],
          ['Cost/visit', per(s.spend, s.visits)],
          ['Purchased', num(s.won)],
        ]
        return (
          <section key={s.id} className="overflow-hidden rounded-[14px] border border-line bg-surface">
            <button
              type="button"
              aria-expanded={isOpen}
              onClick={() => setOpen((o) => ({ ...o, [s.id]: !isOpen }))}
              className="flex w-full cursor-pointer flex-wrap items-center gap-x-5 gap-y-3 border-0 bg-surface px-5 py-4 text-left text-ink"
            >
              <span aria-hidden="true" className="w-3.5 text-sm text-ink-mute">
                {isOpen ? '▾' : '▸'}
              </span>
              <span className="flex min-w-0 flex-[1_1_300px] flex-col gap-[3px]">
                <span className="text-[15px] font-semibold">{s.name}</span>
                <span className="text-[13px] text-ink-mute">
                  {s.audience} · {s.budget} · {s.adsLine}
                </span>
              </span>
              <span className="flex flex-wrap gap-[18px] text-[13px]">
                {metrics.map(([label, value]) => (
                  <span key={label} className="flex min-w-16 flex-col gap-0.5">
                    <span className="text-[11px] text-ink-mute">{label}</span>
                    <span className="font-semibold">{value}</span>
                  </span>
                ))}
              </span>
            </button>

            {isOpen ? (
              <div className="overflow-x-auto border-t border-line-soft">
                <table className="w-full min-w-[900px] border-collapse text-[13px]">
                  <thead>
                    <tr className="bg-[#FAF8F7] text-left text-ink-mute">
                      <th scope="col" className="py-2.5 pr-3 pl-5 font-medium">Ad</th>
                      <th scope="col" className="px-3 py-2.5 font-medium">Status</th>
                      <th scope="col" className="px-3 py-2.5 text-right font-medium">Spend</th>
                      <th scope="col" className="px-3 py-2.5 text-right font-medium">Impressions</th>
                      <th scope="col" className="px-3 py-2.5 text-right font-medium">CTR</th>
                      <th scope="col" className="px-3 py-2.5 text-right font-medium">Leads</th>
                      <th scope="col" className="py-2.5 pr-5 pl-3 text-right font-medium">
                        Cost per lead
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {s.ads.map((a, i) => (
                      <tr key={i} className="border-t border-line-soft">
                        <td className="py-3 pr-3 pl-5">
                          <div className="flex items-center gap-3">
                            <div
                              role="img"
                              aria-label={`${a.format} thumbnail placeholder`}
                              className="box-border flex h-[52px] w-[52px] shrink-0 items-end rounded-lg px-1.5 py-1 text-[10px] font-bold text-white"
                              style={{ background: AD_FORMAT_COLOR[a.format] }}
                            >
                              {a.format}
                            </div>
                            <div className="flex min-w-0 flex-col gap-0.5">
                              <span className="font-semibold">{a.name}</span>
                              <span className="text-ink-mute">
                                “{a.headline}” · button: {a.cta}
                              </span>
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-3">
                          <Pill
                            tone={
                              a.status === 'Active'
                                ? 'bg-[#DCF5E3] text-good'
                                : 'bg-[#EFEEED] text-[#52504D]'
                            }
                          >
                            {a.status}
                          </Pill>
                        </td>
                        <td className="px-3 py-3 text-right">{inr(a.spend)}</td>
                        <td className="px-3 py-3 text-right">{num(a.impressions)}</td>
                        <td className="px-3 py-3 text-right">{a.ctr.toFixed(2)}%</td>
                        <td className="px-3 py-3 text-right font-semibold text-plum">{num(a.leads)}</td>
                        <td className="py-3 pr-5 pl-3 text-right">{per(a.spend, a.leads)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </section>
        )
      }) : null}
    </>
  )
}
