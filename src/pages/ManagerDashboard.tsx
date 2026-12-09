import { useState } from 'react'
import { SlaBanner } from '../components/CrmDialogs'
import type { Route } from '../components/Shell'
import { Avatar, Card, CardHead, PageHead, PeriodChips, Pill, Segmented, Select, Stat, Toast } from '../components/ui'
import type { Period } from '../components/ui'
import { LEADS, periodLabel, SALESPEOPLE, TASK_FOR, TASKS, VISITS, inPeriod, reportsTo } from '../data/store'
import { PREVIEW, previewSees, save, type Op } from '../data/db'
import { STAGES, STAGE_COLOR, TASK_CHIP, avatar, type Lead, type Stage, type TaskType } from '../data/types'
import { pct } from '../lib/format'
import { periodFilter } from './Dashboard'
import { presetLeadFilters } from './Leads'

const TASK_TYPES: TaskType[] = ['Call', 'Message', 'Follow-up', 'Studio visit', 'Future contact', 'Other']

/** Stages a salesperson is still working: their open load. */
const CLOSED: Stage[] = ['Purchased', 'Not interested']
const isOpen = (l: Lead) => !CLOSED.includes(l.stage)

/**
 * Hand out leads by count, dealing one at a time in turn (like cards) so each salesperson gets a fair mix of
 * older and newer leads, rather than the first person taking the whole oldest block.
 */
export function deal(queue: Lead[], count: Record<string, number>, reps: string[]): [Lead, string][] {
  const left = { ...count }
  const out: [Lead, string][] = []
  let i = 0
  for (const l of queue) {
    const open = reps.filter((r) => (left[r] || 0) > 0)
    if (!open.length) break
    const r = open[i++ % open.length]
    left[r]--
    out.push([l, r])
  }
  return out
}

/** Counts that bring everyone's open load as level as possible: each lead goes to whoever has the fewest. */
export function evenCounts(n: number, load: Record<string, number>, reps: string[]): Record<string, number> {
  const now = Object.fromEntries(reps.map((r) => [r, load[r] || 0]))
  const out: Record<string, number> = {}
  for (let k = 0; k < n && reps.length; k++) {
    const r = reps.reduce((a, b) => (now[b] < now[a] ? b : a))
    now[r]++
    out[r] = (out[r] || 0) + 1
  }
  return out
}

export default function ManagerDashboard({
  go,
}: {
  go: (r: Route) => void
}) {
  const [period, setPeriod] = useState<Period>('all')
  const inP = LEADS.filter((l) => previewSees(l) && inPeriod(l, period))
  // One row per active salesperson, worked out from their leads and tasks.
  // The owner previewing a manager sees that manager's salespeople; a manager's own list is already theirs only.
  const reps = PREVIEW.role === 'manager' && PREVIEW.name ? SALESPEOPLE.filter((r) => reportsTo(r, PREVIEW.name)) : SALESPEOPLE
  const team = reps.map((rep) => {
    const mine = inP.filter((l) => l.rep === rep)
    const stages = Object.fromEntries(STAGES.map((st) => [st, 0])) as Record<Stage, number>
    for (const l of mine) stages[l.stage]++
    return {
      rep,
      stages,
      // Open load counts every lead they hold, whatever the period: that is what they are working now.
      open: LEADS.filter((l) => l.rep === rep && isOpen(l)).length,
      leads: mine.length,
      fresh: mine.filter((l) => l.stage === 'New lead').length,
      visits: mine.filter((l) => l.stage === 'Visit scheduled').length,
      won: mine.filter((l) => l.stage === 'Purchased').length,
      late: TASKS.filter((t) => t.rep === rep && t.due === 'overdue' && !t.done).length,
    }
  })
  const totalLeads = inP.length
  const totalVisits = team.reduce((a, t) => a + t.visits, 0)
  const totalWon = team.reduce((a, t) => a + t.won, 0)
  const totalLate = team.reduce((a, t) => a + t.late, 0)
  const stageTotal = (st: Stage) => team.reduce((a, t) => a + t.stages[st], 0)
  const [tab, setTabState] = useState<'stages' | 'tasks'>(() => (localStorage.getItem('team.tab') === 'tasks' ? 'tasks' : 'stages'))
  const setTab = (v: 'stages' | 'tasks') => (localStorage.setItem('team.tab', v), setTabState(v))
  // Each salesperson's tasks: when they are due, and what kind the open ones are.
  const taskRows = reps.map((rep) => {
    const mine = TASKS.filter((t) => t.rep === rep)
    const open = mine.filter((t) => !t.done)
    const types = Object.fromEntries(TASK_TYPES.map((k) => [k, open.filter((t) => t.type === k).length])) as Record<TaskType, number>
    const next = open.filter((t) => t.due !== 'overdue').sort((a, b) => `${a.date}${a.at}`.localeCompare(`${b.date}${b.at}`))[0]
    return {
      rep,
      open: open.length,
      overdue: open.filter((t) => t.due === 'overdue').length,
      today: open.filter((t) => t.due === 'today').length,
      upcoming: open.filter((t) => t.due === 'upcoming').length,
      done: mine.length - open.length,
      types,
      next: next ? `${next.due === 'today' ? `Today ${next.time}` : next.time} · ${next.title}` : '',
    }
  })
  const openTasks = (rep: string) => {
    TASK_FOR.whose = rep
    go('tasks')
  }
  const openLeads = (f: Record<string, string>) => {
    presetLeadFilters({ ...periodFilter(period), ...f })
    go('leads')
  }

  const unassigned = LEADS.filter((l) => l.rep === 'Unassigned' && previewSees(l))
  // One-time assignment: the manager picks which waiting leads, how many each salesperson gets, checks the preview, assigns.
  const [pf, setPf] = useState({ campaign: 'All', collection: 'All', source: 'All', order: 'oldest' as 'oldest' | 'newest' })
  const values = (k: 'campaign' | 'collection' | 'source') => ['All', ...new Set(unassigned.map((l) => l[k]))]
  const pool = unassigned
    .filter((l) => (pf.campaign === 'All' || l.campaign === pf.campaign) && (pf.collection === 'All' || l.collection === pf.collection) && (pf.source === 'All' || l.source === pf.source))
    .sort((x, y) => (pf.order === 'oldest' ? x.created.localeCompare(y.created) : y.created.localeCompare(x.created)))
  const [count, setCount] = useState<Record<string, number>>({})
  const asked = reps.reduce((n, r) => n + (count[r] || 0), 0)
  const preview = asked && asked <= pool.length ? deal(pool, count, reps) : []
  const giveCounts = () => {
    assign(preview, `${preview.length} leads assigned to ${reps.filter((r) => count[r]).length} salespeople.`)
    setCount({})
  }
  const splitEvenly = () => setCount(evenCounts(pool.length, Object.fromEntries(team.map((t) => [t.rep, t.open])), reps))
  const [toast, setToast] = useState<string | null>(null)
  const assign = (pairs: [Lead, string][], text: string) => {
    if (!pairs.length) return
    const err = save(pairs.map(([l, rep]): Op => ({ t: 'lead', id: l.id, name: l.name, patch: { rep } })))
    setToast(err ?? text)
  }
  const overdue = TASKS.filter((t) => t.due === 'overdue' && !t.done)
  const behind = [...team].sort((a, b) => b.fresh - a.fresh)[0]

  return (
    <>
      <PageHead title="Team dashboard" sub="Your team">
        <PeriodChips value={period} onChange={setPeriod} />
      </PageHead>
      <SlaBanner onOpen={() => go('leads')} />

      <section
        aria-label="Needs your decision"
        className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-[14px] border border-[#F3D3CD] bg-[#FFF4F2] px-[18px] py-3.5 text-sm"
      >
        <span className="font-semibold text-[#8A1F14]">Needs your decision</span>
        <a href="#/leads" onClick={(e) => { e.preventDefault(); go('leads') }} className="text-[#5C1610]">
          {unassigned.length} new leads waiting for you to assign
        </a>
        <a href="#/tasks" onClick={(e) => { e.preventDefault(); go('tasks') }} className="text-[#5C1610]">
          {totalLate} follow-ups overdue across the team
        </a>
        {behind?.fresh ? (
          <a href="#/leads" onClick={(e) => { e.preventDefault(); go('leads') }} className="text-[#5C1610]">
            {behind.rep} has {behind.fresh} leads not contacted — most on the team
          </a>
        ) : null}
      </section>

      <section
        aria-label="Team numbers"
        className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(200px,1fr))]"
      >
        <Stat label={`Leads ${periodLabel(period)}`} value={totalLeads} note={`across ${team.length} salespeople`} onOpen={() => openLeads({})} />
        <Stat label="Visits scheduled" value={totalVisits} note={`${pct(totalVisits, totalLeads)} of leads`} noteTone="soft" onOpen={() => openLeads({ stage: 'Visit scheduled' })} />
        <Stat label="Purchased" value={totalWon} note={`${pct(totalWon, totalLeads)} of leads`} noteTone="good" onOpen={() => openLeads({ stage: 'Purchased' })} />
        <Stat label="Overdue follow-ups" value={totalLate} note="across the team" noteTone="bad" onOpen={() => go('tasks')} />
      </section>

      <Card className="flex flex-col gap-0">
        <CardHead
          title="How each salesperson is doing"
          aside={
            <span className="flex flex-wrap items-center gap-3">
              <span className="text-xs text-ink-mute">
                {tab === 'stages' ? `Leads in each stage · ${periodLabel(period)} · click a number to open them` : 'Open tasks · click a row to open their tasks'}
              </span>
              <Segmented
                label="Show"
                value={tab}
                onChange={setTab}
                options={[
                  { id: 'stages', label: 'Leads by stage' },
                  { id: 'tasks', label: 'Tasks' },
                ]}
              />
            </span>
          }
        />
        {tab === 'tasks' ? (
          <div className="-mx-5 mt-2 overflow-x-auto">
            <table className="w-full min-w-[1040px] border-collapse text-[13px]">
              <thead>
                <tr className="bg-[#FAF8F7] text-left text-ink-mute">
                  <th scope="col" className="sticky left-0 bg-[#FAF8F7] px-5 py-2.5 font-medium">Salesperson</th>
                  <th scope="col" className="px-2 py-2.5 text-right text-xs font-medium whitespace-nowrap">Open</th>
                  <th scope="col" className="px-2 py-2.5 text-right text-xs font-medium whitespace-nowrap">Overdue</th>
                  <th scope="col" className="px-2 py-2.5 text-right text-xs font-medium whitespace-nowrap">Today</th>
                  <th scope="col" className="px-2 py-2.5 text-right text-xs font-medium whitespace-nowrap">Upcoming</th>
                  {TASK_TYPES.map((k) => (
                    <th key={k} scope="col" className="px-2 py-2.5 text-right text-xs font-medium whitespace-nowrap">
                      {k}
                    </th>
                  ))}
                  <th scope="col" className="px-2 py-2.5 text-right text-xs font-medium whitespace-nowrap">Done</th>
                  <th scope="col" className="px-5 py-2.5 text-xs font-medium">Next up</th>
                </tr>
              </thead>
              <tbody>
                {taskRows.map((t) => {
                  const [initials, bg] = avatar(t.rep)
                  const n = (v: number, cls = 'font-semibold text-ink') => (v ? <span className={cls}>{v}</span> : <span className="text-line">0</span>)
                  return (
                    <tr key={t.rep} onClick={() => openTasks(t.rep)} className="cursor-pointer border-t border-line-soft hover:bg-[#FAF8F7]">
                      <td className="sticky left-0 bg-surface px-5 py-3">
                        <span className="flex items-center gap-2.5">
                          <Avatar initials={initials} bg={bg} />
                          <button type="button" onClick={(e) => (e.stopPropagation(), openTasks(t.rep))} className="cursor-pointer border-0 bg-transparent p-0 font-semibold whitespace-nowrap text-ink">
                            {t.rep}
                          </button>
                        </span>
                      </td>
                      <td className="px-2 py-3 text-right font-bold">{t.open}</td>
                      <td className="px-2 py-3 text-right">{t.overdue ? <Pill tone="bg-[#FDE8E6] text-[#9A2A1C]">{t.overdue}</Pill> : n(0)}</td>
                      <td className="px-2 py-3 text-right">{n(t.today, 'font-semibold text-plum')}</td>
                      <td className="px-2 py-3 text-right">{n(t.upcoming)}</td>
                      {TASK_TYPES.map((k) => (
                        <td key={k} className="px-2 py-3 text-right">
                          {t.types[k] ? <span className={`rounded px-1.5 py-0.5 text-xs font-semibold ${TASK_CHIP[k]}`}>{t.types[k]}</span> : n(0)}
                        </td>
                      ))}
                      <td className="px-2 py-3 text-right">{n(t.done, 'font-semibold text-good')}</td>
                      <td className="max-w-[240px] truncate px-5 py-3 text-xs text-ink-mute" title={t.next}>
                        {t.next || 'Nothing planned'}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
              {taskRows.length ? (
                <tfoot>
                  <tr className="border-t-2 border-line bg-[#FAF8F7] font-semibold">
                    <th scope="row" className="sticky left-0 bg-[#FAF8F7] px-5 py-2.5 text-left">Team</th>
                    {(['open', 'overdue', 'today', 'upcoming'] as const).map((k) => (
                      <td key={k} className="px-2 py-2.5 text-right">{taskRows.reduce((a, t) => a + t[k], 0)}</td>
                    ))}
                    {TASK_TYPES.map((k) => (
                      <td key={k} className="px-2 py-2.5 text-right">{taskRows.reduce((a, t) => a + t.types[k], 0)}</td>
                    ))}
                    <td className="px-2 py-2.5 text-right">{taskRows.reduce((a, t) => a + t.done, 0)}</td>
                    <td />
                  </tr>
                </tfoot>
              ) : null}
            </table>
          </div>
        ) : (
        <div className="-mx-5 mt-2 overflow-x-auto">
          <table className="w-full min-w-[1040px] border-collapse text-[13px]">
            <thead>
              <tr className="bg-[#FAF8F7] text-left text-ink-mute">
                <th scope="col" className="sticky left-0 bg-[#FAF8F7] px-5 py-2.5 font-medium">Salesperson</th>
                <th scope="col" className="px-2 py-2.5 text-right font-medium">Total</th>
                {STAGES.map((st) => (
                  <th key={st} scope="col" className="px-2 py-2.5 text-right text-xs font-medium whitespace-nowrap">
                    <span aria-hidden="true" className="mr-1 inline-block h-2 w-2 rounded-[2px]" style={{ background: STAGE_COLOR[st] }} />
                    {st}
                  </th>
                ))}
                <th scope="col" className="px-2 py-2.5 text-right font-medium">Overdue</th>
                <th scope="col" className="px-5 py-2.5"><span className="sr-only">Give a task</span></th>
              </tr>
            </thead>
            <tbody>
              {team.map((t) => {
                const [initials, bg] = avatar(t.rep)
                return (
                  <tr key={t.rep} className="border-t border-line-soft">
                    <td className="sticky left-0 bg-surface px-5 py-3">
                      <span className="flex items-center gap-2.5">
                        <Avatar initials={initials} bg={bg} />
                        <span className="flex flex-col">
                          <span className="font-semibold whitespace-nowrap">{t.rep}</span>
                          <span className="text-[11px] text-ink-mute">{t.open} open · {pct(t.won, t.leads)} bought</span>
                        </span>
                      </span>
                    </td>
                    <td className="px-2 py-3 text-right">
                      <button type="button" onClick={() => openLeads({ rep: t.rep })} className="cursor-pointer border-0 bg-transparent p-0 font-bold text-ink">
                        {t.leads}
                      </button>
                    </td>
                    {STAGES.map((st) => {
                      const n = t.stages[st]
                      return (
                        <td key={st} className="px-2 py-3 text-right">
                          {n ? (
                            <button
                              type="button"
                              aria-label={`${t.rep}: ${n} in ${st}`}
                              onClick={() => openLeads({ rep: t.rep, stage: st })}
                              className={`cursor-pointer border-0 bg-transparent p-0 font-semibold underline-offset-2 hover:underline ${st === 'New lead' ? 'text-bad' : st === 'Purchased' ? 'text-good' : 'text-ink'}`}
                            >
                              {n}
                            </button>
                          ) : (
                            <span className="text-line">0</span>
                          )}
                        </td>
                      )
                    })}
                    <td className="px-2 py-3 text-right">
                      {t.late ? <Pill tone="bg-[#FDE8E6] text-[#9A2A1C]">{t.late}</Pill> : <span className="text-ink-mute">0</span>}
                    </td>
                    <td className="px-5 py-3 text-right">
                      <button
                        type="button"
                        aria-label={`Give ${t.rep} a task`}
                        onClick={() => {
                          TASK_FOR.rep = t.rep
                          go('tasks')
                        }}
                        className="min-h-8 cursor-pointer rounded-[10px] border border-[#DCD5D1] bg-surface px-2.5 text-xs font-semibold whitespace-nowrap text-ink-soft hover:border-plum hover:text-plum"
                      >
                        + Task
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
            {team.length ? (
              <tfoot>
                <tr className="border-t-2 border-line bg-[#FAF8F7] font-semibold">
                  <th scope="row" className="sticky left-0 bg-[#FAF8F7] px-5 py-2.5 text-left">Team</th>
                  <td className="px-2 py-2.5 text-right">{team.reduce((a, t) => a + t.leads, 0)}</td>
                  {STAGES.map((st) => (
                    <td key={st} className="px-2 py-2.5 text-right">{stageTotal(st)}</td>
                  ))}
                  <td className="px-2 py-2.5 text-right">{totalLate}</td>
                  <td />
                </tr>
              </tfoot>
            ) : null}
          </table>
          {team.length === 0 ? (
            <p className="m-0 px-5 py-6 text-center text-sm text-ink-mute">
              No salespeople yet. Add them in Settings → People.
            </p>
          ) : null}
        </div>
        )}
      </Card>

      <section className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(380px,1fr))]">
        <Card className="flex flex-col gap-3">
          <CardHead title="Assign new leads" aside={`${unassigned.length} waiting`} />
          {unassigned.length === 0 ? (
            <p className="m-0 border-t border-line-soft py-3 text-[13px] text-ink-mute">Every lead has a salesperson.</p>
          ) : null}
          {unassigned.length && reps.length ? (
            <>
              <p className="m-0 text-xs font-semibold tracking-wide text-ink-mute uppercase">1 · Which leads</p>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                <Select wide label="Campaign" value={pf.campaign} options={values('campaign')} onChange={(v) => (setPf({ ...pf, campaign: v }), setCount({}))} />
                <Select wide label="Collection" value={pf.collection} options={values('collection')} onChange={(v) => (setPf({ ...pf, collection: v }), setCount({}))} />
                <Select wide label="Source" value={pf.source} options={values('source')} onChange={(v) => (setPf({ ...pf, source: v }), setCount({}))} />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Segmented
                  label="Which first"
                  value={pf.order}
                  onChange={(order) => setPf({ ...pf, order })}
                  options={[
                    { id: 'oldest', label: 'Oldest waiting first' },
                    { id: 'newest', label: 'Newest first' },
                  ]}
                />
                <span className="text-[13px] font-semibold text-ink">{pool.length} leads match</span>
              </div>

              <div className="flex items-center justify-between gap-2 border-t border-line-soft pt-3">
                <p className="m-0 text-xs font-semibold tracking-wide text-ink-mute uppercase">2 · How many each</p>
                <span className="flex gap-3 text-[13px] font-semibold">
                  <button type="button" disabled={!pool.length} onClick={splitEvenly} className="cursor-pointer border-0 bg-transparent p-0 text-plum underline disabled:opacity-40">
                    Split evenly by workload
                  </button>
                  {asked ? (
                    <button type="button" onClick={() => setCount({})} className="cursor-pointer border-0 bg-transparent p-0 text-ink-mute underline">
                      Clear
                    </button>
                  ) : null}
                </span>
              </div>
              {reps.map((r) => {
                const t = team.find((x) => x.rep === r)
                const got = preview.filter(([, x]) => x === r)
                return (
                  <div key={r} className="flex items-center gap-3 border-t border-line-soft py-2">
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="text-sm font-semibold text-ink">{r}</span>
                      <span className="text-xs text-ink-mute">
                        {t?.open ?? 0} open now · {t?.fresh ?? 0} not contacted
                        {got.length ? ` · gets ${got.slice(0, 2).map(([l]) => l.name).join(', ')}${got.length > 2 ? ` +${got.length - 2}` : ''}` : ''}
                      </span>
                    </span>
                    {count[r] ? <span className="text-xs font-semibold text-good">→ {(t?.open ?? 0) + count[r]} open</span> : null}
                    <input
                      type="number"
                      min={0}
                      max={pool.length}
                      inputMode="numeric"
                      aria-label={`Leads for ${r}`}
                      value={count[r] || ''}
                      placeholder="0"
                      onChange={(e) => setCount({ ...count, [r]: Math.max(0, Math.floor(Number(e.target.value) || 0)) })}
                      className="min-h-10 w-20 rounded-[10px] border border-[#DCD5D1] bg-surface px-2.5 text-right text-[13px] text-ink"
                    />
                  </div>
                )
              })}

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line-soft pt-3">
                <span className={`text-[13px] ${asked > pool.length ? 'text-bad' : 'text-ink-mute'}`}>
                  {asked > pool.length
                    ? `Only ${pool.length} match, you asked for ${asked}`
                    : `${asked} of ${pool.length} picked${asked && asked < pool.length ? ` · ${pool.length - asked} stay waiting` : ''}`}
                </span>
                <button
                  type="button"
                  disabled={!preview.length}
                  onClick={giveCounts}
                  className="min-h-10 cursor-pointer rounded-[10px] border-0 bg-rail px-4 text-[13px] font-semibold text-white disabled:cursor-not-allowed disabled:opacity-35"
                >
                  Assign {preview.length || ''} leads
                </button>
              </div>
            </>
          ) : null}
          <button type="button" onClick={() => go('leads')} className="cursor-pointer border-0 bg-transparent p-0 text-left text-[13px] font-semibold text-plum">
            Assign one by one in Leads →
          </button>
        </Card>

        <Card className="flex flex-col gap-3">
          <CardHead title="Overdue across the team" aside={`${overdue.length} tasks`} />
          {overdue.length === 0 ? (
            <p className="m-0 border-t border-line-soft py-3 text-[13px] text-ink-mute">Nothing overdue.</p>
          ) : null}
          {overdue.map((t) => (
            <div key={t.id} className="flex items-center gap-3 border-t border-line-soft py-3">
              <span className="w-[72px] shrink-0 text-[13px] font-semibold text-bad">{t.time}</span>
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="text-sm font-semibold">{t.title}</span>
                <span className="text-[13px] text-ink-mute">
                  {t.lead} · {t.context} · {t.rep}
                </span>
              </div>
            </div>
          ))}
        </Card>
      </section>

      <Card className="flex flex-col gap-3">
        <CardHead title="Today's studio visits" aside={`${VISITS.length} scheduled`} />
        {VISITS.length === 0 ? (
          <p className="m-0 border-t border-line-soft py-3 text-[13px] text-ink-mute">No visits booked today.</p>
        ) : null}
        {VISITS.map((v) => (
          <div key={v.name} className="flex items-center gap-3.5 border-t border-line-soft py-3">
            <span className="w-[72px] shrink-0 text-sm font-semibold">{v.time}</span>
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="text-sm font-semibold">{v.name}</span>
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
      {toast ? <Toast text={toast} onDismiss={() => setToast(null)} /> : null}
    </>
  )
}
