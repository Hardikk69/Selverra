// Owner and manager reports: where leads drop off, how many come in, what each campaign
// earns back, and how each salesperson is doing.
import { useMemo, useState } from 'react'
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { Route } from '../components/Shell'
import { Card, CardHead, PageHead, PeriodChips, Segmented, type Period } from '../components/ui'
import { can, DOC, purchasesOf, useCrm } from '../data/db'
import { CAMPAIGNS, LEADS, SALESPEOPLE, TASKS, dayIso, inPeriod, managerOf } from '../data/store'

// Checked with the dataviz validator against white: lightness, chroma, colour-blind separation, contrast.
const SPEND = '#2F78C4'
const REVENUE = '#B4536A'
const INK = '#6B6460'
const GRID = '#EDE8E5'
const AXIS = { fontSize: 11, fill: INK }

const inr = (n: number) =>
  n >= 1e7 ? `₹${(n / 1e7).toFixed(1)} Cr` : n >= 1e5 ? `₹${(n / 1e5).toFixed(1)} L` : `₹${Math.round(n).toLocaleString('en-IN')}`
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '—')
const median = (xs: number[]) => {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  return s[Math.floor(s.length / 2)]
}
const mins = (m: number | null) => (m === null ? '—' : m < 60 ? `${Math.round(m)} min` : m < 1440 ? `${(m / 60).toFixed(1)} h` : `${(m / 1440).toFixed(1)} days`)

export default function Reports({ go: _go }: { go: (r: Route) => void }) {
  const v = useCrm()
  const [period, setPeriod] = useState<Period>('month')
  const [by, setBy] = useState<'day' | 'week'>('day')

  const leads = useMemo(() => LEADS.filter((l) => inPeriod(l, period)), [v, period])

  // Funnel: how far each lead got. Later steps count leads that skipped earlier ones (a walk-in who buys).
  const funnel = useMemo(() => {
    const got = (f: (e: (typeof DOC.leads)[string] | undefined, stage: string) => boolean) =>
      leads.filter((l) => f(DOC.leads[l.id], l.stage)).length
    const steps = [
      { step: 'Leads', n: leads.length },
      { step: 'Contacted', n: got((e, s) => !!e?.contactedAt || s !== 'New lead') },
      { step: 'Visit booked', n: got((e, s) => !!e?.visitAt || s === 'Visit scheduled' || s === 'Purchased') },
      { step: 'Came to store', n: got((e) => !!e?.visit?.arrived) },
      { step: 'Bought', n: got((e) => purchasesOf(e).length > 0) },
    ]
    return steps.map((s, i) => ({ ...s, drop: i ? pct(steps[i - 1].n - s.n, steps[i - 1].n) : '' }))
  }, [leads, v])

  // Lead volume: the last 30 days, or the last 12 weeks.
  const volume = useMemo(() => {
    const n = by === 'day' ? 30 : 12
    const step = by === 'day' ? 1 : 7
    const buckets = Array.from({ length: n }, (_, i) => {
      const from = dayIso(-(n - i) * step + 1)
      return { from, label: new Date(from + 'T00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }), leads: 0 }
    })
    for (const l of LEADS) {
      const d = new Date(l.created).toLocaleDateString('en-CA')
      for (let i = buckets.length - 1; i >= 0; i--)
        if (d >= buckets[i].from) {
          if (i === buckets.length - 1 || d < buckets[i + 1].from) buckets[i].leads++
          break
        }
    }
    return buckets
  }, [v, by])

  const money = useMemo(
    () =>
      CAMPAIGNS.filter((c) => c.spend > 0 || c.value)
        .map((c) => ({ name: c.name.length > 22 ? c.name.slice(0, 21) + '…' : c.name, full: c.name, spend: c.spend, revenue: c.value ?? 0, won: c.won ?? 0 }))
        .sort((a, b) => b.spend + b.revenue - (a.spend + a.revenue))
        .slice(0, 10),
    [v],
  )

  // Leaderboard. First reply: from assignment (or arrival) to the first logged call or message.
  const board = useMemo(() => {
    const today = dayIso()
    const reps = [...new Set([...SALESPEOPLE, ...leads.map((l) => l.rep)])].filter((r) => r !== 'Unassigned')
    return reps
      .map((rep) => {
        const mine = leads.filter((l) => l.rep === rep)
        const replies: number[] = []
        let visits = 0, came = 0, won = 0, revenue = 0
        for (const l of mine) {
          const e = DOC.leads[l.id]
          if (e?.contactedAt) replies.push((new Date(e.contactedAt).getTime() - new Date(e.assignedAt ?? l.created).getTime()) / 60e3)
          if (e?.visitAt) visits++
          if (e?.visit?.arrived) came++
          const ps = purchasesOf(e)
          if (ps.length) (won++, (revenue += ps.reduce((n, p) => n + p.amount, 0)))
        }
        const due = TASKS.filter((t) => t.rep === rep && t.date && t.date <= today)
        return {
          rep, leads: mine.length, reply: median(replies.filter((m) => m >= 0)), followUp: pct(due.filter((t) => t.done).length, due.length),
          visits, came, won, visitToSale: pct(won, came), revenue,
        }
      })
      .sort((a, b) => b.revenue - a.revenue || b.won - a.won || b.leads - a.leads)
  }, [leads, v])

  // Every purchase, so a repeat customer's earlier buys count too.
  // Who sends people: the "Referred by" on leads and on purchases. All time, since a referral pays off slowly.
  const referrers = useMemo(() => {
    const by = new Map<string, { name: string; leads: Set<string>; bought: number; revenue: number }>()
    const row = (name: string) => {
      const k = name.trim().toLowerCase()
      if (!by.has(k)) by.set(k, { name: name.trim(), leads: new Set(), bought: 0, revenue: 0 })
      return by.get(k)!
    }
    for (const l of LEADS) {
      if (l.refBy?.trim()) row(l.refBy).leads.add(l.id)
      for (const p of purchasesOf(DOC.leads[l.id])) {
        const ref = p.refBy?.trim() || l.refBy?.trim()
        if (!ref) continue
        const r = row(ref)
        r.leads.add(l.id)
        r.bought++
        r.revenue += p.amount
      }
    }
    return [...by.values()].sort((a, b) => b.revenue - a.revenue || b.leads.size - a.leads.size).slice(0, 10)
  }, [v])

  const revenue = leads.reduce((n, l) => n + purchasesOf(DOC.leads[l.id]).reduce((m, p) => m + p.amount, 0), 0)
  const kpis: [string, string, string][] = [
    ['Leads', String(funnel[0].n), 'arrived'],
    ['Contacted', pct(funnel[1].n, funnel[0].n), `${funnel[1].n} leads`],
    ['Visits booked', String(funnel[2].n), `${funnel[3].n} came in`],
    ['Sales', String(funnel[4].n), `${pct(funnel[4].n, funnel[3].n)} of visits`],
    ['Sales value', inr(revenue), `${pct(funnel[4].n, funnel[0].n)} lead to sale`],
  ]

  const spend = can('dashboard.spend') === true
  const tip = { contentStyle: { borderRadius: 10, border: '1px solid #E2DCD8', fontSize: 12 } }

  return (
    <>
      <PageHead title="Reports" sub="Where leads drop off, how many arrive, what campaigns earn back, and how each salesperson is doing">
        <PeriodChips value={period} onChange={setPeriod} />
      </PageHead>

      <section className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-5">
        {kpis.map(([k, n, sub]) => (
          <Card key={k} className="flex flex-col gap-1">
            <span className="text-xs font-medium text-ink-mute">{k}</span>
            <span className="text-2xl font-bold tabular-nums text-ink">{n}</span>
            <span className="text-xs text-ink-mute">{sub}</span>
          </Card>
        ))}
      </section>

      <section className="grid items-stretch gap-4 lg:grid-cols-2">
        <Card className="flex flex-col gap-4">
          <CardHead title="Lead funnel" aside="Drop-off from the step before" />
          <ol className="m-0 flex flex-1 list-none flex-col justify-between gap-3 p-0">
            {funnel.map((s) => (
              <li key={s.step} className="grid items-center gap-3 [grid-template-columns:110px_1fr_96px]">
                <span className="text-[13px] text-ink-soft">{s.step}</span>
                <span className="h-6 rounded-r-[4px] bg-chip">
                  <span
                    className="block h-full rounded-r-[4px]"
                    style={{ width: pct(s.n, funnel[0].n) === '—' ? 0 : pct(s.n, funnel[0].n), background: REVENUE, minWidth: s.n ? 4 : 0 }}
                  />
                </span>
                <span className="text-right text-[13px] tabular-nums">
                  <strong className="font-semibold text-ink">{s.n}</strong>
                  {s.drop ? <span className="text-xs text-ink-mute"> · −{s.drop}</span> : null}
                </span>
              </li>
            ))}
          </ol>
        </Card>

        <Card className="flex flex-col gap-4">
          <CardHead
            title={by === 'day' ? 'Leads per day, last 30 days' : 'Leads per week, last 12 weeks'}
            aside={<Segmented label="Group by" value={by} options={[{ id: 'day', label: 'Daily' }, { id: 'week', label: 'Weekly' }]} onChange={setBy} />}
          />
          <div className="h-[220px] flex-1">
            <ResponsiveContainer>
              <AreaChart data={volume} margin={{ top: 8, right: 8, bottom: 0, left: -18 }}>
                <CartesianGrid stroke={GRID} vertical={false} />
                <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={24} />
                <YAxis tick={AXIS} tickLine={false} axisLine={false} allowDecimals={false} />
                <Tooltip {...tip} formatter={(n) => [n, 'Leads']} labelFormatter={(l) => (by === 'week' ? `Week from ${l}` : l)} />
                <Area dataKey="leads" stroke={SPEND} strokeWidth={2} fill={SPEND} fillOpacity={0.12} activeDot={{ r: 4 }} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </section>

      {spend ? (
        <Card className="flex flex-col gap-4">
          <CardHead title="Ad spend and sales by campaign" aside="Sales are the purchases logged on each campaign's leads" />
          {money.length ? (
            <div className="h-[280px]">
              <ResponsiveContainer>
                <BarChart data={money} margin={{ top: 8, right: 8, bottom: 0, left: 8 }} barGap={2}>
                  <CartesianGrid stroke={GRID} vertical={false} />
                  <XAxis dataKey="name" tick={AXIS} tickLine={false} axisLine={false} interval={0} height={40} />
                  <YAxis tick={AXIS} tickLine={false} axisLine={false} tickFormatter={inr} width={64} />
                  <Tooltip
                    {...tip}
                    cursor={{ fill: '#F6F2F0' }}
                    labelFormatter={(_, p) => {
                      const d = p?.[0]?.payload
                      return d ? `${d.full} · ${d.won} sales · ROAS ${d.spend ? (d.revenue / d.spend).toFixed(1) + '×' : '—'}` : ''
                    }}
                    formatter={(n, k) => [inr(Number(n)), k === 'spend' ? 'Ad spend' : 'Sales']}
                  />
                  <Legend formatter={(k) => <span className="text-xs text-ink-soft">{k === 'spend' ? 'Ad spend' : 'Sales'}</span>} iconType="square" />
                  <Bar dataKey="spend" fill={SPEND} radius={[4, 4, 0, 0]} maxBarSize={28} />
                  <Bar dataKey="revenue" fill={REVENUE} radius={[4, 4, 0, 0]} maxBarSize={28} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p className="m-0 text-[13px] text-ink-mute">No campaign spend or sales yet.</p>
          )}
        </Card>
      ) : null}

      <Card className="flex flex-col gap-3">
        <CardHead title="Top referrers" aside="All time · from “Referred by” on leads and purchases" />
        {referrers.length ? (
          <ol className="m-0 flex list-none flex-col p-0 text-[13px]">
            {referrers.map((r, i) => (
              <li key={r.name} className="grid items-center gap-3 border-t border-line-soft py-2.5 first:border-0 [grid-template-columns:24px_1fr_auto_auto]">
                <span className="text-ink-mute tabular-nums">{i + 1}</span>
                <span className="font-semibold text-ink">{r.name}</span>
                <span className="text-xs text-ink-mute">
                  {r.leads.size} referred · {r.bought} bought
                </span>
                <span className="w-[84px] text-right font-semibold tabular-nums">{inr(r.revenue)}</span>
              </li>
            ))}
          </ol>
        ) : (
          <p className="m-0 text-[13px] text-ink-mute">No referrals yet. Fill in “Referred by” on a lead or a purchase.</p>
        )}
      </Card>

      <Card className="p-0">
        <div className="px-5 pt-5">
          <CardHead title="Salesperson leaderboard" aside="Leads that arrived in this period" />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] border-collapse text-[13px]">
            <thead>
              <tr className="bg-[#FAF8F7] text-left text-ink-mute">
                {['Salesperson', 'Leads', 'First reply (median)', 'Follow-ups done', 'Visits booked', 'Came', 'Sales', 'Visit to sale', 'Sales value'].map((h, i) => (
                  <th key={h} scope="col" className={`py-2.5 font-medium ${i ? 'px-3 text-right' : 'px-5'}`}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {board.map((r) => (
                <tr key={r.rep} className="border-t border-line-soft">
                  <th scope="row" className="px-5 py-3 text-left font-semibold">
                    {r.rep}
                    {managerOf(r.rep) ? <span className="block text-[11px] font-normal text-ink-mute">Manager: {managerOf(r.rep)}</span> : null}
                  </th>
                  {[r.leads, mins(r.reply), r.followUp, r.visits, r.came, r.won, r.visitToSale, inr(r.revenue)].map((x, i) => (
                    <td key={i} className="px-3 py-3 text-right tabular-nums">
                      {x}
                    </td>
                  ))}
                </tr>
              ))}
              {board.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-5 py-6 text-center text-ink-mute">
                    No assigned leads in this period.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  )
}
