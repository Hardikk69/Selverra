import { useState } from 'react'
import { CalendarClock, MessageCircle, Pencil, Phone, RotateCcw, Store, Trash2 } from 'lucide-react'
import type { Route } from '../components/Shell'
import { IconPlus } from '../components/icons'
import { Avatar, Card, PageHead, Segmented, Select, Toast } from '../components/ui'
import { CALL_RESULTS, CallDialog, TaskDialog } from '../components/CrmDialogs'
import { AUTO_RULES, can, DOC, save, useCrm } from '../data/db'
import { SESSION } from '../data/auth'
import { LEADS, OPEN_LEAD, SALESPEOPLE, TASK_FOR, TASKS, dayIso, saveTasks, taskWhen } from '../data/store'
import { TASK_CHIP, avatar, type Task, type TaskType } from '../data/types'

const AUTO_LIST = AUTO_RULES.flatMap((g) => g.rules)

/** One icon per kind of task, so a list reads at a glance. */
const ICON: Record<TaskType, typeof Phone> = {
  Call: Phone,
  Message: MessageCircle,
  'Follow-up': RotateCcw,
  'Studio visit': Store,
  'Future contact': CalendarClock,
  Other: RotateCcw,
}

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
  const me = SESSION.user!
  const scope = can('tasks.scope')
  const [whose, setWhose] = useState(() => (scope === 'Their team' ? 'Whole team' : 'Everyone'))
  const [kind, setKind] = useState<'All' | 'Call' | 'Message' | 'Follow-up'>('All')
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
  const auto = DOC.settings.auto
  const rulesOk = me.role === 'owner' || me.role === 'manager' || can('tasks.rules') === true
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

  const kindOf = (t: Task) => (t.type === 'Call' || t.type === 'Message' ? t.type : 'Follow-up')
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

  const people = [...new Set([...(scope === 'Only their own' ? [] : SALESPEOPLE), ...list.map((t) => t.rep)])].filter((r) => r && r !== 'Unassigned')
  const autoOn = AUTO_LIST.filter((r) => auto[r.id] !== false).length

  /** One task, as a card: done circle, type icon, what to do, who it is for and when. */
  const card = (t: Task, board = false) => {
    const [initials, bg] = avatar(t.rep)
    const late = t.due === 'overdue' && !t.done
    const Icon = ICON[t.type] ?? RotateCcw
    const known = t.lead && LEADS.some((l) => l.id === t.leadId || l.name === t.lead)
    return (
      <article
        key={t.id}
        draggable={board && mayEdit}
        onDragStart={(e) => {
          e.dataTransfer.setData('text/plain', t.id)
          e.dataTransfer.effectAllowed = 'move'
        }}
        onDragEnd={() => setOver(null)}
        className={`group flex items-start gap-3 rounded-xl border bg-surface p-3.5 transition-colors hover:border-[#D6CCC7] ${
          late ? 'border-[#F3D3CD]' : 'border-[#E8E2DE]'
        } ${board && mayEdit ? 'cursor-grab active:cursor-grabbing' : ''}`}
      >
        <button
          type="button"
          onClick={() => toggle(t)}
          aria-label={t.done ? `Mark not done: ${t.title}` : `Mark done: ${t.title}`}
          aria-pressed={t.done}
          className={`mt-0.5 flex h-[22px] w-[22px] shrink-0 cursor-pointer items-center justify-center rounded-full border-2 p-0 transition-colors ${
            t.done ? 'border-plum bg-plum text-white' : 'border-[#CFC6C2] bg-surface text-transparent hover:border-plum hover:text-plum'
          }`}
        >
          <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
            <path d="M2.5 6.2 5 8.5l4.5-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>

        <span aria-hidden="true" className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${TASK_CHIP[t.type] ?? TASK_CHIP.Other}`}>
          <Icon size={15} />
        </span>

        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span className={`flex items-center gap-2 text-sm font-semibold ${t.done ? 'text-ink-mute line-through' : 'text-ink'}`}>
            {t.urgent && !t.done ? <span title="High priority" className="h-2 w-2 shrink-0 rounded-full bg-bad" /> : null}
            <span className={board ? 'break-words' : 'truncate'}>{t.title}</span>
          </span>
          <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-ink-soft">
            <span className="font-medium">{t.type}</span>
            {t.lead ? (
              <>
                <span aria-hidden="true">·</span>
                {known ? (
                  <button type="button" draggable={false} onClick={() => openLead(t.lead, t.leadId)} className="cursor-pointer border-0 bg-transparent p-0 text-xs font-medium text-plum hover:underline">
                    {t.lead}
                  </button>
                ) : (
                  <span>{t.lead}</span>
                )}
              </>
            ) : null}
            {t.context && !board ? (
              <>
                <span aria-hidden="true">·</span>
                <span className="truncate">{t.context}</span>
              </>
            ) : null}
          </span>
        </div>

        <div className="flex shrink-0 flex-col items-end gap-1.5">
          <span className={`rounded-md px-1.5 py-0.5 text-xs font-semibold tabular-nums ${late ? 'bg-[#FDE8E6] text-bad' : 'bg-well text-ink'}`}>
            {t.date && t.due !== 'today' ? dayLabel(t.date).split(',')[0] + ' · ' : ''}
            {t.at ?? t.time}
          </span>
          <span className="flex items-center gap-1">
            {/* Shown on hover or keyboard focus, so the list stays calm. */}
            {mayEdit && !t.done ? (
              <button
                type="button"
                onClick={() => setDialog({ task: t })}
                aria-label={`Edit: ${t.title}`}
                title="Edit"
                className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-ink-mute opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 hover:bg-well hover:text-ink"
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
                className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-ink-mute opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 hover:bg-[#FDE8E6] hover:text-bad"
              >
                <Trash2 size={14} />
              </button>
            ) : null}
            {t.rep !== 'Unassigned' ? (
              <span title={t.rep}>
                <Avatar initials={initials} bg={bg} />
              </span>
            ) : null}
          </span>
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
        <div className="flex flex-col gap-2">{items.map((t) => card(t))}</div>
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
          <p className="m-0 max-w-[420px] text-sm text-ink-mute">A task is a call, a message or a follow-up you need to remember.</p>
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
                <h2 className={`m-0 flex items-center gap-2 px-1 text-sm font-semibold ${c.tone}`}>
                  {c.title}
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
          <div className="mt-2 flex flex-col gap-2">{done.map((t) => card(t))}</div>
        </details>
      ) : null}

      {/* Automations are set once and rarely touched, so they stay folded away. */}
      {rulesOk ? (
        <details className="group rounded-[14px] border border-line bg-surface">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 select-none">
            <span>
              <span className="block text-sm font-semibold text-ink">Automatic follow-ups</span>
              <span className="block text-xs text-ink-mute">Tasks the CRM makes when a lead's stage changes · {autoOn} of {AUTO_LIST.length} on</span>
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
