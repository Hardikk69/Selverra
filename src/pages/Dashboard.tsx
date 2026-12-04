import { useState } from 'react'
import { RoleSwitch } from '../components/Shell'
import type { Route } from '../components/Shell'
import { Bar, Card, CardHead, PageHead, PeriodChips, Pill, Stat } from '../components/ui'
import type { Period } from '../components/ui'
import { CAMPAIGNS, LEADS, PERIOD_LABEL, TASKS, TODAY, VISITS, inPeriod } from '../data/store'
import { SOURCES, type Role } from '../data/types'
import { barWidth } from '../lib/format'

export default function Dashboard({
  role,
  setRole,
  go,
}: {
  role: Role
  setRole: (r: Role) => void
  go: (r: Route) => void
}) {
  const [period, setPeriod] = useState<Period>('all')
  const inP = LEADS.filter((l) => inPeriod(l, period))
  const counts = SOURCES.map((s) => inP.filter((l) => l.source === s).length)
  const max = Math.max(...counts) || 1
  const fresh = LEADS.filter((l) => l.stage === 'New lead')
  const unassigned = fresh.filter((l) => l.rep === 'Unassigned').length
  const overdue = TASKS.filter((t) => t.due === 'overdue' && !t.done).length
  const unconfirmed = VISITS.filter((v) => !v.confirmed).length
  const visits = inP.filter((l) => l.stage === 'Visit scheduled').length
  const running = CAMPAIGNS.filter((c) => c.status === 'Active')
  const leadCampaigns = running.filter((c) => c.leads !== null).length

  const link = (r: Route, text: string) => (
    <a
      href={`#/${r}`}
      onClick={(e) => {
        e.preventDefault()
        go(r)
      }}
      className="mt-1 text-[13px] font-semibold"
    >
      {text}
    </a>
  )

  return (
    <>
      <PageHead title="Dashboard" sub={TODAY}>
        <RoleSwitch role={role} setRole={setRole} />
        <PeriodChips value={period} onChange={setPeriod} />
      </PageHead>

      <section
        aria-label="Needs attention"
        className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-[14px] border border-[#F3D3CD] bg-[#FFF4F2] px-[18px] py-3.5 text-sm"
      >
        <span className="font-semibold text-[#8A1F14]">Needs attention now</span>
        <a href="#/leads" onClick={(e) => { e.preventDefault(); go('leads') }} className="text-[#5C1610]">
          {fresh.length} new leads not called yet
        </a>
        <a href="#/tasks" onClick={(e) => { e.preventDefault(); go('tasks') }} className="text-[#5C1610]">
          {overdue} follow-ups overdue
        </a>
        <a href="#/tasks" onClick={(e) => { e.preventDefault(); go('tasks') }} className="text-[#5C1610]">
          {unconfirmed} visits today not confirmed
        </a>
      </section>

      <section
        aria-label="Key numbers"
        className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(220px,1fr))]"
      >
        <Stat
          label="Campaigns running"
          value={running.length}
          note={`${leadCampaigns} bring leads · ${running.length - leadCampaigns} awareness only · ${CAMPAIGNS.length - running.length} paused`}
          noteTone="soft"
        />
        <Card className="flex flex-col gap-2">
          <span className="text-[13px] font-medium text-ink-mute">Leads {PERIOD_LABEL[period]}</span>
          <span className="text-4xl font-bold tracking-[-0.02em]">{inP.length}</span>
          {link('leads', 'Open leads →')}
        </Card>
        <Card className="flex flex-col gap-2">
          <span className="text-[13px] font-medium text-ink-mute">
            Site visits scheduled {PERIOD_LABEL[period]}
          </span>
          <span className="text-4xl font-bold tracking-[-0.02em]">{visits}</span>
          {link('tasks', 'See visit tasks →')}
        </Card>
        <Card className="flex flex-col gap-2">
          <span className="text-[13px] font-medium text-ink-mute">Not contacted yet</span>
          <span className="text-4xl font-bold tracking-[-0.02em]">{fresh.length}</span>
          <span className="text-[13px] text-bad">{unassigned} not assigned to anyone</span>
          {link('leads', 'Assign now →')}
        </Card>
      </section>

      <section className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(380px,1fr))]">
        <Card className="flex flex-col gap-3">
          <CardHead title="Today's site visits" aside={`${VISITS.length} scheduled`} />
          {VISITS.length === 0 ? (
            <p className="m-0 border-t border-line-soft py-3 text-[13px] text-ink-mute">No visits booked today.</p>
          ) : null}
          {VISITS.map((v) => (
            <div key={v.name} className="flex items-center gap-3.5 border-t border-line-soft py-3">
              <span className="w-[72px] shrink-0 text-sm font-semibold">{v.time}</span>
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <a
                  href="#/lead"
                  onClick={(e) => {
                    e.preventDefault()
                    go('lead')
                  }}
                  className="text-sm font-semibold text-ink no-underline"
                >
                  {v.name}
                </a>
                <span className="text-[13px] text-ink-mute">
                  {v.collection} · with {v.rep}
                </span>
              </div>
              <Pill tone={v.confirmed ? 'bg-[#E7F5EC] text-[#1E6B3A]' : 'bg-[#FEF3C7] text-[#7A4A06]'}>
                {v.confirmed ? 'Confirmed' : 'Not confirmed'}
              </Pill>
            </div>
          ))}
        </Card>

        <Card className="flex flex-col gap-3">
          <CardHead title="Where leads came from" aside={PERIOD_LABEL[period]} />
          {SOURCES.map((name, i) => (
            <div
              key={name}
              className="grid items-center gap-3 text-[13px] [grid-template-columns:180px_minmax(0,1fr)_40px]"
            >
              <span className="text-[#3F3A36]">{name}</span>
              <Bar width={barWidth(counts[i], max)} />
              <span className="text-right font-semibold">{counts[i]}</span>
            </div>
          ))}
        </Card>
      </section>
    </>
  )
}
