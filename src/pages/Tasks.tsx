import { useState, type FormEvent } from 'react'
import type { Route } from '../components/Shell'
import { IconPlus } from '../components/icons'
import { Avatar, Card, PageHead, Segmented, Select, Toast } from '../components/ui'
import { CALL_RESULTS, CallDialog } from '../components/CrmDialogs'
import { AUTO_RULES, can, DOC, save, useCrm } from '../data/db'
import { SESSION } from '../data/auth'
import { LEADS, OPEN_LEAD, SALESPEOPLE, TASK_FOR, TASKS, dayIso, saveTasks, taskWhen } from '../data/store'
import { TASK_CHIP, avatar, type Task, type TaskType } from '../data/types'

const TYPES: TaskType[] = ['Call', 'Message', 'Site visit', 'Future contact', 'Other']

const AUTO_LIST = AUTO_RULES.flatMap((g) => g.rules)

/** The next round hour from now, as HH:MM: a sensible default due time. */
const nextHour = () => `${String(Math.min(new Date().getHours() + 1, 23)).padStart(2, '0')}:00`

const BLANK = () => ({ title: '', type: 'Call' as TaskType, lead: '', date: dayIso(), at: nextHour(), rep: '', urgent: false })

/** Sort key: date, then time. Tasks without a date (from automations) sort by their bucket. */
const sortKey = (t: Task) =>
  (t.date ?? (t.due === 'overdue' ? '0000' : t.due === 'today' ? dayIso() : '9999')) + (t.at ?? t.time)

const dayLabel = (iso: string) => {
  if (iso === dayIso(1)) return 'Tomorrow'
  return new Date(iso + 'T00:00').toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short' })
}

export default function Tasks({ go }: { go: (r: Route) => void }) {
  useCrm()
  const list = TASKS
  const [whose, setWhose] = useState(() => (can('tasks.scope') === 'Their team' ? 'Whole team' : 'Everyone'))
  const [view, setViewState] = useState<'list' | 'board'>(() => (localStorage.getItem('tasks.view') === 'board' ? 'board' : 'list'))
  const setView = (v: 'list' | 'board') => (localStorage.setItem('tasks.view', v), setViewState(v))
  const [over, setOver] = useState<string | null>(null)
  // "+ Task" on the team dashboard opens this page with that salesperson already picked.
  const [form, setForm] = useState(() => {
    const rep = TASK_FOR.rep
    TASK_FOR.rep = ''
    return { ...BLANK(), rep }
  })
  const [toast, setToast] = useState<{ text: string; undo?: Task[] } | null>(null)
  const auto = DOC.settings.auto
  const rulesOk = SESSION.user!.role === 'owner' || SESSION.user!.role === 'manager' || can('tasks.rules') === true

  const commit = (next: Task[], text?: string) => {
    const before = [...list]
    const err = saveTasks(next)
    if (err) setToast({ text: err })
    else if (text) setToast({ text, undo: before })
    return err
  }

  const add = (e: FormEvent) => {
    e.preventDefault()
    const lead = form.lead.trim()
    const title = form.title.trim() || (lead ? `${form.type} ${lead}` : '')
    if (!title) return
    const t: Task = {
      id: `t${Date.now()}`,
      type: form.type,
      title,
      lead,
      context: '',
      rep: form.rep.trim() || SESSION.user!.name,
      leadId: LEADS.find((l) => l.name === lead)?.id,
      done: false,
      date: form.date,
      at: form.at,
      urgent: form.urgent,
      ...taskWhen(form.date, form.at),
    }
    if (commit([...list, t])) return
    setForm({ ...BLANK(), type: form.type, rep: form.rep })
    setToast({ text: `Added${t.rep === SESSION.user!.name ? '' : ` for ${t.rep}`}, ${form.date === dayIso() ? 'today' : dayLabel(form.date)} at ${form.at}.` })
  }

  const update = (id: string, patch: Partial<Task>, text?: string) =>
    commit(list.map((t) => (t.id === id ? { ...t, ...patch } : t)), text)
  const tick = (t: Task) => update(t.id, { done: !t.done }, t.done ? undefined : `Done: ${t.title}`)
  // Ticking off a call asks what came of it first; the call log closes the lead's open call tasks.
  const [calling, setCalling] = useState<Task | null>(null)
  const toggle = (t: Task) => (!t.done && t.type === 'Call' && LEADS.some((l) => l.id === t.leadId) ? setCalling(t) : tick(t))
  const snooze = (t: Task) => {
    const date = dayIso(1)
    const at = t.at ?? '10:00'
    update(t.id, { date, at, ...taskWhen(date, at) }, `Moved to tomorrow ${at}.`)
  }
  const remove = (t: Task) => commit(list.filter((x) => x.id !== t.id), `Deleted: ${t.title}`)

  const openLead = (name: string, id?: string) => {
    const l = LEADS.find((x) => (id ? x.id === id : x.name === name))
    if (!l) return
    OPEN_LEAD.id = l.id
    go('lead')
  }

  const mine = list.filter((t) => whose === 'Everyone' || whose === 'Whole team' || t.rep === whose).sort((a, b) => sortKey(a).localeCompare(sortKey(b)))
  const open = mine.filter((t) => !t.done)
  const overdue = open.filter((t) => t.due === 'overdue')
  const today = open.filter((t) => t.due === 'today')
  const later = open.filter((t) => t.due === 'upcoming')
  const done = mine.filter((t) => t.done)
  // Upcoming grouped by day, so "Tomorrow" and each later date get their own heading.
  const laterByDay = later.reduce<Record<string, Task[]>>((m, t) => {
    const k = t.date ? dayLabel(t.date) : 'Later'
    ;(m[k] ??= []).push(t)
    return m
  }, {})
  const tomorrow = later.filter((t) => t.date === dayIso(1))
  const future = later.filter((t) => t.date !== dayIso(1))
  /** Board columns. Dropping a card on a column moves it to that day, keeping its time. */
  const columns: { id: string; title: string; items: Task[]; tone: string; date?: string }[] = [
    { id: 'overdue', title: 'Overdue', items: overdue, tone: 'text-bad' },
    { id: 'today', title: 'Today', items: today, tone: 'text-ink', date: dayIso() },
    { id: 'tomorrow', title: 'Tomorrow', items: tomorrow, tone: 'text-ink', date: dayIso(1) },
    { id: 'future', title: 'In future', items: future, tone: 'text-ink-soft', date: dayIso(2) },
  ]
  const dropOn = (date: string, label: string) => (e: React.DragEvent) => {
    e.preventDefault()
    setOver(null)
    const t = list.find((x) => x.id === e.dataTransfer.getData('text/plain'))
    if (!t || t.date === date) return
    // Already in the future: dropping on "In future" keeps its date.
    if (label === 'In future' && t.due === 'upcoming' && t.date !== dayIso(1)) return
    const at = t.at ?? '10:00'
    update(t.id, { date, at, ...taskWhen(date, at) }, `Moved to ${label.toLowerCase()}.`)
  }

  const card = (t: Task) => {
    const [initials, bg] = avatar(t.rep)
    return (
      <article
        key={t.id}
        draggable
        onDragStart={(e) => {
          e.dataTransfer.setData('text/plain', t.id)
          e.dataTransfer.effectAllowed = 'move'
        }}
        onDragEnd={() => setOver(null)}
        className="flex cursor-grab flex-col gap-2 rounded-xl border border-[#E2DCD8] bg-surface p-3 active:cursor-grabbing"
      >
        <div className="flex items-start gap-2">
          <button
            type="button"
            onClick={() => toggle(t)}
            aria-label={`Mark done: ${t.title}`}
            className="mt-px flex h-[18px] w-[18px] shrink-0 cursor-pointer items-center justify-center rounded-full border-2 border-[#CFC6C2] bg-surface p-0 text-transparent hover:border-plum hover:text-plum"
          >
            <svg width="10" height="10" viewBox="0 0 12 12" aria-hidden="true">
              <path d="M2.5 6.2 5 8.5l4.5-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
          <span className="flex min-w-0 flex-1 items-center gap-1.5 text-[13px] font-semibold text-ink">
            {t.urgent ? <span title="High priority" className="h-2 w-2 shrink-0 rounded-full bg-bad" /> : null}
            <span className="break-words">{t.title}</span>
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-ink-soft">
          <span className={`rounded-md px-1.5 py-px text-[11px] font-semibold ${TASK_CHIP[t.type]}`}>{t.type}</span>
          {t.lead && LEADS.some((l) => l.name === t.lead) ? (
            <button type="button" draggable={false} onClick={() => openLead(t.lead, t.leadId)} className="cursor-pointer border-0 bg-transparent p-0 text-xs font-medium text-plum underline">
              {t.lead}
            </button>
          ) : t.lead ? (
            <span>{t.lead}</span>
          ) : null}
        </div>
        <div className="flex items-center gap-2 border-t border-line-soft pt-2 text-xs">
          <span className={`font-semibold tabular-nums ${t.due === 'overdue' ? 'text-bad' : 'text-ink'}`}>
            {t.date && t.due !== 'today' && t.date !== dayIso(1) ? dayLabel(t.date).split(',')[0] + ' · ' : ''}
            {t.at ?? t.time}
          </span>
          {t.rep !== 'Unassigned' ? (
            <span className="ml-auto flex min-w-0 items-center gap-1.5 text-ink-soft" title={t.rep}>
              <span className="truncate">{t.rep}</span>
              <Avatar initials={initials} bg={bg} />
            </span>
          ) : null}
        </div>
      </article>
    )
  }

  // Only people whose tasks this user can see: a scoped role has no one else to pick.
  const scope = can('tasks.scope')
  const people = [...new Set([...(scope === 'Only their own' ? [] : SALESPEOPLE), ...list.map((t) => t.rep)])].filter((r) => r && r !== 'Unassigned')
  const me = SESSION.user!.name
  const assign = can('tasks.assign') === true
  const autoOn = AUTO_LIST.filter((r) => auto[r.id] !== false).length

  const ctl = 'min-h-9 rounded-lg border border-[#DCD5D1] bg-surface px-2.5 text-[13px] text-ink'
  const chip = (on: boolean) =>
    `min-h-9 cursor-pointer rounded-lg border px-3 text-[13px] font-medium ${
      on ? 'border-ink bg-ink text-white' : 'border-[#DCD5D1] bg-surface text-ink-soft'
    }`

  const row = (t: Task) => {
    const [initials, bg] = avatar(t.rep)
    const late = t.due === 'overdue' && !t.done
    return (
      <li key={t.id} className="group flex items-center gap-3 border-t border-line-soft px-4 py-3 first:border-t-0 hover:bg-[#FBF9F8]">
        <button
          type="button"
          onClick={() => toggle(t)}
          aria-label={t.done ? `Mark not done: ${t.title}` : `Mark done: ${t.title}`}
          aria-pressed={t.done}
          className={`flex h-[22px] w-[22px] shrink-0 cursor-pointer items-center justify-center rounded-full border-2 p-0 transition-colors ${
            t.done ? 'border-plum bg-plum text-white' : 'border-[#CFC6C2] bg-surface text-transparent hover:border-plum hover:text-plum'
          }`}
        >
          <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
            <path d="M2.5 6.2 5 8.5l4.5-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>

        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span className={`flex items-center gap-2 text-sm font-semibold ${t.done ? 'text-ink-mute line-through' : 'text-ink'}`}>
            {t.urgent && !t.done ? <span title="High priority" className="h-2 w-2 shrink-0 rounded-full bg-bad" /> : null}
            <span className="truncate">{t.title}</span>
          </span>
          <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-soft">
            <span className={`rounded-md px-1.5 py-px text-[11px] font-semibold ${TASK_CHIP[t.type]}`}>{t.type}</span>
            {t.lead ? (
              LEADS.some((l) => l.name === t.lead) ? (
                <button type="button" onClick={() => openLead(t.lead, t.leadId)} className="cursor-pointer border-0 bg-transparent p-0 text-xs font-medium text-plum underline">
                  {t.lead}
                </button>
              ) : (
                <span>{t.lead}</span>
              )
            ) : null}
            {t.context ? <span className="truncate">{t.context}</span> : null}
          </span>
        </div>

        {/* Shown on hover or keyboard focus, so the list stays calm. */}
        {!t.done ? (
          <div className="flex items-center gap-1 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
            <button type="button" onClick={() => snooze(t)} className="min-h-8 cursor-pointer rounded-md border border-line bg-surface px-2 text-xs font-medium text-ink-soft hover:text-ink">
              Tomorrow
            </button>
          </div>
        ) : null}
        <button
          type="button"
          onClick={() => remove(t)}
          aria-label={`Delete: ${t.title}`}
          className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-lg text-ink-mute opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 hover:text-bad"
        >
          ×
        </button>

        <span className="flex w-[118px] shrink-0 items-center justify-end gap-2 text-xs text-ink-soft">
          <span className={`font-semibold tabular-nums ${late ? 'text-bad' : 'text-ink'}`}>
            {late && t.date ? dayLabel(t.date).split(',')[0] + ' ' : ''}
            {t.at ?? t.time}
          </span>
          {t.rep !== 'Unassigned' ? (
            <span title={t.rep}>
              <Avatar initials={initials} bg={bg} />
            </span>
          ) : null}
        </span>
      </li>
    )
  }

  const section = (title: string, items: Task[], tone = 'text-ink') =>
    items.length ? (
      <section key={title} className="flex flex-col gap-2">
        <h2 className={`m-0 flex items-center gap-2 text-[13px] font-semibold ${tone}`}>
          {title}
          <span className="rounded-full bg-chip px-1.5 text-[11px] text-ink-mute">{items.length}</span>
        </h2>
        <Card className="p-0!">
          <ul className="m-0 list-none p-0">{items.map(row)}</ul>
        </Card>
      </section>
    ) : null

  return (
    <>
      <PageHead
        title="Tasks"
        sub={
          open.length
            ? `${today.length} due today${overdue.length ? ` · ${overdue.length} overdue` : ''}${later.length ? ` · ${later.length} coming up` : ''}`
            : 'Nothing waiting. Add a task below.'
        }
      >
        <Segmented
          label="View"
          value={view}
          onChange={setView}
          options={[
            { id: 'list', label: 'List' },
            { id: 'board', label: 'Board' },
          ]}
        />
        {scope === 'Only their own' ? (
          <span className="self-center text-xs text-ink-mute">Showing your own tasks</span>
        ) : people.length ? (
          <Select label="Whose tasks" value={whose} options={[scope === 'Their team' ? 'Whole team' : 'Everyone', ...people]} onChange={setWhose} />
        ) : null}
      </PageHead>

      {/* Quick add: type a title and press Enter. Everything else has a sensible default. */}
      <Card className="p-0!">
        <form onSubmit={add} className="flex flex-col">
          <div className="flex items-center gap-3 px-4 py-3">
            <span className="text-ink-mute"><IconPlus /></span>
            <input
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              aria-label="Task"
              placeholder={form.lead ? `${form.type} ${form.lead}` : 'Add a task, e.g. Call back about pricing'}
              className="min-h-10 min-w-0 flex-1 border-0 bg-transparent text-[15px] text-ink outline-none placeholder:text-ink-mute"
            />
            <button
              type="submit"
              disabled={!form.title.trim() && !form.lead.trim()}
              className="min-h-10 cursor-pointer rounded-[10px] border-0 bg-ink px-5 text-[13px] font-semibold text-white disabled:cursor-not-allowed disabled:opacity-35"
            >
              Add task
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2 border-t border-line-soft bg-[#FBF9F8] px-4 py-2.5">
            <select aria-label="Type" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value as TaskType })} className={ctl}>
              {TYPES.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
            <input
              list="task-leads"
              aria-label="Lead"
              value={form.lead}
              onChange={(e) => setForm({ ...form, lead: e.target.value })}
              placeholder="Lead (optional)"
              className={`${ctl} w-[180px]`}
            />
            <datalist id="task-leads">
              {LEADS.map((l) => (
                <option key={l.id} value={l.name} />
              ))}
            </datalist>
            <span className="mx-1 h-5 w-px bg-line" aria-hidden="true" />
            <button type="button" className={chip(form.date === dayIso())} onClick={() => setForm({ ...form, date: dayIso() })}>
              Today
            </button>
            <button type="button" className={chip(form.date === dayIso(1))} onClick={() => setForm({ ...form, date: dayIso(1) })}>
              Tomorrow
            </button>
            <input type="date" aria-label="Due date" value={form.date} min={dayIso()} onChange={(e) => setForm({ ...form, date: e.target.value || dayIso() })} className={ctl} />
            <input type="time" aria-label="Time" value={form.at} onChange={(e) => setForm({ ...form, at: e.target.value || '10:00' })} className={ctl} />
            <span className="mx-1 h-5 w-px bg-line" aria-hidden="true" />
            {assign ? (
              <select aria-label="Assign to" value={form.rep} onChange={(e) => setForm({ ...form, rep: e.target.value })} className={`${ctl} max-w-[180px]`}>
                <option value="">For me</option>
                {[...new Set([...SALESPEOPLE, ...(form.rep ? [form.rep] : [])])].filter((p) => p !== me).map((p) => (
                  <option key={p} value={p}>
                    For {p}
                  </option>
                ))}
              </select>
            ) : null}
            <label className="flex min-h-9 cursor-pointer items-center gap-2 px-1 text-[13px] text-ink-soft">
              <input type="checkbox" checked={form.urgent} onChange={(e) => setForm({ ...form, urgent: e.target.checked })} className="h-4 w-4 accent-bad" />
              High priority
            </label>
          </div>
        </form>
      </Card>

      {open.length === 0 ? (
        <Card className="flex flex-col items-center gap-1.5 py-12 text-center">
          <p className="m-0 text-base font-semibold text-ink">{done.length ? 'All done. Nice work.' : 'No tasks yet'}</p>
          <p className="m-0 max-w-[420px] text-sm text-ink-mute">
            Type a task above and press Enter. Follow-ups the CRM makes on its own will show up here too.
          </p>
        </Card>
      ) : view === 'board' ? (
        <div className="overflow-x-auto pb-2">
          <div className="grid min-w-[960px] grid-cols-4 items-stretch gap-3">
            {columns.map((c) => (
              <section
                key={c.id}
                aria-label={c.title}
                onDragOver={
                  c.date
                    ? (e) => {
                        e.preventDefault()
                        e.dataTransfer.dropEffect = 'move'
                        if (over !== c.id) setOver(c.id)
                      }
                    : undefined
                }
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null)
                }}
                onDrop={c.date ? dropOn(c.date, c.title) : undefined}
                className={`flex min-h-[50vh] flex-col gap-2.5 rounded-[14px] bg-well p-3 ${over === c.id ? 'outline-2 outline-dashed outline-rail' : ''}`}
              >
                <h2 className={`m-0 flex items-center gap-2 px-1 text-sm font-semibold ${c.tone}`}>
                  {c.title}
                  <span className="ml-auto rounded-full bg-surface px-2.5 py-0.5 text-xs font-semibold text-ink-soft">{c.items.length}</span>
                </h2>
                {c.items.map(card)}
                {c.items.length === 0 ? <p className="m-0 px-1 py-4 text-center text-xs text-ink-mute">Nothing here</p> : null}
              </section>
            ))}
          </div>
        </div>
      ) : (
        <>
          {section('Overdue', overdue, 'text-bad')}
          {section('Today', today)}
          {Object.entries(laterByDay).map(([day, items]) => section(day, items, 'text-ink-soft'))}
        </>
      )}

      {done.length ? (
        <details className="group">
          <summary className="cursor-pointer list-none text-[13px] font-semibold text-ink-soft select-none">
            <span className="group-open:hidden">Show {done.length} done</span>
            <span className="hidden group-open:inline">Hide done</span>
          </summary>
          <Card className="mt-2 p-0!">
            <ul className="m-0 list-none p-0">{done.map(row)}</ul>
          </Card>
        </details>
      ) : null}

      {/* Automations are set once and rarely touched, so they stay folded away. */}
      <details className="group rounded-[14px] border border-line bg-surface">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 select-none">
          <span>
            <span className="block text-sm font-semibold text-ink">Automatic follow-ups</span>
            <span className="block text-xs text-ink-mute">Tasks the CRM creates on its own · {autoOn} of {AUTO_LIST.length} on</span>
          </span>
          <span aria-hidden="true" className="text-ink-mute transition-transform group-open:rotate-180">▾</span>
        </summary>
        <div className="grid gap-x-8 border-t border-line-soft px-5 py-2 md:grid-cols-2">
          {AUTO_RULES.map((g) => (
            <section key={g.group} className="flex flex-col py-2">
              <h3 className="m-0 py-1.5 text-[11px] font-semibold tracking-[0.06em] text-ink-mute uppercase">{g.group}</h3>
              {g.rules.map((r) => {
                const isOn = auto[r.id] !== false
                return (
                  <label key={r.id} className="flex cursor-pointer items-center gap-3 py-2">
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className={`text-[13px] font-semibold ${isOn ? 'text-ink' : 'text-ink-mute'}`}>{r.title}</span>
                      <span className="text-xs text-ink-soft">{r.sub}</span>
                    </span>
                    <input
                      type="checkbox"
                      checked={isOn}
                      disabled={!rulesOk}
                      onChange={() => {
                        const err = save([{ t: 'settings', patch: { auto: { [r.id]: !isOn } } }])
                        if (err) setToast({ text: err })
                      }}
                      className="peer sr-only"
                    />
                    <span
                      aria-hidden="true"
                      className={`flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-plum/30 ${
                        isOn ? 'bg-plum' : 'bg-[#D8D2CE]'
                      }`}
                    >
                      <span className={`h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${isOn ? 'translate-x-4' : 'translate-x-0'}`} />
                    </span>
                  </label>
                )
              })}
            </section>
          ))}
        </div>
      </details>

      {calling ? (
        <CallDialog
          lead={LEADS.find((l) => l.id === calling.leadId)!}
          outcomes={CALL_RESULTS}
          onClose={() => setCalling(null)}
          onDone={(text) => (setCalling(null), setToast({ text }))}
          extra={
            <button
              type="button"
              className="min-h-10 cursor-pointer rounded-[10px] border border-line bg-surface px-4 text-[13px] font-semibold text-ink-soft"
              onClick={() => (tick(calling), setCalling(null))}
            >
              Tick off without logging
            </button>
          }
        />
      ) : null}

      {toast ? (
        <Toast
          text={toast.text}
          onDismiss={() => setToast(null)}
          action={
            toast.undo
              ? {
                  label: 'Undo',
                  run: () => {
                    saveTasks(toast.undo!)
                    setToast(null)
                  },
                }
              : undefined
          }
        />
      ) : null}
    </>
  )
}
