import { useState } from 'react'
import { CalendarClock, Clock, MessageCircle, Pencil, Phone, RotateCcw, Shapes, Store, Trash2 } from 'lucide-react'
import type { Route } from '../components/Shell'
import { IconPlus } from '../components/icons'
import { Avatar, Card, PageHead, Segmented, Select, Toast } from '../components/ui'
import { CALL_RESULTS, CallDialog, TaskDialog } from '../components/CrmDialogs'
import { can, save, useCrm } from '../data/db'
import { SESSION } from '../data/auth'
import { LEADS, OPEN_LEAD, SALESPEOPLE, TASK_FOR, TASKS, dayIso, managers, saveTasks, taskWhen } from '../data/store'
import { TASK_CHIP, avatar, type Task, type TaskType } from '../data/types'


/** One icon per kind of task, so a list reads at a glance. */
const ICON: Record<TaskType, typeof Phone> = {
  Call: Phone,
  Message: MessageCircle,
  'Follow-up': RotateCcw,
  'Studio visit': Store,
  'Future contact': CalendarClock,
  Other: Shapes,
}

/** Sort key: date, then time. Tasks without a date (from automations) sort by their bucket. */
const sortKey = (t: Task) =>
  (t.date ?? (t.due === 'overdue' ? '0000' : t.due === 'today' ? dayIso() : '9999')) + (t.at ?? t.time)

const dayLabel = (iso: string) => {
  if (iso === dayIso(1)) return 'Tomorrow'
  const d = new Date(iso + 'T00:00')
  // The year only when it is not this one, so "Friday, 1 Jan 2027" is not read as last January.
  const year = d.getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined
  return d.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short', year })
}
/** "Tue 8 Dec": the date of an overdue task, which sits in no day group. */
const shortDay = (iso: string) => new Date(iso + 'T00:00').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })

export default function Tasks({ go }: { go: (r: Route) => void }) {
  useCrm()
  const list = TASKS
  const me = SESSION.user!
  const scope = can('tasks.scope')
  const [whose, setWhose] = useState(() => {
    // Opened from a salesperson's row on the team dashboard: show just their tasks.
    const w = TASK_FOR.whose
    TASK_FOR.whose = ''
    return w || (scope === 'Their team' ? 'Whole team' : 'Everyone')
  })
  const [kind, setKind] = useState<'All' | 'Call' | 'Message' | 'Follow-up' | 'Other'>('All')
  const [view, setViewState] = useState<'list' | 'board'>(() => (localStorage.getItem('tasks.view') === 'board' ? 'board' : 'list'))
  const setView = (v: 'list' | 'board') => (localStorage.setItem('tasks.view', v), setViewState(v))
  const [over, setOver] = useState<string | null>(null)
  // "+ Task" on the team dashboard opens the new-task card with that salesperson already picked.
  const [dialog, setDialog] = useState<{ task?: Task; rep?: string } | null>(() => {
    const rep = TASK_FOR.rep
    TASK_FOR.rep = ''
    return rep ? { rep } : null
  })
  const [toast, setToast] = useState<{ text: string; undo?: Task[] } | null>(null)
  // Editing and deleting: the owner always; managers and others only as Settings → Access allows.
  const mayEdit = can('tasks.edit') === true
  const mayDelete = can('tasks.delete') === true
  const assign = can('tasks.assign') === true

  const commit = (next: Task[], text?: string) => {
    const before = [...list]
    const err = saveTasks(next)
    if (err) setToast({ text: err })
    else if (text) setToast({ text, undo: before })
    return err
  }
  const update = (id: string, patch: Partial<Task>, text?: string) =>
    commit(list.map((t) => (t.id === id ? { ...t, ...patch } : t)), text)
  const tick = (t: Task) => update(t.id, { done: !t.done }, t.done ? undefined : `Done: ${t.title}`)
  // Ticking off a call asks what came of it first; the call log closes the lead's open call tasks.
  const [calling, setCalling] = useState<Task | null>(null)
  const toggle = (t: Task) => (!t.done && t.type === 'Call' && LEADS.some((l) => l.id === t.leadId) ? setCalling(t) : tick(t))
  const remove = (t: Task) => {
    const before = [...list]
    const err = save([{ t: 'untask', id: t.id }])
    setToast(err ? { text: err } : { text: `Deleted: ${t.title}`, undo: before })
  }

  const openLead = (name: string, id?: string) => {
    const l = LEADS.find((x) => (id ? x.id === id : x.name === name))
    if (!l) return
    OPEN_LEAD.id = l.id
    go('lead')
  }

  const kindOf = (t: Task) => (t.type === 'Call' || t.type === 'Message' || t.type === 'Other' ? t.type : 'Follow-up')
  const mine = list
    .filter((t) => (whose === 'Everyone' || whose === 'Whole team' || t.rep === whose) && (kind === 'All' || kindOf(t) === kind))
    .sort((a, b) => sortKey(a).localeCompare(sortKey(b)))
  const open = mine.filter((t) => !t.done)
  const overdue = open.filter((t) => t.due === 'overdue')
  const today = open.filter((t) => t.due === 'today')
  const later = open.filter((t) => t.due === 'upcoming')
  const done = mine.filter((t) => t.done)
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
    { id: 'future', title: 'Later', items: future, tone: 'text-ink-soft', date: dayIso(2) },
  ]
  const dropOn = (date: string, label: string) => (e: React.DragEvent) => {
    e.preventDefault()
    setOver(null)
    const t = list.find((x) => x.id === e.dataTransfer.getData('text/plain'))
    if (!t || t.date === date) return
    if (label === 'Later' && t.due === 'upcoming' && t.date !== dayIso(1)) return
    const at = t.at ?? '10:00'
    update(t.id, { date, at, ...taskWhen(date, at) }, `Moved to ${label.toLowerCase()}.`)
  }

  // The owner sees managers first, then salespeople, so every person's tasks can be picked.
  const bosses = me.role === 'owner' ? managers() : []
  const people = [...new Set([...bosses, ...(scope === 'Only their own' ? [] : SALESPEOPLE), ...list.map((t) => t.rep)])].filter((r) => r && r !== 'Unassigned')
  /** Who a task can be handed to from its card. */
  const assignees = [...new Set([me.name, ...bosses, ...SALESPEOPLE])]

  /** One task, as a card: a coloured edge for its kind, what to do and when, then who it is for. */
  const card = (t: Task, board = false) => {
    const [initials, bg] = avatar(t.rep)
    const late = t.due === 'overdue' && !t.done
    const Icon = ICON[t.type] ?? RotateCcw
    const chip = TASK_CHIP[t.type] ?? TASK_CHIP.Other
    const known = t.lead && LEADS.some((l) => l.id === t.leadId || l.name === t.lead)
    // In the list each day has its own heading, so only overdue tasks need their date; on the board every card does.
    const when = `${t.date && (late || (board && t.due !== 'today')) ? shortDay(t.date) + ' · ' : ''}${t.at ?? t.time}`
    const parts = {
      check: (
          <button
            type="button"
            onClick={() => toggle(t)}
            aria-label={t.done ? `Mark not done: ${t.title}` : `Mark done: ${t.title}`}
            aria-pressed={t.done}
            className={`mt-px flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-full border-2 p-0 transition-colors ${
              t.done ? 'border-plum bg-plum text-white' : 'border-[#CFC6C2] bg-surface text-transparent hover:border-plum hover:text-plum'
            }`}
          >
            <svg width="11" height="11" viewBox="0 0 12 12" aria-hidden="true">
              <path d="M2.5 6.2 5 8.5l4.5-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
      ),
      time: (
          <span
            className={`inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-semibold tabular-nums ${
              late ? 'bg-[#FDE8E6] text-bad' : 'bg-well text-ink-soft'
            }`}
          >
            <Clock size={12} aria-hidden="true" />
            {when}
          </span>
      ),
      who: (
        <>
          {assign && !t.done ? (
            <label className="flex min-w-0 items-center gap-1.5 text-xs text-ink-soft">
              <Avatar initials={initials} bg={bg} />
              <span className="sr-only">Assigned to</span>
              <select
                value={t.rep}
                draggable={false}
                onChange={(e) => update(t.id, { rep: e.target.value }, `Given to ${e.target.value}.`)}
                className="min-h-7 max-w-[160px] cursor-pointer truncate rounded-md border border-transparent bg-transparent px-1 text-xs font-medium text-ink hover:border-line focus:border-line"
              >
                {[...new Set([t.rep, ...assignees])].map((r) => (
                  <option key={r} value={r}>
                    {r === me.name ? `${r} (me)` : r}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <span className="flex min-w-0 items-center gap-1.5 text-xs font-medium text-ink-soft">
              <Avatar initials={initials} bg={bg} />
              <span className="truncate">{t.rep}</span>
            </span>
          )}
        </>
      ),
      actions: (
          <span className="flex items-center gap-0.5">
            {/* Shown on hover or keyboard focus, so the list stays calm. */}
            {mayEdit && !t.done ? (
              <button
                type="button"
                onClick={() => setDialog({ task: t })}
                aria-label={`Edit: ${t.title}`}
                title="Edit"
                className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-ink-mute opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 hover:bg-well hover:text-ink [@media(hover:none)]:opacity-100"
              >
                <Pencil size={14} />
              </button>
            ) : null}
            {mayDelete ? (
              <button
                type="button"
                onClick={() => remove(t)}
                aria-label={`Delete: ${t.title}`}
                title="Delete"
                className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-ink-mute opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 hover:bg-[#FDE8E6] hover:text-bad [@media(hover:none)]:opacity-100"
              >
                <Trash2 size={14} />
              </button>
            ) : null}
          </span>
      ),
    }
    const title = (
      <>
        {t.urgent && !t.done ? <span title="High priority" className="mr-1.5 inline-block h-2 w-2 rounded-full bg-bad align-middle" /> : null}
        {t.title}
      </>
    )
    const leadLink = t.lead ? (
      known ? (
        <button type="button" draggable={false} onClick={() => openLead(t.lead, t.leadId)} className="cursor-pointer border-0 bg-transparent p-0 text-xs font-semibold text-plum hover:underline">
          {t.lead}
        </button>
      ) : (
        <span className="font-medium text-ink">{t.lead}</span>
      )
    ) : null
    const typeChip = (
      <span className={`inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 font-semibold ${chip}`}>
        <Icon size={12} aria-hidden="true" />
        {t.type}
      </span>
    )
    // The list: one table row per task. Done, when, what, for which lead, kind, who has it.
    if (!board)
      return (
        <article
          key={t.id}
          className={`group relative flex flex-wrap items-center gap-x-3 gap-y-1.5 py-2.5 pr-2 pl-4 transition-colors hover:bg-well/60 md:flex-nowrap ${late ? 'bg-[#FDF6F5]' : ''} ${t.done ? 'opacity-70' : ''}`}
        >
          <span aria-hidden="true" className={`absolute inset-y-0 left-0 w-[3px] ${late ? 'bg-bad' : `${chip} bg-current!`}`} />
          {parts.check}
          <span className="flex w-[124px] shrink-0">{parts.time}</span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className={`truncate text-sm leading-5 font-semibold ${t.done ? 'text-ink-mute line-through' : 'text-ink'}`}>{title}</span>
            {t.context ? <span className="truncate text-xs text-ink-mute">{t.context}</span> : null}
          </span>
          <span className="flex w-[150px] shrink-0 truncate text-xs">{leadLink ?? <span className="text-ink-mute">No lead</span>}</span>
          <span className="flex w-[120px] shrink-0 text-xs">{typeChip}</span>
          <span className="flex w-[180px] shrink-0 items-center">{parts.who}</span>
          <span className="flex w-[60px] shrink-0 justify-end">{parts.actions}</span>
        </article>
      )
    // The board: kind and time on top, what to do, for which lead, then who has it.
    return (
      <article
        key={t.id}
        draggable={mayEdit}
        onDragStart={(e) => {
          e.dataTransfer.setData('text/plain', t.id)
          e.dataTransfer.effectAllowed = 'move'
        }}
        onDragEnd={() => setOver(null)}
        className={`group relative flex flex-col gap-2.5 overflow-hidden rounded-xl border bg-surface py-3 pr-3 pl-4 shadow-[0_1px_2px_rgba(43,39,36,0.05)] transition hover:shadow-[0_4px_14px_rgba(43,39,36,0.08)] ${
          late ? 'border-[#F3D3CD]' : 'border-[#ECE6E2]'
        } ${t.done ? 'opacity-70' : ''} ${mayEdit ? 'cursor-grab active:cursor-grabbing' : ''}`}
      >
        <span aria-hidden="true" className={`absolute inset-y-0 left-0 w-1 ${late ? 'bg-bad' : `${chip} bg-current!`}`} />
        <div className="flex items-center justify-between gap-2 text-xs">
          {typeChip}
          {parts.time}
        </div>
        <div className="flex items-start gap-2.5">
          {parts.check}
          <span className={`min-w-0 flex-1 text-sm leading-5 font-semibold break-words ${t.done ? 'text-ink-mute line-through' : 'text-ink'}`}>{title}</span>
        </div>
        {leadLink || t.context ? (
          <dl className="m-0 grid grid-cols-[52px_1fr] gap-x-2 gap-y-1 rounded-lg bg-well px-2.5 py-2 text-xs">
            {leadLink ? (
              <>
                <dt className="text-ink-mute">Lead</dt>
                <dd className="m-0 min-w-0 truncate">{leadLink}</dd>
              </>
            ) : null}
            {t.context ? (
              <>
                <dt className="text-ink-mute">Note</dt>
                <dd className="m-0 min-w-0 text-ink-soft">{t.context}</dd>
              </>
            ) : null}
          </dl>
        ) : null}
        <div className="flex items-center justify-between gap-2 border-t border-line-soft pt-2">
          {parts.who}
          {parts.actions}
        </div>
      </article>
    )
  }

  const section = (title: string, items: Task[], tone = 'text-ink') =>
    items.length ? (
      <section key={title} className="flex flex-col gap-2">
        <h2 className={`m-0 flex items-center gap-2 text-[13px] font-semibold ${tone}`}>
          {title}
          <span className="rounded-full bg-chip px-1.5 text-[11px] text-ink-mute">{items.length}</span>
        </h2>
        <Card className="overflow-hidden p-0!">
          <div aria-hidden="true" className="hidden items-center gap-3 border-b border-line-soft bg-well py-2 pr-2 pl-4 text-[11px] font-semibold tracking-wide text-ink-mute uppercase md:flex">
            <span className="w-5 shrink-0" />
            <span className="w-[124px] shrink-0">When</span>
            <span className="flex-1">Task</span>
            <span className="w-[150px] shrink-0">Lead</span>
            <span className="w-[120px] shrink-0">Type</span>
            <span className="w-[180px] shrink-0">Assigned to</span>
            <span className="w-[60px] shrink-0" />
          </div>
          <div className="divide-y divide-line-soft">{items.map((t) => card(t))}</div>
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
            : 'Nothing waiting'
        }
      >
        <button
          type="button"
          onClick={() => setDialog({})}
          className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-[10px] border-0 bg-ink px-4 text-[13px] font-semibold text-white"
        >
          <IconPlus />
          Add task
        </button>
      </PageHead>

      <div className="flex flex-wrap items-end gap-2.5">
        <Segmented
          label="Kind of task"
          value={kind}
          onChange={setKind}
          options={[
            { id: 'All', label: 'All' },
            { id: 'Call', label: 'Calls' },
            { id: 'Message', label: 'Messages' },
            { id: 'Follow-up', label: 'Follow-ups' },
            { id: 'Other', label: 'Other' },
          ]}
        />
        {scope === 'Only their own' ? (
          <span className="self-center text-xs text-ink-mute">Showing your own tasks</span>
        ) : people.length ? (
          <Select label="Whose tasks" value={whose} options={[scope === 'Their team' ? 'Whole team' : 'Everyone', ...people]} onChange={setWhose} />
        ) : null}
        <span className="ml-auto">
          <Segmented
            label="View"
            value={view}
            onChange={setView}
            options={[
              { id: 'list', label: 'List' },
              { id: 'board', label: 'Board' },
            ]}
          />
        </span>
      </div>

      {open.length === 0 ? (
        <Card className="flex flex-col items-center gap-2 py-12 text-center">
          <p className="m-0 text-base font-semibold text-ink">{done.length ? 'All done. Nice work.' : 'No tasks yet'}</p>
          <p className="m-0 max-w-[420px] text-sm text-ink-mute">A task is a call, a message, a follow-up or anything else you need to remember.</p>
          <button
            type="button"
            onClick={() => setDialog({})}
            className="mt-2 min-h-10 cursor-pointer rounded-[10px] border border-[#DCD5D1] bg-surface px-4 text-[13px] font-semibold text-ink"
          >
            Add a task
          </button>
        </Card>
      ) : view === 'board' ? (
        <div className="overflow-x-auto pb-2">
          <div className="grid min-w-[1040px] grid-cols-4 items-stretch gap-3">
            {columns.map((c) => (
              <section
                key={c.id}
                aria-label={c.title}
                onDragOver={
                  c.date && mayEdit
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
                onDrop={c.date && mayEdit ? dropOn(c.date, c.title) : undefined}
                className={`flex min-h-[50vh] flex-col gap-2.5 rounded-[14px] bg-well p-3 ${over === c.id ? 'outline-2 outline-dashed outline-rail' : ''}`}
              >
                <h2 className={`m-0 flex items-center gap-2 border-b border-line pb-2 px-1 text-sm font-semibold ${c.tone}`}>
                  <span aria-hidden="true" className={`h-2 w-2 rounded-full ${c.id === 'overdue' ? 'bg-bad' : c.id === 'today' ? 'bg-plum' : 'bg-ink-mute'}`} />
                  {c.title}
                  {c.id === 'today' || c.id === 'tomorrow' ? <span className="text-xs font-normal text-ink-mute">{shortDay(c.date!)}</span> : null}
                  <span className="ml-auto rounded-full bg-surface px-2.5 py-0.5 text-xs font-semibold text-ink-soft">{c.items.length}</span>
                </h2>
                {c.items.map((t) => card(t, true))}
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
          <Card className="mt-2 overflow-hidden p-0!">
            <div className="divide-y divide-line-soft">{done.map((t) => card(t))}</div>
          </Card>
        </details>
      ) : null}

      {dialog ? (
        <TaskDialog
          task={dialog.task}
          rep={dialog.rep}
          assign={assign}
          onClose={() => setDialog(null)}
          onDone={(text) => (setDialog(null), setToast({ text }))}
        />
      ) : null}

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
