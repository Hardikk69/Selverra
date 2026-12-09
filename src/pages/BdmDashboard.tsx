// The BDM's dashboard: the HNI / Ultra HNI pipeline, what needs them today, and events (spent vs business).
// A BDM's data already arrives scoped by the server (their own leads + every HNI lead, and those leads'
// tasks); the owner previewing as BDM gets the same view by filtering here.
import { useState } from 'react'
import type { Route } from '../components/Shell'
import { Card, CardHead, PageHead, Stat, Toast } from '../components/ui'
import { SESSION } from '../data/auth'
import { DOC, purchasesOf, useCrm } from '../data/db'
import { LEADS, OPEN_EVENT, OPEN_LEAD, TASKS, TODAY, VISITS, dayIso, saveTasks } from '../data/store'
import { STAGE_COLOR, TASK_CHIP, type Lead, type Task } from '../data/types'
import { inr } from '../lib/format'
import { presetLeadFilters } from './Leads'
import { eventTotals, type Ev } from '../data/events'

const HOUR = new Date().getHours()
const GREETING = HOUR < 12 ? 'Good morning' : HOUR < 17 ? 'Good afternoon' : 'Good evening'
const isHni = (l: Lead) => l.category === 'HNI' || l.category === 'Ultra HNI'
const CATS = ['Ultra HNI', 'HNI', 'Regular'] as const

export default function BdmDashboard({ go }: { go: (r: Route) => void }) {
  useCrm()
  /** Opens Leads filtered to a card's leads. */
  const openLeads = (f: { stage?: string }) => {
    presetLeadFilters(f)
    go('leads')
  }
  const [toast, setToast] = useState<string | null>(null)
  const me = SESSION.user!
  const preview = me.role !== 'bdm'
  const leads = preview ? LEADS.filter(isHni) : LEADS
  const hniIds = new Set(LEADS.filter(isHni).map((l) => l.id))
  const tasks = preview ? TASKS.filter((t) => t.rep === 'BDM' || (!!t.leadId && hniIds.has(t.leadId))) : TASKS
  const openLead = (id: string) => {
    OPEN_LEAD.id = id
    go('lead')
  }
  const paid = (l: Lead) => purchasesOf(DOC.leads[l.id]).reduce((n, p) => n + p.amount, 0)

  const hni = leads.filter(isHni)
  const waiting = hni.filter((l) => l.rep === 'Unassigned' || l.stage === 'New lead')
  const hniVisits = VISITS.filter((v) => hniIds.has(v.id))
  const rows = CATS.map((cat) => {
    const of = leads.filter((l) => (l.category || 'Regular') === cat)
    return {
      cat,
      leads: of.length,
      fresh: of.filter((l) => l.stage === 'New lead').length,
      visits: of.filter((l) => l.stage === 'Visit scheduled').length,
      sales: of.filter((l) => paid(l) > 0).length,
      value: of.reduce((n, l) => n + paid(l), 0),
    }
  })

  const due = tasks.filter((t) => !t.done && (t.due === 'today' || t.due === 'overdue'))
  const tick = (t: Task) => {
    const err = saveTasks(TASKS.map((x) => (x.id === t.id ? { ...x, done: true } : x)))
    setToast(err ?? `Done: ${t.title}`)
  }

  const events = (DOC.events as Ev[]).map((ev) => ({ ev, t: eventTotals(ev) }))
  const today = dayIso()
  const upcoming = events.filter((x) => x.ev.date >= today).sort((a, b) => a.ev.date.localeCompare(b.ev.date))
  const spent = events.reduce((n, x) => n + x.t.spent, 0)
  const business = events.reduce((n, x) => n + x.t.business, 0)
  // Guests from past events nobody has contacted yet.
  const followUps = events.filter((x) => x.ev.date < today).reduce((n, x) => n + x.t.guests.filter((l) => l.stage === 'New lead').length, 0)

  const link = (to: Route, text: string) => (
    <a href={`#/${to}`} onClick={(e) => (e.preventDefault(), go(to))} className="font-semibold">
      {text}
    </a>
  )

  return (
    <>
      <PageHead title={preview ? GREETING : `${GREETING}, ${me.name.split(' ')[0]}`} sub={`HNI pipeline and events · ${TODAY}`}>
      </PageHead>

      <section aria-label="HNI numbers" className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(200px,1fr))]">
        <Stat label="HNI & Ultra HNI leads" value={String(hni.length)} note={`${rows[0].leads} Ultra HNI · ${rows[1].leads} HNI`} noteTone="soft" onOpen={() => openLeads({})} />
        <Stat
          label="Waiting on you"
          value={String(waiting.length)}
          note={waiting.length ? 'Unassigned or not contacted' : 'All contacted'}
          noteTone={waiting.length ? 'bad' : 'good'}
          onOpen={() => openLeads({ stage: 'New lead' })}
        />
        <Stat label="HNI studio visits today" value={String(hniVisits.length)} note={hniVisits.map((v) => `${v.name} at ${v.time}`).join(' · ') || 'None booked'} noteTone="soft" onOpen={() => go('visits')} />
        <Stat label="HNI sales value" value={inr(rows[0].value + rows[1].value)} note={`${rows[0].sales + rows[1].sales} bought`} noteTone="good" onOpen={() => openLeads({ stage: 'Purchased' })} />
      </section>

      <div className="flex flex-wrap items-start gap-4">
        <div className="flex min-w-0 flex-[3_1_520px] flex-col gap-4">
          <Card className="overflow-x-auto p-0">
            <div className="px-5 pt-4">
              <CardHead title="Pipeline by category" aside={link('leads', 'Open leads')} />
            </div>
            <table className="w-full min-w-[520px] border-collapse text-[13px]">
              <thead>
                <tr className="bg-[#FAF8F7] text-left text-ink-mute">
                  {['Category', 'Leads', 'Not contacted', 'Visit booked', 'Bought', 'Value'].map((h, i) => (
                    <th key={h} scope="col" className={`py-2.5 font-medium ${i ? 'px-3 text-right' : 'px-5'}`}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.cat} className="border-t border-line-soft">
                    <th scope="row" className="px-5 py-3 text-left font-semibold">
                      {r.cat}
                    </th>
                    <td className="px-3 py-3 text-right">{r.leads}</td>
                    <td className={`px-3 py-3 text-right ${r.fresh ? 'font-semibold text-bad' : ''}`}>{r.fresh}</td>
                    <td className="px-3 py-3 text-right">{r.visits}</td>
                    <td className="px-3 py-3 text-right">{r.sales}</td>
                    <td className="px-3 py-3 text-right font-semibold text-good">{inr(r.value)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>

          <Card className="flex flex-col">
            <CardHead title="Needs you" aside={`${waiting.length} HNI leads`} />
            {waiting.length === 0 ? <p className="m-0 border-t border-line-soft py-3 text-[13px] text-ink-mute">Every HNI lead has been contacted.</p> : null}
            {waiting.slice(0, 8).map((l) => (
              <a
                key={l.id}
                href="#/lead"
                onClick={(e) => (e.preventDefault(), openLead(l.id))}
                className="flex items-center gap-3 border-t border-line-soft py-2.5 no-underline"
              >
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-[13px] font-semibold text-ink">
                    {l.name} <span className="font-normal text-ink-mute">· {l.category}</span>
                  </span>
                  <span className="truncate text-xs text-ink-mute">
                    {l.source} · {l.rep === 'Unassigned' ? 'Unassigned' : `with ${l.rep}`} · {l.received}
                  </span>
                </span>
                <span className="text-xs font-semibold" style={{ color: STAGE_COLOR[l.stage] }}>
                  {l.stage}
                </span>
              </a>
            ))}
          </Card>

          <Card className="flex flex-col">
            <CardHead title="Today's tasks" aside={link('tasks', 'All tasks')} />
            {due.length === 0 ? <p className="m-0 border-t border-line-soft py-3 text-[13px] text-ink-mute">Nothing due today.</p> : null}
            {due.map((t) => (
              <div key={t.id} className="flex flex-wrap items-center gap-x-3.5 gap-y-1 border-t border-line-soft py-2.5">
                <label className="flex h-7 w-7 cursor-pointer items-center justify-center">
                  <span className="sr-only">Mark done: {t.title}</span>
                  <input type="checkbox" checked={false} onChange={() => tick(t)} className="h-[18px] w-[18px] cursor-pointer accent-plum" />
                </label>
                <span className={`w-[72px] text-[13px] font-semibold ${t.due === 'overdue' ? 'text-bad' : 'text-ink'}`}>
                  {t.due === 'overdue' ? 'Overdue' : t.time}
                </span>
                <span className="flex min-w-0 flex-[1_1_240px] flex-col gap-[3px]">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className={`whitespace-nowrap rounded-md px-2 py-0.5 text-[11px] font-semibold ${TASK_CHIP[t.type]}`}>{t.type}</span>
                    <span className="text-sm font-semibold text-ink">{t.title}</span>
                  </span>
                  <span className="text-xs text-ink-soft">
                    {t.leadId ? (
                      <a href="#/lead" onClick={(e) => (e.preventDefault(), openLead(t.leadId!))} className="text-ink-soft">
                        {t.lead}
                      </a>
                    ) : (
                      t.lead
                    )}{' '}
                    · {t.context}
                  </span>
                </span>
              </div>
            ))}
          </Card>
        </div>

        <div className="flex min-w-0 flex-[2_1_320px] flex-col gap-4">
          <Card className="flex flex-col gap-2">
            <CardHead title="Events" aside={link('events', 'All events')} />
            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col">
                <span className="text-xs text-ink-mute">Spent</span>
                <span className="text-lg font-bold">{inr(spent)}</span>
              </div>
              <div className="flex flex-col">
                <span className="text-xs text-ink-mute">Business</span>
                <span className="text-lg font-bold text-good">{inr(business)}</span>
              </div>
            </div>
            <p className={`m-0 text-[13px] ${followUps ? 'font-semibold text-bad' : 'text-ink-mute'}`}>
              {followUps ? `${followUps} guests from past events not contacted yet` : 'Every past guest has been contacted'}
            </p>
          </Card>

          <Card className="flex flex-col">
            <CardHead title="Upcoming events" />
            {upcoming.length === 0 ? <p className="m-0 border-t border-line-soft py-2.5 text-[13px] text-ink-mute">None planned.</p> : null}
            {upcoming.slice(0, 5).map(({ ev, t }) => (
              <a
                key={ev.id}
                href="#/event"
                onClick={(e) => (e.preventDefault(), (OPEN_EVENT.id = ev.id), go('event'))}
                className="flex items-center gap-3 border-t border-line-soft py-2.5 no-underline"
              >
                <span className="w-[72px] shrink-0 text-xs font-semibold text-ink">
                  {new Date(ev.date + 'T00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-[13px] font-semibold text-ink">{ev.name}</span>
                  <span className="truncate text-xs text-ink-mute">
                    {t.guests.length} guests · {inr(t.spent)} spent{ev.host ? ` · ${ev.host}` : ''}
                  </span>
                </span>
              </a>
            ))}
          </Card>
        </div>
      </div>

      {toast ? <Toast text={toast} onDismiss={() => setToast(null)} /> : null}
    </>
  )
}
