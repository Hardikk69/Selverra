import { useState } from 'react'
import type { Route } from '../components/Shell'
import { SESSION } from '../data/auth'
import { Bar, Card, CardHead, PageHead, PeriodChips, Stat, Toast } from '../components/ui'
import type { Period } from '../components/ui'
import { LEADS, OPEN_LEAD, periodLabel, TASKS, TODAY, VISITS, inPeriod } from '../data/store'
import { STAGES, STAGE_COLOR, TASK_CHIP, type Role } from '../data/types'
import { barWidth } from '../lib/format'
import { periodFilter } from './Dashboard'
import { presetLeadFilters } from './Leads'

const HOUR = new Date().getHours()
const GREETING = HOUR < 12 ? 'Good morning' : HOUR < 17 ? 'Good afternoon' : 'Good evening'

export default function SalesDashboard({
  role,
  go,
}: {
  role: Role
  go: (r: Route) => void
}) {
  const [period, setPeriod] = useState<Period>('all')
  const [contacted, setContacted] = useState(false)
  const [toast, setToast] = useState<string | null>(null)
  const [done, setDone] = useState<Record<string, boolean>>({})

  // Salespeople see only their own work; BDMs see their own tasks and their own + HNI/Ultra HNI leads.
  const me = SESSION.user!
  const isHni = (id?: string) => {
    if (!id) return false
    const l = LEADS.find((x) => x.id === id)
    return l?.category === 'HNI' || l?.category === 'Ultra HNI'
  }
  const myLeads =
    me.role === 'sales'
      ? LEADS.filter((l) => l.rep === me.name)
      : me.role === 'bdm' || role === 'bdm'
        ? LEADS.filter((l) => l.rep === me.name || l.category === 'HNI' || l.category === 'Ultra HNI')
        : LEADS
  const myTasks =
    me.role === 'sales' || me.role === 'bdm' || role === 'bdm'
      ? TASKS.filter((t) => t.rep === me.name)
      : TASKS
  const myVisits =
    me.role === 'sales'
      ? VISITS.filter((v) => v.rep === me.name)
      : me.role === 'bdm' || role === 'bdm'
        ? VISITS.filter((v) => v.rep === me.name || isHni(v.id))
        : VISITS

  const fresh = myLeads.find((l) => l.stage === 'New lead')
  const plan = myTasks.filter((t) => t.due === 'today').map((t) => ({
    ...t,
    done: done[t.id] ?? t.done,
    flag: '',
  }))

  const doneCount = plan.filter((p) => p.done).length
  const mine = myLeads.filter((l) => inPeriod(l, period))
  const visits = mine.filter((l) => l.stage === 'Visit scheduled').length
  const pipeline = STAGES.map((stage) => ({ stage, count: mine.filter((l) => l.stage === stage).length })).filter(
    (p) => p.count > 0,
  )
  const pipeMax = Math.max(0, ...pipeline.map((p) => p.count)) || 1

  const upcoming = myTasks.filter((t) => t.due === 'upcoming').slice(0, 5)
  const overdue = myTasks.filter((t) => t.due === 'overdue' && !t.done).length

  return (
    <>
      <PageHead
        title={me.role === 'sales' || me.role === 'bdm' ? `${GREETING}, ${me.name.split(' ')[0]}` : GREETING}
        sub={`Here's your day · ${TODAY}`}
      >
        <PeriodChips value={period} onChange={setPeriod} />
      </PageHead>

      {fresh && !contacted ? (
        <section
          aria-label="New lead to contact"
          className="flex flex-wrap items-center justify-between gap-3.5 rounded-2xl bg-rail px-5 py-[18px] text-white"
        >
          <div className="flex flex-col gap-1">
            <span className="text-xs font-semibold tracking-[0.04em] text-[#E5C8CF]">
              NEW LEAD · {fresh.received.toUpperCase()}
            </span>
            <span className="text-xl font-bold">
              {fresh.name} · {fresh.collection}
            </span>
            <span className="text-sm text-[#E7DDDF]">
              {fresh.source} · {fresh.phone} · {fresh.campaign}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <a
              href="#/lead"
              onClick={(e) => {
                e.preventDefault()
                OPEN_LEAD.id = fresh.id
                go('lead')
              }}
              className="flex min-h-11 items-center rounded-[10px] border border-white/35 px-4 text-sm font-semibold text-white no-underline"
            >
              Open lead
            </a>
            <button
              type="button"
              onClick={() => {
                setContacted(true)
                setToast(`Noted. Add the message you sent on ${fresh.name}'s lead page.`)
              }}
              className="min-h-11 cursor-pointer rounded-[10px] border-0 bg-white px-4 text-sm font-bold text-rail"
            >
              I've messaged them
            </button>
          </div>
        </section>
      ) : null}

      <section
        aria-label="My numbers"
        className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(200px,1fr))]"
      >
        <a
          href="#/tasks"
          onClick={(e) => {
            e.preventDefault()
            go('tasks')
          }}
          className="group block rounded-[14px] text-ink no-underline focus-visible:outline-2 focus-visible:outline-plum"
        >
          <Card className="flex h-full flex-col gap-2 transition-colors group-hover:border-plum">
            <span className="text-[13px] font-medium text-ink-mute">Today's plan</span>
            <span className="text-[34px] font-bold tracking-[-0.02em]">
              {doneCount} of {plan.length}
            </span>
            <Bar width={barWidth(doneCount, plan.length)} />
            <span className="text-[13px] text-ink-soft">tasks done</span>
          </Card>
        </a>
        <Stat
          label="Studio visits today"
          value={String(myVisits.length)}
          note={myVisits.map((v) => `${v.name} at ${v.time}`).join(' · ') || 'None booked'}
          noteTone="soft"
          onOpen={() => go('visits')}
        />
        <Stat
          label="Overdue follow-ups"
          value={String(overdue)}
          note={overdue ? 'Do these first' : 'All caught up'}
          noteTone={overdue ? 'bad' : 'good'}
          onOpen={() => go('tasks')}
        />
        <Stat
          label={`Visits scheduled ${periodLabel(period)}`}
          value={String(visits)}
          note={`from ${mine.length} leads`}
          noteTone="soft"
          onOpen={() => {
            presetLeadFilters({ ...periodFilter(period), stage: 'Visit scheduled' })
            go('leads')
          }}
        />
      </section>

      <div className="flex flex-wrap items-start gap-4">
        <Card className="flex min-w-0 flex-[3_1_520px] flex-col">
          <CardHead
            title="Today's plan"
            aside={
              <a
                href="#/tasks"
                onClick={(e) => {
                  e.preventDefault()
                  go('tasks')
                }}
                className="font-semibold"
              >
                All my tasks
              </a>
            }
          />
          {plan.length === 0 ? (
            <p className="m-0 border-t border-line-soft py-3 text-[13px] text-ink-mute">No tasks due today.</p>
          ) : null}
          {plan.map((t) => (
            <div
              key={t.id}
              className="flex flex-wrap items-center gap-x-3.5 gap-y-2.5 border-t border-line-soft py-3"
            >
              <label className="flex h-7 w-7 cursor-pointer items-center justify-center">
                <span className="sr-only">Mark done: {t.title}</span>
                <input
                  type="checkbox"
                  checked={t.done}
                  onChange={() => setDone((d) => ({ ...d, [t.id]: !t.done }))}
                  className="h-[18px] w-[18px] cursor-pointer accent-plum"
                />
              </label>
              <span
                className={`w-[72px] text-[13px] ${t.done ? 'text-ink-mute' : 'font-semibold text-ink'}`}
              >
                {t.time}
              </span>
              <div className="flex min-w-0 flex-[1_1_240px] flex-col gap-[3px]">
                <span className="flex flex-wrap items-center gap-2">
                  <span
                    className={`whitespace-nowrap rounded-md px-2 py-0.5 text-[11px] font-semibold ${TASK_CHIP[t.type]}`}
                  >
                    {t.type}
                  </span>
                  <span
                    className={`text-sm font-semibold ${
                      t.done ? 'text-ink-mute line-through' : 'text-ink'
                    }`}
                  >
                    {t.title}
                  </span>
                </span>
                <span className="text-xs text-ink-soft">
                  <a
                    href="#/lead"
                    onClick={(e) => {
                      e.preventDefault()
                      go('lead')
                    }}
                    className="text-ink-soft"
                  >
                    {t.lead}
                  </a>{' '}
                  · {t.context}
                </span>
              </div>
              <span className={`text-xs font-semibold ${t.done ? 'text-good' : 'text-bad'}`}>
                {t.done ? 'Done' : t.flag}
              </span>
            </div>
          ))}
        </Card>

        <div className="flex min-w-0 flex-[2_1_320px] flex-col gap-4">
          <Card className="flex flex-col gap-2.5">
            <CardHead
              title={`${mine.length} leads ${periodLabel(period)}`}
              aside={
                <a
                  href="#/leads"
                  onClick={(e) => {
                    e.preventDefault()
                    go('leads')
                  }}
                  className="font-semibold"
                >
                  Open
                </a>
              }
            />
            {pipeline.length === 0 ? (
              <p className="m-0 text-[13px] text-ink-mute">No leads {periodLabel(period)}.</p>
            ) : null}
            {pipeline.map((p) => (
              <div
                key={p.stage}
                className="grid items-center gap-2.5 text-[13px] [grid-template-columns:120px_minmax(0,1fr)_28px]"
              >
                <span className="text-[#3F3A36]">{p.stage}</span>
                <Bar width={barWidth(p.count, pipeMax)} color={STAGE_COLOR[p.stage]} />
                <span className="text-right font-semibold">{p.count}</span>
              </div>
            ))}
          </Card>

          <Card className="flex flex-col gap-1">
            <CardHead
              title="Coming up this week"
              aside={
                <a
                  href="#/calendar"
                  onClick={(e) => {
                    e.preventDefault()
                    go('calendar')
                  }}
                  className="font-semibold"
                >
                  Calendar
                </a>
              }
            />
            {upcoming.length === 0 ? (
              <p className="m-0 border-t border-line-soft py-2.5 text-[13px] text-ink-mute">Nothing booked.</p>
            ) : null}
            {upcoming.map((u) => (
              <div key={u.id} className="flex items-center gap-3 border-t border-line-soft py-2.5">
                <span className="w-[92px] shrink-0 text-xs font-semibold">{u.time}</span>
                <span className="min-w-0 flex-1 text-[13px]">
                  <span
                    className={`mr-1.5 whitespace-nowrap rounded-md px-2 py-0.5 text-[11px] font-semibold ${TASK_CHIP[u.type]}`}
                  >
                    {u.type}
                  </span>
                  {u.lead} · {u.context}
                </span>
              </div>
            ))}
          </Card>
        </div>
      </div>

      {toast ? <Toast text={toast} onDismiss={() => setToast(null)} /> : null}
    </>
  )
}
