import { useState } from 'react'
import type { Route } from '../components/Shell'
import { Card, PageHead, PeriodChips, Segmented, type Period } from '../components/ui'
import { CAMPAIGNS, DAILY, OPEN_CAMPAIGN, SYNC, campaignIn, periodLabel } from '../data/store'
import type { Campaign } from '../data/types'
import { inr, num, pct } from '../lib/format'

type Tab = 'active' | 'paused' | 'all'
type Kind = 'all' | 'leads' | 'awareness'

const isLeadCampaign = (c: Campaign) => c.leads !== null

export default function Campaigns({ go }: { go: (r: Route) => void }) {
  const [tab, setTab] = useState<Tab>('active')
  const [kind, setKind] = useState<Kind>('all')
  const [period, setPeriod] = useState<Period>('month')

  const rows = CAMPAIGNS.map((c) => campaignIn(c, period)).filter(
    (c) =>
      (tab === 'all' || (tab === 'active' ? c.status === 'Active' : c.status === 'Paused')) &&
      (kind === 'all' || (kind === 'leads' ? isLeadCampaign(c) : !isLeadCampaign(c))),
  )

  const leadRows = rows.filter(isLeadCampaign)
  const sum = (k: keyof Campaign, list: Campaign[]) =>
    list.reduce((a, c) => a + ((c[k] as number | null) ?? 0), 0)

  const leadSpend = sum('spend', leadRows)
  const leads = sum('leads', leadRows)
  const visits = sum('visits', leadRows)
  const value = sum('value', leadRows)

  const totals = [
    { label: 'Ad spend', value: inr(sum('spend', rows)), note: DAILY.length || period === 'month' ? `${periodLabel(period)} · ${rows.length} campaigns` : 'this month (sync again for other dates)' },
    { label: 'Leads from ads', value: num(leads), note: `from ${leadRows.length} lead campaigns` },
    { label: 'Cost per lead', value: leads ? inr(leadSpend / leads) : '—', note: 'lead campaigns only' },
    { label: 'Visits scheduled', value: num(visits), note: 'from ad leads' },
    { label: 'Cost per visit', value: visits ? inr(leadSpend / visits) : '—', note: 'lead campaigns only' },
    { label: 'Purchased', value: num(sum('won', leadRows)), note: 'leads moved to Purchased' },
    {
      label: 'Sales value',
      value: inr(value),
      note: leadSpend ? `${(value / leadSpend).toFixed(1)}× the lead-campaign spend` : '',
    },
  ]

  const active = CAMPAIGNS.filter((c) => c.status === 'Active').length

  return (
    <>
      <PageHead title="Campaigns" sub={SYNC.live ? `Live from Meta · last sync ${SYNC.lastSync}` : 'Not connected to Meta'}>
        <PeriodChips value={period} onChange={setPeriod} />
      </PageHead>

      <section
        aria-label="Totals"
        className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(160px,1fr))]"
      >
        {totals.map((t) => (
          <div key={t.label} className="flex flex-col gap-1 rounded-[14px] border border-line bg-surface p-4">
            <span className="text-xs font-medium text-ink-mute">{t.label}</span>
            <span className="text-2xl font-bold tracking-[-0.01em]">{t.value}</span>
            <span className="text-xs text-ink-mute">{t.note}</span>
          </div>
        ))}
      </section>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented
          label="Campaign status"
          value={tab}
          onChange={setTab}
          options={[
            { id: 'active', label: `Running (${active})` },
            { id: 'paused', label: `Paused (${CAMPAIGNS.length - active})` },
            { id: 'all', label: `All (${CAMPAIGNS.length})` },
          ]}
        />
        <Segmented
          label="Campaign type"
          value={kind}
          onChange={setKind}
          options={[
            { id: 'all', label: 'All types' },
            { id: 'leads', label: 'Bring leads' },
            { id: 'awareness', label: 'Awareness only' },
          ]}
        />
      </div>

      {rows.length === 0 ? (
        <Card>
          <p className="m-0 text-center text-sm text-ink-mute">
            {SYNC.live ? 'No campaigns match.' : 'Connect Meta in .env to see campaigns.'}
          </p>
        </Card>
      ) : null}
      <section aria-label="Campaigns" className="grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(340px,1fr))]">
        {rows.map((c) => {
          const lead = isLeadCampaign(c)
          const on = c.status === 'Active'
          // Hero number: what the campaign is for. Leads for lead campaigns, reach for awareness.
          const hero = lead
            ? { label: 'Leads', value: num(c.leads!), note: c.leads ? `${inr(c.spend / c.leads)} per lead` : 'No leads yet' }
            : { label: 'Impressions', value: num(c.impressions), note: `${pct(c.clicks, c.impressions)} click rate` }
          const stats: { label: string; value: string; cls?: string }[] = lead
            ? [
                { label: 'Spend', value: inr(c.spend) },
                { label: 'Visits', value: num(c.visits!) },
                { label: 'Purchased', value: num(c.won!), cls: c.won ? 'text-good' : '' },
                { label: 'Clicks', value: num(c.clicks) },
                { label: 'CTR', value: pct(c.clicks, c.impressions) },
                { label: 'Sales value', value: c.value ? inr(c.value) : '—', cls: c.value ? 'text-good' : '' },
              ]
            : [
                { label: 'Spend', value: inr(c.spend) },
                { label: 'Clicks', value: num(c.clicks) },
                { label: 'Cost per click', value: c.clicks ? inr(c.spend / c.clicks) : '—' },
              ]
          return (
            <a
              key={c.id}
              href="#/campaign"
              onClick={(e) => {
                e.preventDefault()
                OPEN_CAMPAIGN.id = c.id
                go('campaign')
              }}
              className="group flex flex-col overflow-hidden rounded-[18px] border border-line bg-surface text-ink no-underline transition duration-200 hover:-translate-y-0.5 hover:border-[#D9CFCB] hover:shadow-[0_12px_32px_-12px_rgba(61,28,36,0.22)]"
            >
              <div className="flex flex-col gap-3 p-5 pb-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-[11px] font-semibold tracking-[0.08em] text-ink-mute uppercase">
                    <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${on ? 'bg-good' : 'bg-[#B9AEB0]'}`} />
                    {on ? 'Running' : 'Paused'}
                    <span className="text-line">/</span>
                    {lead ? 'Bring leads' : 'Awareness'}
                  </span>
                  <span className="rounded-full bg-well px-2.5 py-1 text-[11px] font-medium text-ink-soft">{c.objective}</span>
                </div>
                <div className="min-w-0">
                  <h2 className="m-0 line-clamp-2 text-[17px] leading-snug font-semibold tracking-[-0.01em]">{c.name}</h2>
                  <p className="mt-1 mb-0 truncate text-[13px] text-ink-mute">{c.desc}</p>
                </div>
                <div className="flex items-end justify-between gap-3 pt-1">
                  <div>
                    <div className="text-xs text-ink-mute">{hero.label}</div>
                    <div className={`text-[34px] leading-none font-bold tracking-[-0.02em] ${lead ? 'text-plum' : 'text-ink'}`}>{hero.value}</div>
                  </div>
                  <span className="pb-1 text-[13px] font-medium text-ink-soft">{hero.note}</span>
                </div>
              </div>

              <dl className="m-0 grid grid-cols-3 gap-px border-y border-line-soft bg-line-soft">
                {stats.map((m) => (
                  <div key={m.label} className="min-w-0 bg-surface px-5 py-3">
                    <dt className="text-[11px] text-ink-mute">{m.label}</dt>
                    <dd className={`m-0 truncate text-sm font-semibold tabular-nums ${m.cls ?? ''}`}>{m.value}</dd>
                  </div>
                ))}
              </dl>

              <div className="mt-auto flex items-center justify-between gap-3 bg-[#FBF9F8] px-5 py-3 text-xs text-ink-mute">
                <span>
                  {c.adsets} ad {c.adsets === 1 ? 'set' : 'sets'} · {c.adsRunning} of {c.adsTotal} ads running
                </span>
                <span className="font-semibold text-ink-soft transition-colors group-hover:text-plum">View details →</span>
              </div>
            </a>
          )
        })}
      </section>
    </>
  )
}
