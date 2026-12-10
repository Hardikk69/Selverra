import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { Route } from '../components/Shell'
import { Card, Collapsible, DayInput, PageHead, Segmented, Select, Toast } from '../components/ui'
import { SESSION } from '../data/auth'
import { getProfile, useCrmStore } from '../data/crm'
import { DOC, save, slotHours, slotOn, useCrm, type Slot } from '../data/db'
import { LEADS, MEMBERS, OPEN_LEAD, SALESPEOPLE, TASKS, saveTasks, taskWhen } from '../data/store'
import { STAGES, TASK_CHIP, type Task, type TaskType } from '../data/types'

const NOW = new Date()
const TODAY = new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate())

/** Local YYYY-MM-DD. Not toISOString(), which shifts to UTC and moves the
 *  date for anyone east of Greenwich. */
const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

const addDays = (d: Date, n: number) =>
  new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)

/** Monday-start week containing `d`. */
function weekStart(d: Date) {
  const dow = d.getDay()
  return addDays(d, dow === 0 ? -6 : 1 - dow)
}

/** Which date a task sits on. Upcoming tasks carry the day-of-month in their
 *  time string ("Sat 14 · 12:00 PM"); everything else is due today. The day is
 *  taken as this month. */
function dateOf(t: Task): string {
  if (t.date) return t.date
  if (t.due !== 'upcoming') return iso(TODAY)
  const n = Number(t.time.match(/\d+/)?.[0])
  return Number.isFinite(n) ? iso(new Date(TODAY.getFullYear(), TODAY.getMonth(), n)) : iso(TODAY)
}

const timeOf = (t: Task) => t.at ?? (t.due === 'upcoming' ? t.time.split('· ')[1] ?? t.time : t.time)

/** Minutes past midnight, for sorting a day's tasks into real clock order. */
function minutesOf(t: Task) {
  const m = timeOf(t).match(/(\d+):(\d+)\s*(AM|PM)/i)
  if (!m) return 0
  const h = Number(m[1]) % 12
  return (h + (/pm/i.test(m[3]) ? 12 : 0)) * 60 + Number(m[2])
}

/** Compact "11 AM" / "12:30 PM" — the month cells and the agenda rail drop ":00". */
const shortTime = (t: Task) => timeOf(t).replace(':00', '')

/** What the "Show" filter can narrow the calendar to. "New leads count" is the grey per-day total, not a
 *  task type, so it carries no types. */
const LAYERS: { id: string; label: string; types?: TaskType[] }[] = [
  { id: 'visits', label: 'Studio visits', types: ['Studio visit'] },
  { id: 'calls', label: 'Calls', types: ['Call'] },
  { id: 'messages', label: 'Messages', types: ['Message'] },
  { id: 'tasks', label: 'Follow-ups & tasks', types: ['Follow-up', 'Other'] },
  { id: 'future', label: 'Future contact', types: ['Future contact'] },
  { id: 'leads', label: 'New leads count' },
  { id: 'busy', label: 'Owner busy time' },
  { id: 'dates', label: 'Birthdays & anniversaries' },
]

/** A client's birthday or anniversary, repeating every year on its month and day. */
type KeyDate = { leadId: string; name: string; rep: string; kind: 'Birthday' | 'Anniversary'; md: string; year: string }

const MONTH_FMT = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric' })
const DAY_FULL_FMT = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })
const WEEK_FMT = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long' })
const DAY_FMT = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric' })
const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const DATES = ['All time', 'Today', 'This week', 'This month', 'Custom range']

/** The from and to days (YYYY-MM-DD, '' = open) a Date choice covers. */
function rangeOf(date: string, from: string, to: string): [string, string] {
  if (date === 'Today') return [iso(TODAY), iso(TODAY)]
  if (date === 'This week') return [iso(weekStart(TODAY)), iso(addDays(weekStart(TODAY), 6))]
  if (date === 'This month') return [iso(new Date(TODAY.getFullYear(), TODAY.getMonth(), 1)), iso(new Date(TODAY.getFullYear(), TODAY.getMonth() + 1, 0))]
  if (date === 'Custom range') return [from, to]
  return ['', '']
}

export default function Calendar({ go }: { go: (r: Route) => void }) {
  // Rebuilt on every CRM change, so leads added this session count and filter too.
  const v = useCrm()
  const mods = useCrmStore()
  const { NEW_LEADS, byLead } = useMemo(() => {
    /** Per-day new-lead counts, keyed by local YYYY-MM-DD; days left out had none. */
    const NEW_LEADS = new Map<string, number>()
    for (const l of LEADS) {
      const k = iso(new Date(l.created))
      NEW_LEADS.set(k, (NEW_LEADS.get(k) ?? 0) + 1)
    }
    const ids = new Map(LEADS.map((l) => [l.id, l]))
    const names = new Map(LEADS.map((l) => [l.name, l]))
    /** The task's lead: by id, or by name for older tasks without one. */
    const byLead = (t: Task) => (t.leadId ? ids.get(t.leadId) : undefined) ?? names.get(t.lead)
    return { NEW_LEADS, byLead }
  }, [v])
  /** Birthdays and anniversaries saved on the leads this user sees (lead page → contact card). */
  const keyDates = useMemo(() => {
    const out: KeyDate[] = []
    const me = SESSION.user!
    for (const l of LEADS) {
      if (me.role === 'sales' && l.rep !== me.name) continue
      const p = getProfile(l.id)
      const c = DOC.leads[l.id]?.contact
      for (const [kind, d] of [['Birthday', p.birthday || c?.birthday], ['Anniversary', p.anniversary || p.weddingDate || c?.anniversary]] as const)
        if (d && /^\d{4}-\d{2}-\d{2}$/.test(d)) out.push({ leadId: l.id, name: l.name, rep: l.rep, kind, md: d.slice(5), year: d.slice(0, 4) })
    }
    return out
  }, [v, mods])
  const [toast, setToast] = useState<string | null>(null)
  const [view, setView] = useState<'month' | 'week' | 'day'>('month')
  const [cursor, setCursor] = useState(TODAY)
  const [selected, setSelected] = useState(iso(TODAY))
  const [f, setF] = useState({ show: 'Everything', stage: 'All', status: 'All', rep: 'All', date: 'All time', from: '', to: '' })
  const [lo, hi] = rangeOf(f.date, f.from, f.to)
  // "Show" narrows the calendar to one kind of item; everything else is switched off.
  const off: Record<string, boolean> = f.show === 'Everything' ? {} : Object.fromEntries(LAYERS.filter((l) => l.label !== f.show).map((l) => [l.id, true]))
  // Owner or manager changing a task on the selected day: its title, date and time.
  const [editing, setEditing] = useState<{ id: string; title: string; date: string; at: string } | null>(null)
  const boss = SESSION.user?.role === 'owner' || SESSION.user?.role === 'manager'
  const owner = SESSION.user?.role === 'owner'
  // The owner's busy times: the owner sets them, managers see them to book client visits around them.
  const slots = DOC.slots as Slot[]
  /** Older busy times carry no name: they were the owner's. */
  const ownerName = MEMBERS.find((m) => m.role === 'Owner')?.name || (owner ? SESSION.user!.name : 'Owner')
  const [blocking, setBlocking] = useState<Slot | null>(null)
  const inRange = (key: string) => (!lo || key >= lo) && (!hi || key <= hi)
  const slotsOn = (key: string) =>
    off.busy || !inRange(key) ? [] : slots.filter((x) => slotOn(x, key)).sort((a, b) => slotHours(a, key).localeCompare(slotHours(b, key)))
  const datesOn = (key: string) =>
    off.dates || !inRange(key) ? [] : keyDates.filter((k) => k.md === key.slice(5) && (f.rep === 'All' || k.rep === f.rep))
  const saveSlot = (e: React.FormEvent) => {
    e.preventDefault()
    if (!blocking) return
    const err = save([{ t: 'slot', slot: blocking }])
    if (err) return setToast(err)
    setBlocking(null)
    setToast(`Reserved ${blocking.date} ${blocking.from} – ${blocking.endDate || blocking.date} ${blocking.to}. The owner and managers see it on their calendar.`)
  }
  const [over, setOver] = useState<string | null>(null)

  const set = (k: keyof typeof f) => (v: string) => setF((p) => ({ ...p, [k]: v }))
  const dayKey = dateOf
  const showLeads = !off.leads

  /** Every task that passes the legend and the filter row. The lead-side
   *  filters only narrow tasks whose lead is in the CRM; a task for a
   *  lead we do not hold stays visible rather than vanishing silently. */
  const items = useMemo(() => {
    const hidden = new Set(LAYERS.filter((l) => off[l.id]).flatMap((l) => l.types ?? []))
    return TASKS.filter((t) => {
      // Overdue work has no date of its own — it belongs on the Tasks page, not
      // stacked onto today's agenda.
      if (t.due === 'overdue') return false
      if (hidden.has(t.type)) return false
      if ((lo && dateOf(t) < lo) || (hi && dateOf(t) > hi)) return false
      if (f.rep !== 'All' && t.rep !== f.rep) return false
      const l = byLead(t)
      if (!l) return true
      return (f.stage === 'All' || l.stage === f.stage) && (f.status === 'All' || l.status === f.status)
    })
  }, [f, lo, hi, v])

  /** Day key to that day's tasks, clock-ordered. */
  const byDay = useMemo(() => {
    const m = new Map<string, Task[]>()
    for (const t of items) {
      const k = dateOf(t)
      const list = m.get(k)
      if (list) list.push(t)
      else m.set(k, [t])
    }
    for (const list of m.values()) list.sort((a, b) => minutesOf(a) - minutesOf(b))
    return m
  }, [items])

  /** The six Monday-start weeks that cover the month on show, so the grid keeps
   *  one shape and the edge days of the neighbouring months fill in. */
  const grid = useMemo(() => {
    const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1)
    const start = weekStart(first)
    return Array.from({ length: 42 }, (_, i) => addDays(start, i))
  }, [cursor])

  const weekDays = useMemo(
    () => Array.from({ length: 7 }, (_, i) => addDays(weekStart(cursor), i)),
    [cursor],
  )

  const visibleDays = view === 'month' ? grid : view === 'week' ? weekDays : [cursor]

  /** Counts in the footer follow whatever range is on show. */
  const rangeItems = useMemo(() => {
    const keys = new Set(visibleDays.map(iso))
    return items.filter((t) => keys.has(dayKey(t)))
  }, [items, visibleDays])

  const agenda = byDay.get(selected) ?? []
  const selDate = new Date(`${selected}T00:00:00`)
  const isToday = selected === iso(TODAY)
  const selLeads = showLeads ? NEW_LEADS.get(selected) : undefined

  const step = (n: number) =>
    setCursor((d) =>
      view === 'month'
        ? new Date(d.getFullYear(), d.getMonth() + n, 1)
        : addDays(d, n * (view === 'week' ? 7 : 1)),
    )

  const drop = (key: string) => (e: React.DragEvent) => {
    e.preventDefault()
    const id = e.dataTransfer.getData('text/plain')
    setOver(null)
    const t = TASKS.find((x) => x.id === id)
    if (!t || dateOf(t) === key) return
    // Saved like any reschedule, so it stays put after a refresh and shows on every device.
    const err = saveTasks(TASKS.map((x) => (x.id === id ? { ...x, date: key, at: x.at ?? '11:00' } : x)))
    if (err) setToast(err)
  }

  const rangeLabel =
    view === 'month'
      ? MONTH_FMT.format(cursor)
      : view === 'week'
        ? `${WEEK_FMT.format(weekDays[0])} – ${WEEK_FMT.format(weekDays[6])} ${weekDays[6].getFullYear()}`
        : DAY_FULL_FMT.format(cursor)

  const visits = rangeItems.filter((t) => t.type === 'Studio visit').length

  return (
    <>
      <PageHead
        title="Calendar"
        sub="Visits, calls, messages, tasks and future-contact dates land here on their own"
      >
        <div role="group" aria-label="Change range" className="flex items-center gap-1">
          <button
            type="button"
            aria-label="Previous"
            onClick={() => step(-1)}
            className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-[10px] border border-line bg-surface text-ink-soft"
          >
            <ChevronLeft size={16} />
          </button>
          <span className="min-w-[150px] px-1 text-center text-[15px] font-bold text-ink">
            {rangeLabel}
          </span>
          <button
            type="button"
            aria-label="Next"
            onClick={() => step(1)}
            className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-[10px] border border-line bg-surface text-ink-soft"
          >
            <ChevronRight size={16} />
          </button>
          <button
            type="button"
            onClick={() => {
              setCursor(TODAY)
              setSelected(iso(TODAY))
            }}
            className="ml-1.5 min-h-10 cursor-pointer rounded-[10px] border border-line bg-surface px-3.5 text-[13px] font-semibold text-ink"
          >
            Today
          </button>
        </div>
        <Segmented
          label="Calendar view"
          value={view}
          onChange={setView}
          options={[
            { id: 'month', label: 'Month' },
            { id: 'week', label: 'Week' },
            { id: 'day', label: 'Day' },
          ]}
        />
      </PageHead>

      <Collapsible id="calendar.filters" title="Filters" aside={`${rangeItems.length} booked · ${visits} studio visits`}>
        <div className="flex flex-wrap items-end gap-3">
          <Select label="Show" value={f.show} options={['Everything', ...LAYERS.map((l) => l.label)]} onChange={set('show')} />
          <Select label="Stage" value={f.stage} options={['All', ...STAGES]} onChange={set('stage')} />
          <Select label="Status" value={f.status} options={['All', 'Hot', 'Warm', 'Cold']} onChange={set('status')} />
          <Select label="Salesperson" value={f.rep} options={['All', 'Unassigned', ...SALESPEOPLE]} onChange={set('rep')} />
          <Select label="Date" value={f.date} options={DATES} onChange={set('date')} />
          {/* Custom date range: picking a start jumps there. */}
          {f.date === 'Custom range' ? (
            <>
              <div className="w-40">
                <DayInput
                  label="From"
                  value={f.from}
                  max={f.to}
                  onChange={(d) => {
                    set('from')(d)
                    if (d) {
                      setCursor(new Date(`${d}T00:00:00`))
                      setSelected(d)
                    }
                  }}
                />
              </div>
              <div className="w-40">
                <DayInput label="To" value={f.to} min={f.from} onChange={set('to')} />
              </div>
            </>
          ) : null}
        </div>
      </Collapsible>

      <div className="grid gap-4 [grid-template-columns:minmax(0,1fr)] xl:[grid-template-columns:minmax(0,1fr)_360px]">
        <Card className="overflow-x-auto">
          <div className="min-w-[640px]">
            {view === 'day' ? null : (
              <div className="grid [grid-template-columns:repeat(7,minmax(0,1fr))]">
                {DOW.map((d) => (
                  <span key={d} className="px-2 pb-2 text-[11px] font-semibold text-ink-mute">
                    {d}
                  </span>
                ))}
              </div>
            )}

            <div
              className={`grid gap-px bg-line-soft ${
                view === 'day'
                  ? '[grid-template-columns:minmax(0,1fr)]'
                  : '[grid-template-columns:repeat(7,minmax(0,1fr))]'
              } ${view === 'month' ? '[grid-auto-rows:minmax(96px,auto)]' : ''}`}
            >
              {visibleDays.map((d) => {
                const key = iso(d)
                const dayItems = byDay.get(key) ?? []
                const shown = view === 'month' ? dayItems.slice(0, 4) : dayItems
                const extra = dayItems.length - shown.length
                const today = key === iso(TODAY)
                const inMonth = view === 'month' ? d.getMonth() === cursor.getMonth() : true
                const leads = inMonth ? NEW_LEADS.get(key) : undefined
                const weekend = d.getDay() === 0 || d.getDay() === 6
                return (
                  <button
                    key={key}
                    type="button"
                    aria-label={DAY_FMT.format(d)}
                    aria-pressed={key === selected}
                    onClick={() => setSelected(key)}
                    onDragOver={(e) => {
                      e.preventDefault()
                      e.dataTransfer.dropEffect = 'move'
                      if (over !== key) setOver(key)
                    }}
                    onDragLeave={(e) => {
                      if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null)
                    }}
                    onDrop={drop(key)}
                    className={`flex cursor-pointer flex-col items-stretch gap-1 border-0 p-1.5 text-left ${
                      view === 'month' ? 'min-h-[96px]' : 'min-h-[220px]'
                    } ${inMonth ? 'bg-surface' : 'bg-well/60'} ${
                      key === selected ? 'outline-2 -outline-offset-2 outline-plum' : ''
                    } ${over === key ? 'outline-2 outline-dashed outline-plum' : ''}`}
                  >
                    <span className="flex items-center justify-between gap-1">
                      <span
                        className={`flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1 text-[11px] ${
                          today
                            ? 'bg-plum font-bold text-white'
                            : !inMonth
                              ? 'font-semibold text-ink-mute'
                              : weekend
                                ? 'font-bold text-[#9A2A1C]'
                                : 'font-bold text-ink'
                        }`}
                      >
                        {d.getDate()}
                      </span>
                      {showLeads && leads ? (
                        <span className="text-[10px] font-semibold text-ink-mute">{leads} new</span>
                      ) : null}
                    </span>

                    {slotsOn(key).map((x) => (
                      <span
                        key={x.id}
                        title={`${x.by || ownerName} busy ${slotHours(x, key)}${x.note ? ` · ${x.note}` : ''}`}
                        className="block truncate rounded border border-dashed border-[#B8AEA9] bg-[repeating-linear-gradient(135deg,#F3F0EE_0_4px,#E9E4E1_4px_8px)] px-1 py-0.5 text-[10px] font-semibold text-ink-soft"
                      >
                        {x.by || ownerName} · {slotHours(x, key)}
                      </span>
                    ))}
                    {datesOn(key).map((k) => (
                      <span
                        key={k.leadId + k.kind}
                        title={`${k.name}'s ${k.kind.toLowerCase()}`}
                        className="block truncate rounded bg-[#FBEFD9] px-1 py-0.5 text-[10px] font-semibold text-[#7A5A1F]"
                      >
                        {k.kind === 'Birthday' ? '🎂' : '💍'} {k.name}
                      </span>
                    ))}
                    {shown.map((t) => (
                      <span
                        key={t.id}
                        draggable
                        onDragStart={(e) => {
                          e.dataTransfer.setData('text/plain', t.id)
                          e.dataTransfer.effectAllowed = 'move'
                        }}
                        onDragEnd={() => setOver(null)}
                        className={`block cursor-grab truncate rounded px-1 py-0.5 text-[10px] font-semibold active:cursor-grabbing ${TASK_CHIP[t.type]}`}
                      >
                        {shortTime(t)} {t.lead}
                      </span>
                    ))}

                    {extra > 0 ? (
                      <span className="px-1 text-[10px] font-semibold text-ink-mute">
                        +{extra} more
                      </span>
                    ) : null}
                  </button>
                )
              })}
            </div>
          </div>
        </Card>

        <Card className="flex max-h-[calc(100vh-2.5rem)] min-h-0 flex-col xl:sticky xl:top-5">
          <header className="shrink-0 pb-2">
            <h2 className="m-0 text-[15px] font-bold">
              {DAY_FULL_FMT.format(selDate)}
              {isToday ? ' · today' : ''}
            </h2>
            <p className="mt-1 mb-0 text-xs text-ink-mute">
              {agenda.filter((t) => t.type === 'Studio visit').length} visits ·{' '}
              {agenda.filter((t) => t.type === 'Call').length} calls ·{' '}
              {agenda.filter((t) => t.type !== 'Studio visit' && t.type !== 'Call').length} tasks
              {selLeads ? ` · ${selLeads} new leads came in` : ''}
            </p>
          </header>

          <div className="no-bar min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {datesOn(selected).map((k) => (
            <article key={k.leadId + k.kind} className="flex items-start border-t border-line-soft py-2.5">
              <span className="w-[66px] shrink-0 pt-0.5 pr-3 text-[11px] font-semibold text-ink-soft">All day</span>
              <div className="flex min-w-0 flex-col gap-1 border-l border-line-soft pl-3">
                <span className="w-fit rounded bg-[#FBEFD9] px-1.5 py-0.5 text-[10px] font-semibold text-[#7A5A1F]">{k.kind}</span>
                <button
                  type="button"
                  onClick={() => {
                    OPEN_LEAD.id = k.leadId
                    go('lead')
                  }}
                  className="w-fit cursor-pointer border-0 bg-transparent p-0 text-left text-[13px] font-semibold text-ink"
                >
                  {k.name}
                </button>
                <span className="text-[11px] text-ink-mute">
                  Since {k.year} · {k.rep}
                </span>
              </div>
            </article>
          ))}
          {slotsOn(selected).map((x) => (
            <article key={x.id} className="flex items-start border-t border-line-soft py-2.5">
              <span className="w-[66px] shrink-0 pt-0.5 pr-3 text-[11px] font-semibold text-ink-soft">{slotHours(x, selected).replace(/–.*/, '')}</span>
              <div className="flex min-w-0 flex-col gap-1 border-l border-dashed border-[#B8AEA9] pl-3">
                <span className="w-fit rounded bg-[#EFEEED] px-1.5 py-0.5 text-[10px] font-semibold text-[#52504D]">{x.by || ownerName} busy</span>
                <span className="text-[13px] font-semibold text-ink">
                  {x.endDate && x.endDate !== x.date ? `${x.date} ${x.from} – ${x.endDate} ${x.to}` : `${x.from}–${x.to}`}
                  {x.note ? ` · ${x.note}` : ''}
                </span>
                {owner || x.by === SESSION.user!.name ? (
                  <span className="flex gap-3 text-[11px] font-semibold">
                    <button type="button" onClick={() => setBlocking(x)} className="cursor-pointer border-0 bg-transparent p-0 text-plum underline">
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => setToast(save([{ t: 'unslot', id: x.id }]) ?? 'Time freed.')}
                      className="cursor-pointer border-0 bg-transparent p-0 text-bad underline"
                    >
                      Free this time
                    </button>
                  </span>
                ) : (
                  <span className="text-[11px] text-ink-mute">Book client visits with {x.by || ownerName} outside this time.</span>
                )}
              </div>
            </article>
          ))}
          {boss && blocking ? (
            <form onSubmit={saveSlot} className="flex flex-wrap items-end gap-1.5 border-t border-line-soft py-3">
              <span className="w-full text-xs font-semibold text-ink">Reserve my time ({SESSION.user!.name}) · the owner and managers see it</span>
              <span className="w-10 text-[11px] text-ink-mute">From</span>
              <input
                type="date"
                aria-label="Start date"
                required
                value={blocking.date}
                onChange={(e) => setBlocking({ ...blocking, date: e.target.value, endDate: blocking.endDate && blocking.endDate < e.target.value ? e.target.value : blocking.endDate })}
                className="min-h-8 rounded-lg border border-line bg-surface px-2 text-xs"
              />
              <input
                type="time"
                aria-label="Start time"
                required
                value={blocking.from}
                onChange={(e) => setBlocking({ ...blocking, from: e.target.value })}
                className="min-h-8 rounded-lg border border-line bg-surface px-2 text-xs"
              />
              <span className="w-full" />
              <span className="w-10 text-[11px] text-ink-mute">To</span>
              <input
                type="date"
                aria-label="End date"
                required
                min={blocking.date}
                value={blocking.endDate || blocking.date}
                onChange={(e) => setBlocking({ ...blocking, endDate: e.target.value })}
                className="min-h-8 rounded-lg border border-line bg-surface px-2 text-xs"
              />
              <input
                type="time"
                aria-label="End time"
                required
                value={blocking.to}
                onChange={(e) => setBlocking({ ...blocking, to: e.target.value })}
                className="min-h-8 rounded-lg border border-line bg-surface px-2 text-xs"
              />
              <input
                aria-label="Note"
                placeholder="Note (optional)"
                value={blocking.note}
                onChange={(e) => setBlocking({ ...blocking, note: e.target.value })}
                className="min-h-8 w-full rounded-lg border border-line bg-surface px-2 text-xs"
              />
              <button type="submit" className="min-h-8 cursor-pointer rounded-lg border-0 bg-ink px-3 text-xs font-semibold text-white">
                Save
              </button>
              <button type="button" onClick={() => setBlocking(null)} className="min-h-8 cursor-pointer rounded-lg border border-line bg-surface px-3 text-xs">
                Cancel
              </button>
            </form>
          ) : null}
          {agenda.length === 0 && !slotsOn(selected).length && !datesOn(selected).length ? (
            <p className="m-0 border-t border-line-soft py-4 text-xs text-ink-mute">
              Nothing booked on this day
            </p>
          ) : (
            agenda.map((t) => (
              <article key={t.id} className="flex items-start border-t border-line-soft py-2.5">
                <span className="w-[66px] shrink-0 pt-0.5 pr-3 text-[11px] font-semibold text-ink-soft">
                  {shortTime(t)}
                </span>
                <div className="flex min-w-0 flex-col gap-1 border-l border-line-soft pl-3">
                  <span
                    className={`w-fit whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] font-semibold ${TASK_CHIP[t.type]}`}
                  >
                    {t.type}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const l = byLead(t)
                      if (!l) return setToast(`${t.lead} is not in your leads.`)
                      OPEN_LEAD.id = l.id
                      go('lead')
                    }}
                    className="w-fit cursor-pointer border-0 bg-transparent p-0 text-left text-[13px] font-semibold text-ink"
                  >
                    {t.title}
                  </button>
                  <span className="text-[11px] text-ink-mute">
                    <span className="text-plum underline">{t.lead}</span> · {t.context} · {t.rep}
                  </span>
                  {boss && editing?.id === t.id ? (
                    <form
                      className="flex flex-wrap items-end gap-1.5"
                      onSubmit={(e) => {
                        e.preventDefault()
                        const title = editing.title.trim() || t.title
                        const err = saveTasks(
                          TASKS.map((x) => (x.id === t.id ? { ...x, title, date: editing.date, at: editing.at, ...taskWhen(editing.date, editing.at) } : x)),
                        )
                        if (err) return setToast(err)
                        setEditing(null)
                        setSelected(editing.date)
                        setToast('Task updated.')
                      }}
                    >
                      <input
                        aria-label="Title"
                        required
                        value={editing.title}
                        onChange={(e) => setEditing({ ...editing, title: e.target.value })}
                        className="min-h-8 w-full rounded-lg border border-line bg-surface px-2 text-xs"
                      />
                      <input
                        type="date"
                        aria-label="Date"
                        required
                        value={editing.date}
                        onChange={(e) => setEditing({ ...editing, date: e.target.value })}
                        className="min-h-8 rounded-lg border border-line bg-surface px-2 text-xs"
                      />
                      <input
                        type="time"
                        aria-label="Time"
                        required
                        value={editing.at}
                        onChange={(e) => setEditing({ ...editing, at: e.target.value })}
                        className="min-h-8 rounded-lg border border-line bg-surface px-2 text-xs"
                      />
                      <button type="submit" className="min-h-8 cursor-pointer rounded-lg border-0 bg-ink px-3 text-xs font-semibold text-white">
                        Save
                      </button>
                      <button type="button" onClick={() => setEditing(null)} className="min-h-8 cursor-pointer rounded-lg border border-line bg-surface px-3 text-xs">
                        Cancel
                      </button>
                    </form>
                  ) : boss ? (
                    <span className="flex gap-3 text-[11px] font-semibold">
                      <button
                        type="button"
                        onClick={() => setEditing({ id: t.id, title: t.title, date: dateOf(t), at: t.at ?? '11:00' })}
                        className="cursor-pointer border-0 bg-transparent p-0 text-plum underline"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (!confirm(`Delete "${t.title}"?`)) return
                          const err = saveTasks(TASKS.filter((x) => x.id !== t.id))
                          setToast(err ?? `Deleted: ${t.title}`)
                        }}
                        className="cursor-pointer border-0 bg-transparent p-0 text-bad underline"
                      >
                        Delete
                      </button>
                    </span>
                  ) : null}
                </div>
              </article>
            ))
          )}
          </div>

          {boss && !blocking ? (
            <button
              type="button"
              onClick={() => setBlocking({ id: `s${Date.now().toString(36)}`, date: selected, endDate: selected, from: '15:00', to: '17:00', note: '' })}
              className="shrink-0 cursor-pointer border-0 border-t border-line-soft bg-transparent py-3 text-center text-xs font-semibold text-ink-soft"
            >
              Reserve a time slot on this day
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => go('tasks')}
            className="mt-1 shrink-0 cursor-pointer border-0 border-t border-line-soft bg-transparent py-3 text-center text-xs font-semibold text-plum"
          >
            + Add task or visit on this day
          </button>
        </Card>
      </div>

      <p className="m-0 text-xs text-ink-mute">
        {rangeItems.length} booked · {visits} studio visits
      </p>
      {toast ? <Toast text={toast} onDismiss={() => setToast(null)} /> : null}
    </>
  )
}
