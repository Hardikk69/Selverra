import { useState } from 'react'
import { SETTINGS_TAB, type Route } from '../components/Shell'
import { Card, PageHead, PeriodChips, type Period } from '../components/ui'
import { purchasesOf } from '../../server/crm.ts'
import { getCollectionSettings } from '../data/crm'
import { DOC, previewSees } from '../data/db'
import { LEADS, inPeriod, periodLabel } from '../data/store'
import { COLLECTIONS } from '../data/types'
import { SESSION } from '../data/auth'
import { inr, num, pct } from '../lib/format'
import { presetLeadFilters } from './Leads'

/** One card per collection: its leads in the period, visits booked, sales and their value. */
export default function Collections({ go }: { go: (r: Route) => void }) {
  const [period, setPeriod] = useState<Period>('month')
  const teamOf = new Map((getCollectionSettings() ?? []).map((c) => [c.name, c.team]))
  const leads = LEADS.filter((l) => previewSees(l) && inPeriod(l, period))
  const names = [...COLLECTIONS, ...(leads.some((l) => l.collection === '—') ? ['—'] : [])]

  const rows = names.map((name) => {
    let visits = 0, won = 0, value = 0, fresh = 0
    const mine = leads.filter((l) => l.collection === name)
    for (const l of mine) {
      const e = DOC.leads[l.id]
      if (l.stage === 'New lead') fresh++
      if (e?.visitAt) visits++
      const ps = purchasesOf(e)
      if (ps.length) won++
      for (const p of ps) value += p.amount
    }
    return { name, team: teamOf.get(name) ?? '', leads: mine.length, fresh, visits, won, value }
  })
  const total = rows.reduce((a, r) => ({ leads: a.leads + r.leads, won: a.won + r.won, value: a.value + r.value }), { leads: 0, won: 0, value: 0 })

  const open = (name: string) => {
    presetLeadFilters({ collection: name })
    go('leads')
  }

  return (
    <>
      <PageHead title="Collections" sub={`${num(total.leads)} leads · ${num(total.won)} sales · ${inr(total.value)} · ${periodLabel(period)}`}>
        <PeriodChips value={period} onChange={setPeriod} />
        {SESSION.user!.role === 'owner' ? (
          <button
            type="button"
            onClick={() => {
              SETTINGS_TAB.tab = 'collections'
              go('settings')
            }}
            className="min-h-10 cursor-pointer rounded-[10px] border border-line bg-surface px-4 text-[13px] font-semibold text-ink"
          >
            Manage collections
          </button>
        ) : null}
      </PageHead>

      {rows.length === 0 ? (
        <Card>
          <p className="m-0 text-center text-sm text-ink-mute">No collections yet. Add them in Settings → Collections.</p>
        </Card>
      ) : null}
      <section aria-label="Collections" className="grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(300px,1fr))]">
        {rows.map((r) => (
          <a
            key={r.name}
            href="#/leads"
            onClick={(e) => {
              e.preventDefault()
              open(r.name)
            }}
            className="group flex flex-col overflow-hidden rounded-[18px] border border-line bg-surface text-ink no-underline transition duration-200 hover:-translate-y-0.5 hover:border-[#D9CFCB] hover:shadow-[0_12px_32px_-12px_rgba(61,28,36,0.22)]"
          >
            <div className="flex flex-col gap-3 p-5 pb-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="m-0 truncate text-[17px] font-semibold tracking-[-0.01em]">{r.name === '—' ? 'No collection' : r.name}</h2>
                {r.team ? <span className="rounded-full bg-well px-2.5 py-1 text-[11px] font-medium text-ink-soft">{r.team}</span> : null}
              </div>
              <div className="flex items-end justify-between gap-3">
                <div>
                  <div className="text-xs text-ink-mute">Leads</div>
                  <div className="text-[34px] leading-none font-bold tracking-[-0.02em] text-plum">{num(r.leads)}</div>
                </div>
                <span className="pb-1 text-[13px] font-medium text-ink-soft">{r.fresh ? `${num(r.fresh)} not called yet` : 'All contacted'}</span>
              </div>
            </div>
            <dl className="m-0 grid grid-cols-3 gap-px border-y border-line-soft bg-line-soft">
              {[
                { label: 'Visits', value: num(r.visits) },
                { label: 'Sales', value: num(r.won), cls: r.won ? 'text-good' : '' },
                { label: 'Sales value', value: r.value ? inr(r.value) : '—', cls: r.value ? 'text-good' : '' },
              ].map((m) => (
                <div key={m.label} className="min-w-0 bg-surface px-5 py-3">
                  <dt className="text-[11px] text-ink-mute">{m.label}</dt>
                  <dd className={`m-0 truncate text-sm font-semibold tabular-nums ${m.cls ?? ''}`}>{m.value}</dd>
                </div>
              ))}
            </dl>
            <div className="mt-auto flex items-center justify-between gap-3 bg-[#FBF9F8] px-5 py-3 text-xs text-ink-mute">
              <span>{r.leads ? `${pct(r.won, r.leads)} bought` : 'No leads in this period'}</span>
              <span className="font-semibold text-ink-soft transition-colors group-hover:text-plum">See leads →</span>
            </div>
          </a>
        ))}
      </section>
    </>
  )
}
