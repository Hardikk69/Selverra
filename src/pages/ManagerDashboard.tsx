import { useState } from 'react'
import { SlaBanner } from '../components/CrmDialogs'
import type { Route } from '../components/Shell'
import { Avatar, Bar, Card, CardHead, PageHead, PeriodChips, Pill, Stat, Toast } from '../components/ui'
import type { Period } from '../components/ui'
import { LEADS, periodLabel, SALESPEOPLE, TASK_FOR, TASKS, VISITS, inPeriod, reportsTo } from '../data/store'
import { PREVIEW, previewSees, save, type Op } from '../data/db'
import { avatar, type Lead } from '../data/types'
import { barWidth, pct } from '../lib/format'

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
    return {
      rep,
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
  const maxLeads = Math.max(...team.map((t) => t.leads)) || 1

  const unassigned = LEADS.filter((l) => l.rep === 'Unassigned' && previewSees(l))
  // One-time assignment: the manager hands each new lead to a salesperson. No task is made per lead.
  const [count, setCount] = useState<Record<string, number>>({})
  const asked = reps.reduce((n, r) => n + (count[r] || 0), 0)
  // Oldest waiting first, handed out in the order the salespeople are listed.
  const giveCounts = () => {
    const queue = [...unassigned].sort((x, y) => x.created.localeCompare(y.created))
    const pairs = reps.flatMap((r) => queue.splice(0, count[r] || 0).map((l): [Lead, string] => [l, r]))
    assign(pairs, `${pairs.length} leads assigned.`)
    setCount({})
  }
  const [toast, setToast] = useState<string | null>(null)
  const assign = (pairs: [Lead, string][], text: string) => {
    if (!pairs.length) return
    const err = save(pairs.map(([l, rep]): Op => ({ t: 'lead', id: l.id, name: l.name, patch: { rep } })))
    setToast(err ?? text)
  }
  // Least-loaded first, so sharing out evens the team's open new leads.
  const shareOut = () => {
    if (!reps.length) return
    const load = new Map(reps.map((r) => [r, team.find((t) => t.rep === r)?.fresh ?? 0]))
    const pairs = unassigned.map((l): [Lead, string] => {
      const r = [...load].sort((a, b) => a[1] - b[1])[0][0]
      load.set(r, load.get(r)! + 1)
      return [l, r]
    })
    assign(pairs, `${pairs.length} leads shared out across ${reps.length} salespeople.`)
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
        <Stat label={`Leads ${periodLabel(period)}`} value={totalLeads} note={`across ${team.length} salespeople`} />
        <Stat label="Visits scheduled" value={totalVisits} note={`${pct(totalVisits, totalLeads)} of leads`} noteTone="soft" />
        <Stat label="Purchased" value={totalWon} note={`${pct(totalWon, totalLeads)} of leads`} noteTone="good" />
        <Stat label="Overdue follow-ups" value={totalLate} note="across the team" noteTone="bad" />
      </section>

      <Card className="flex flex-col gap-0">
        <CardHead title="How each salesperson is doing" aside={periodLabel(period)} />
        <div className="-mx-5 mt-2 overflow-x-auto">
          <table className="w-full min-w-[720px] border-collapse text-[13px]">
            <thead>
              <tr className="bg-[#FAF8F7] text-left text-ink-mute">
                <th scope="col" className="px-5 py-2.5 font-medium">Salesperson</th>
                <th scope="col" className="px-3 py-2.5 font-medium">Leads</th>
                <th scope="col" className="px-3 py-2.5 font-medium">Not contacted</th>
                <th scope="col" className="px-3 py-2.5 font-medium">Visits</th>
                <th scope="col" className="px-3 py-2.5 font-medium">Purchased</th>
                <th scope="col" className="px-3 py-2.5 text-right font-medium">Overdue</th>
                <th scope="col" className="px-5 py-2.5"><span className="sr-only">Give a task</span></th>
              </tr>
            </thead>
            <tbody>
              {team.map((t) => {
                const [initials, bg] = avatar(t.rep)
                return (
                  <tr key={t.rep} className="border-t border-line-soft">
                    <td className="px-5 py-3">
                      <span className="flex items-center gap-2.5">
                        <Avatar initials={initials} bg={bg} />
                        <span className="font-semibold">{t.rep}</span>
                      </span>
                    </td>
                    <td className="px-3 py-3">
                      <span className="flex items-center gap-2">
                        <span className="w-8 font-semibold">{t.leads}</span>
                        <span className="w-20">
                          <Bar width={barWidth(t.leads, maxLeads)} />
                        </span>
                      </span>
                    </td>
                    <td className={`px-3 py-3 font-semibold ${t.fresh ? 'text-bad' : 'text-good'}`}>{t.fresh}</td>
                    <td className="px-3 py-3">{t.visits}</td>
                    <td className="px-3 py-3 font-semibold text-good">{t.won}</td>
                    <td className="px-3 py-3 text-right">
                      {t.late ? (
                        <Pill tone="bg-[#FDE8E6] text-[#9A2A1C]">{t.late} late</Pill>
                      ) : (
                        <span className="text-ink-mute">none</span>
                      )}
                    </td>
                    <td className="px-5 py-3 text-right">
                      <button
                        type="button"
                        aria-label={`Give ${t.rep} a task`}
                        onClick={() => {
                          TASK_FOR.rep = t.rep
                          go('tasks')
                        }}
                        className="min-h-8 cursor-pointer rounded-[10px] border border-[#DCD5D1] bg-surface px-2.5 text-xs font-semibold text-ink-soft hover:border-plum hover:text-plum"
                      >
                        + Task
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {team.length === 0 ? (
            <p className="m-0 px-5 py-6 text-center text-sm text-ink-mute">
              No salespeople yet. Add them in Settings → People.
            </p>
          ) : null}
        </div>
      </Card>

      <section className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(380px,1fr))]">
        <Card className="flex flex-col gap-3">
          <CardHead
            title="Assign new leads"
            aside={
              unassigned.length > 1 && reps.length ? (
                <button
                  type="button"
                  onClick={shareOut}
                  className="min-h-9 cursor-pointer rounded-[10px] border-0 bg-rail px-3.5 text-[13px] font-semibold text-white"
                >
                  Share all {unassigned.length} evenly
                </button>
              ) : (
                `${unassigned.length} waiting`
              )
            }
          />
          {unassigned.length === 0 ? (
            <p className="m-0 border-t border-line-soft py-3 text-[13px] text-ink-mute">Every lead has a salesperson.</p>
          ) : null}
          {unassigned.length && reps.length ? (
            <>
              <p className="m-0 text-[13px] text-ink-mute">
                Type how many each salesperson gets. The oldest waiting leads go first. To pick lead by lead, use Leads.
              </p>
              {reps.map((r) => {
                const t = team.find((x) => x.rep === r)
                return (
                  <label key={r} className="flex items-center gap-3 border-t border-line-soft py-2.5">
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="text-sm font-semibold text-ink">{r}</span>
                      <span className="text-xs text-ink-mute">
                        {t?.leads ?? 0} leads · {t?.fresh ?? 0} new
                      </span>
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={unassigned.length}
                      inputMode="numeric"
                      aria-label={`Leads for ${r}`}
                      value={count[r] || ''}
                      placeholder="0"
                      onChange={(e) => setCount({ ...count, [r]: Math.max(0, Math.floor(Number(e.target.value) || 0)) })}
                      className="min-h-10 w-20 rounded-[10px] border border-[#DCD5D1] bg-surface px-2.5 text-right text-[13px] text-ink"
                    />
                  </label>
                )
              })}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line-soft pt-3">
                <span className={`text-[13px] ${asked > unassigned.length ? 'text-bad' : 'text-ink-mute'}`}>
                  {asked > unassigned.length ? `Only ${unassigned.length} waiting, you asked for ${asked}` : `${asked} of ${unassigned.length} picked`}
                </span>
                <button
                  type="button"
                  disabled={!asked || asked > unassigned.length}
                  onClick={giveCounts}
                  className="min-h-10 cursor-pointer rounded-[10px] border-0 bg-rail px-4 text-[13px] font-semibold text-white disabled:cursor-not-allowed disabled:opacity-35"
                >
                  Assign {asked || ''} leads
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
