import { useEffect, useState } from 'react'
import type { Route } from '../components/Shell'
import { Avatar, Bar, Card, CardHead, PageHead, PeriodChips, Pill, Stat, Toast } from '../components/ui'
import type { Period } from '../components/ui'
import { CAMPAIGNS, LEADS, OPEN_LEAD, TASKS, periodLabel, TODAY, VISITS, inPeriod, type Period as P } from '../data/store'
import { DOC, slotHours, slotOn, type Slot } from '../data/db'
import { presetLeadFilters } from './Leads'
import { SOURCES, avatar, type Lead, type Role } from '../data/types'
import { listUsers, SESSION, setMembers, updateUser, type User } from '../data/auth'
import { barWidth, inr } from '../lib/format'

export default function Dashboard({
  role,
  go,
}: {
  role: Role
  go: (r: Route) => void
}) {
  const [period, setPeriod] = useState<Period>('all')
  const inP = LEADS.filter((l) => inPeriod(l, period))
  const counts = SOURCES.map((s) => inP.filter((l) => l.source === s).length)
  const max = Math.max(...counts) || 1
  const fresh = LEADS.filter((l) => l.stage === 'New lead')
  const unassigned = fresh.filter((l) => l.rep === 'Unassigned').length
  const visits = inP.filter((l) => l.stage === 'Visit scheduled').length
  const running = CAMPAIGNS.filter((c) => c.status === 'Active')
  const leadCampaigns = running.filter((c) => c.leads !== null).length
  // Money view, owner only. Campaign figures come from Meta for the whole synced range, not the period chips.
  const spend = CAMPAIGNS.reduce((a, c) => a + c.spend, 0)
  const metaLeads = CAMPAIGNS.reduce((a, c) => a + (c.leads ?? 0), 0)
  const won = LEADS.filter((l) => l.stage === 'Purchased').length
  const byCost = CAMPAIGNS.filter((c) => c.leads)
    .map((c) => ({ ...c, cpl: c.spend / c.leads! }))
    .sort((a, b) => a.cpl - b.cpl)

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
  /** Opens Leads filtered to this card's leads, over the period the chips show. */
  const openLeads = (f: { stage?: string } = {}) => () => {
    presetLeadFilters({ ...periodFilter(period), ...f })
    go('leads')
  }

  return (
    <>
      <PageHead title="Dashboard" sub={TODAY}>
        <PeriodChips value={period} onChange={setPeriod} />
      </PageHead>

      <section
        aria-label="Key numbers"
        className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(220px,1fr))]"
      >
        <Stat
          label="Ad spend"
          value={inr(spend)}
          note={metaLeads ? `${inr(spend / metaLeads)} per lead · ${won} purchased` : `${won} purchased`}
          noteTone="soft"
          onOpen={() => go('campaigns')}
        />
        <Stat
          label="Campaigns running"
          value={running.length}
          note={`${leadCampaigns} bring leads · ${running.length - leadCampaigns} awareness only · ${CAMPAIGNS.length - running.length} paused`}
          noteTone="soft"
          onOpen={() => go('campaigns')}
        />
        <Stat label={`Leads ${periodLabel(period)}`} value={inP.length} onOpen={openLeads()} />
        <Stat label={`Studio visits scheduled ${periodLabel(period)}`} value={visits} onOpen={() => go('visits')} />
        <Stat
          label="Not contacted yet"
          value={fresh.length}
          note={`${unassigned} not assigned to anyone`}
          noteTone="bad"
          onOpen={() => {
            presetLeadFilters({ stage: 'New lead' })
            go('leads')
          }}
        />
      </section>

      <section className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(380px,1fr))]">
        <Card className="flex flex-col gap-3">
          <CardHead title="Today's studio visits" aside={`${VISITS.length} scheduled`} />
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
                    OPEN_LEAD.id = v.id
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

        <BookingsCard go={go} />

        <Card className="flex flex-col gap-3">
          <CardHead title="Where leads came from" aside={periodLabel(period)} />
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

        {SESSION.user!.role === 'owner' && role === 'owner' ? <TeamsCard leads={inP} /> : null}

        <Card className="flex flex-col gap-3">
          <CardHead title="Cost per lead by campaign" aside={link('campaigns', 'All campaigns →')} />
          {byCost.length === 0 ? (
            <p className="m-0 border-t border-line-soft py-3 text-[13px] text-ink-mute">No campaign has brought leads yet.</p>
          ) : null}
          {byCost.slice(0, 6).map((c) => (
            <div key={c.id} className="flex items-center gap-3 border-t border-line-soft py-2.5 text-[13px]">
              <span className="min-w-0 flex-1 truncate font-semibold" title={c.name}>{c.name}</span>
              <span className="text-ink-mute">{c.leads} leads · {inr(c.spend)}</span>
              <span className="w-20 text-right font-semibold">{inr(c.cpl)}</span>
            </div>
          ))}
        </Card>
      </section>
    </>
  )
}

/** Local YYYY-MM-DD for today plus n days. */
const dayAt = (n: number) => {
  const d = new Date()
  d.setDate(d.getDate() + n)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const DAY_LABEL = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })

/** The next 7 days of the calendar: booked studio visits and the owner's blocked time. */
function BookingsCard({ go }: { go: (r: Route) => void }) {
  const days = Array.from({ length: 7 }, (_, i) => dayAt(i))
  const visits = TASKS.filter((t) => t.type === 'Studio visit' && !t.done && t.date && days.includes(t.date))
  const slots = (DOC.slots as Slot[]).filter((x) => days.some((d) => slotOn(x, d)))
  const total = visits.length + slots.length
  return (
    <Card className="flex flex-col gap-3">
      <CardHead
        title="Calendar: next 7 days"
        aside={
          <a
            href="#/calendar"
            onClick={(e) => {
              e.preventDefault()
              go('calendar')
            }}
            className="text-[13px] font-semibold"
          >
            Open calendar →
          </a>
        }
      />
      {total === 0 ? <p className="m-0 border-t border-line-soft py-3 text-[13px] text-ink-mute">Nothing booked or blocked this week.</p> : null}
      {days.map((d, i) => {
        const items = [
          ...slots.filter((x) => slotOn(x, d)).map((x) => ({ key: x.id, at: slotHours(x, d), busy: true, text: `${x.by || SESSION.user!.name} busy ${slotHours(x, d)}${x.note ? ` · ${x.note}` : ''}`, leadId: '' })),
          ...visits.filter((t) => t.date === d).map((t) => ({ key: t.id, at: t.at ?? '', busy: false, text: `${t.lead} · with ${t.rep}`, leadId: t.leadId ?? '' })),
        ].sort((a, b) => a.at.localeCompare(b.at))
        if (!items.length) return null
        return (
          <div key={d} className="flex gap-3.5 border-t border-line-soft py-2.5">
            <span className="w-[92px] shrink-0 text-[13px] font-semibold">{i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : DAY_LABEL.format(new Date(d + 'T00:00'))}</span>
            <ul className="m-0 flex min-w-0 flex-1 list-none flex-col gap-1.5 p-0">
              {items.map((x) => (
                <li
                  key={x.key}
                  className={`flex items-center gap-2 rounded-lg px-2 py-1 text-[13px] ${
                    x.busy ? 'bg-[repeating-linear-gradient(135deg,#F3EFEC_0_6px,#FBF9F8_6px_12px)] text-ink-soft' : 'bg-[#F4F0FA] text-ink'
                  }`}
                >
                  <span className="w-11 shrink-0 font-semibold tabular-nums">{x.at || '—'}</span>
                  {x.leadId ? (
                    <a
                      href="#/lead"
                      onClick={(e) => {
                        e.preventDefault()
                        OPEN_LEAD.id = x.leadId
                        go('lead')
                      }}
                      className="min-w-0 truncate text-ink no-underline"
                    >
                      {x.text}
                    </a>
                  ) : (
                    <span className="min-w-0 truncate">{x.text}</span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )
      })}
    </Card>
  )
}

/**
 * Owner only: each manager with the salespeople under them and how their leads are doing.
 * A salesperson's Manager box moves them to another manager (or to none) on the spot.
 */
function TeamsCard({ leads }: { leads: Lead[] }) {
  const [users, setUsers] = useState<User[] | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const load = () => listUsers().then((u) => (setUsers(u), setMembers(u)), (e: Error) => setToast(`Could not load the team: ${e.message}`))
  useEffect(() => void load(), [])
  if (!users) return null
  const sales = users.filter((u) => u.role === 'sales' && u.active)
  const mgrs = users.filter((u) => u.role === 'manager' && u.active)
  const groups = [...mgrs.map((m) => ({ id: m.id, name: m.name })), { id: '', name: 'No manager' }]
  const stats = (names: string[]) => {
    const mine = leads.filter((l) => names.includes(l.rep))
    return `${mine.length} leads · ${mine.filter((l) => l.stage === 'Purchased').length} purchased`
  }
  const move = (u: User, managerId: string) =>
    updateUser(u.id, { managerId }).then(
      () => (setToast(`${u.name} now reports to ${mgrs.find((m) => m.id === managerId)?.name ?? 'no manager'}.`), load()),
      (e: Error) => setToast(e.message),
    )

  return (
    <Card className="flex flex-col gap-3">
      <CardHead title="Managers and their teams" aside={`${mgrs.length} managers · ${sales.length} salespeople`} />
      {groups.map((g) => {
        const team = sales.filter((u) => (g.id ? u.managerId === g.id : !mgrs.some((m) => m.id === u.managerId)))
        if (!g.id && !team.length) return null
        return (
          <div key={g.id || 'none'} className="flex flex-col gap-1.5 border-t border-line-soft pt-3">
            <div className="flex items-baseline justify-between gap-2 text-[13px]">
              <span className="font-semibold">{g.name}</span>
              <span className="text-ink-mute">{stats([g.name, ...team.map((u) => u.name)])}</span>
            </div>
            {team.length === 0 ? <span className="text-xs text-ink-mute">No salespeople yet. Pick this manager in a salesperson's box below.</span> : null}
            {team.map((u) => {
              const [initials, bg] = avatar(u.name)
              return (
                <div key={u.id} className="flex items-center gap-2.5 text-[13px]">
                  <Avatar initials={initials} bg={bg} />
                  <span className="min-w-0 flex-1 truncate">{u.name}</span>
                  <span className="text-xs text-ink-mute">{leads.filter((l) => l.rep === u.name).length} leads</span>
                  <select
                    aria-label={`${u.name}'s manager`}
                    value={mgrs.some((m) => m.id === u.managerId) ? u.managerId : ''}
                    onChange={(e) => void move(u, e.target.value)}
                    className="min-h-8 rounded-[8px] border border-[#DCD5D1] bg-surface px-2 text-xs text-ink"
                  >
                    <option value="">No manager</option>
                    {mgrs.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </div>
              )
            })}
          </div>
        )
      })}
      {toast ? <Toast text={toast} onDismiss={() => setToast(null)} /> : null}
    </Card>
  )
}

/** The Leads date filter matching a dashboard period. */
export function periodFilter(p: P) {
  if (p.includes('~')) {
    const [from, to] = p.split('~')
    return { date: 'Custom range', from, to }
  }
  return { date: ({ today: 'Today', week: 'This week', month: 'This month' } as Record<string, string>)[p] ?? 'All time' }
}
