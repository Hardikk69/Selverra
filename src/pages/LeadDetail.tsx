import { useState } from 'react'
import { MessageCircle } from 'lucide-react'
import type { Route } from '../components/Shell'
import { IconBack, IconCalendar, IconPhone, IconPlus, SourceLogo } from '../components/icons'
import { AiBadge, Card, CardHead, Pill, Select, Toast } from '../components/ui'
import { PARTS, SCORES, checkLeads, scoreBusy, useScores } from '../data/score'
import { LEADS, OPEN_LEAD, SALESPEOPLE, TASKS } from '../data/store'
import { COLLECTIONS, STAGES, STAGE_COLOR, TEMP_PILL, type Lead, type Stage, type Temp } from '../data/types'

/** The stages a lead walks through in order. The rest are outcomes, shown apart. */
const PATH: Stage[] = [
  'New lead',
  'Messaged',
  'Call 1',
  'Call 2',
  'Call 3',
  'Call 4',
  'Visit scheduled',
  'Purchased',
]
const OUTCOMES: Stage[] = ['No reply', 'Not interested', 'Future contact']

const SALES = ['Unassigned', ...SALESPEOPLE]

/** A row of the contact card. A missing value reads as a prompt, not as data. */
function Row({
  label,
  value,
  chip,
  action,
  onAction,
}: {
  label: string
  value: string | null
  chip?: string
  action: string
  onAction?: () => void
}) {
  return (
    <div className="grid items-center gap-3 border-t border-line-soft py-2.5 first:border-0 first:pt-0 [grid-template-columns:minmax(110px,150px)_1fr_auto]">
      <dt className={`text-[13px] ${value ? 'text-ink-mute' : 'text-plum'}`}>{label}</dt>
      <dd
        className={`m-0 min-w-0 truncate text-[13px] ${value ? 'font-medium text-ink' : 'text-ink-mute'}`}
      >
        {value ?? 'Not shared yet'}
      </dd>
      <div className="flex items-center gap-2">
        {chip ? (
          <span className="whitespace-nowrap rounded-md bg-chip px-2 py-0.5 text-[11px] font-medium text-ink-soft">
            {chip}
          </span>
        ) : null}
        <button
          type="button"
          onClick={onAction}
          className="min-h-8 cursor-pointer whitespace-nowrap rounded-lg border border-line bg-surface px-2.5 text-[12px] font-semibold text-ink"
        >
          {action}
        </button>
      </div>
    </div>
  )
}

type Props = {
  go: (r: Route) => void
  moved: Record<string, Stage>
  setMoved: (f: (p: Record<string, Stage>) => Record<string, Stage>) => void
}

export default function LeadDetail(props: Props) {
  const L = LEADS.find((l) => l.id === OPEN_LEAD.id)
  if (L) return <LeadView key={L.id} L={L} {...props} />
  return (
    <Card className="flex flex-col items-start gap-3">
      <p className="m-0 text-sm text-ink-mute">Pick a lead from the Leads list to see it here.</p>
      <a
        href="#/leads"
        onClick={(e) => {
          e.preventDefault()
          props.go('leads')
        }}
        className="inline-flex min-h-8 items-center gap-1.5 text-[13px] font-semibold no-underline"
      >
        <IconBack />
        All leads
      </a>
    </Card>
  )
}

function LeadView({ L, go, moved, setMoved }: Props & { L: Lead }) {
  // A drag on the kanban wins over the lead's own stage.
  const stage = moved[L.id] ?? L.stage
  const setStage = (next: Stage) => setMoved((p) => ({ ...p, [L.id]: next }))
  const [pick, setPick] = useState<Stage>(
    PATH[Math.min(PATH.indexOf(stage) + 1, PATH.length - 1)],
  )
  const [rep, setRep] = useState(L.rep)
  const [status, setStatus] = useState<Temp>(L.status)
  const [collection, setCollection] = useState(L.collection)
  const [note, setNote] = useState('')
  const [notes, setNotes] = useState<{ at: string; who: string; text: string }[]>([])
  const task = TASKS.find((t) => t.lead === L.name && !t.done)
  const dupes = L.phone === 'No phone' ? [] : LEADS.filter((l) => l.phone === L.phone && l.id !== L.id)
  const [toast, setToast] = useState<string | null>(null)
  const [checking, setChecking] = useState(false)
  useScores()
  const autoChecking = scoreBusy()
  const ai = SCORES[L.id]
  const aiCheck = async () => {
    setChecking(true)
    setToast(await checkLeads([L]).catch((e: Error) => `AI check failed: ${e.message}`))
    setChecking(false)
  }

  const reached = PATH.indexOf(stage)

  const addNote = () => {
    const text = note.trim()
    if (!text) return
    setNotes((n) => [{ at: 'Just now', who: rep, text }, ...n])
    setNote('')
    setToast('Note saved on this lead.')
  }

  const changeStage = () => {
    if (pick === stage) return
    setStage(pick)
    setToast(
      pick === 'Purchased'
        ? 'Moved to Purchased. Add what they bought and the amount.'
        : 'Moved to ' + pick + '. The next follow-up task was created.',
    )
  }

  return (
    <>
      <a
        href="#/leads"
        onClick={(e) => {
          e.preventDefault()
          go('leads')
        }}
        className="inline-flex min-h-8 items-center gap-1.5 text-[13px] font-semibold no-underline"
      >
        <IconBack />
        All leads
      </a>

      {/* Header: who they are, how far they have come, and the one stage control. */}
      <Card className="flex flex-col gap-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="m-0 flex items-center gap-2 text-2xl font-bold">
                <SourceLogo source={L.source} size={22} />
                {L.name}
              </h1>
              <Pill tone={TEMP_PILL[status]}>{status}</Pill>
              <AiBadge s={ai} />
              <span className="flex items-center gap-2 rounded-md bg-[#F3F0EE] px-2 py-1 text-xs font-medium text-[#3F3A36]">
                <span
                  aria-hidden="true"
                  className="h-2 w-2 rounded-[2px]"
                  style={{ background: STAGE_COLOR[stage] }}
                />
                {stage}
              </span>
            </div>
            <p className="m-0 text-sm text-ink-soft">
              {L.phone} · {collection}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              className="flex min-h-10 cursor-pointer items-center gap-2 rounded-[10px] border border-line bg-surface px-3.5 text-[13px] font-semibold text-ink"
            >
              <IconPhone />
              {L.phone === 'No phone' ? 'Add phone to call' : 'Call'}
            </button>
            <button
              type="button"
              className="flex min-h-10 cursor-pointer items-center gap-2 rounded-[10px] border border-line bg-surface px-3.5 text-[13px] font-semibold text-ink"
            >
              <IconCalendar size={16} />
              Schedule visit
            </button>
            <button
              type="button"
              className="flex min-h-10 cursor-pointer items-center gap-2 rounded-[10px] bg-rail px-3.5 text-[13px] font-semibold text-white"
            >
              <IconPlus />
              Add task
            </button>
          </div>
        </div>

        {/* Stage track: one segment per stage, filled up to the one reached. */}
        <ol className="m-0 grid list-none gap-2 p-0 [grid-template-columns:repeat(auto-fit,minmax(74px,1fr))]">
          {PATH.map((s, i) => (
            <li key={s} className="flex flex-col gap-1.5">
              <span
                aria-hidden="true"
                className="block h-1 rounded-full"
                style={{ background: i <= reached ? STAGE_COLOR[stage] : 'var(--color-line)' }}
              />
              <span
                className={`text-[11px] ${i === reached ? 'font-semibold text-ink' : 'font-medium text-ink-mute'}`}
              >
                {s}
                {i === reached ? <span className="sr-only"> (current stage)</span> : null}
              </span>
            </li>
          ))}
        </ol>

        <div className="flex flex-wrap items-center gap-2 text-[13px]">
          <span className="text-ink-mute">Other outcomes:</span>
          {OUTCOMES.map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={stage === s}
              onClick={() => {
                setStage(s)
                setToast('Marked as ' + s + '. No follow-up task was created.')
              }}
              className={`min-h-8 cursor-pointer rounded-lg border px-2.5 text-[12px] font-semibold ${
                stage === s ? 'border-ink bg-chip text-ink' : 'border-line bg-surface text-ink-soft'
              }`}
            >
              {s}
            </button>
          ))}
        </div>

        <div className="flex flex-col gap-1.5 border-t border-line-soft pt-3.5">
          <span className="text-xs font-medium text-ink-mute">Move this lead to</span>
          <div className="flex flex-wrap items-center gap-2.5">
            <label className="w-[200px]">
              <span className="sr-only">Next stage</span>
              <select
                value={pick}
                onChange={(e) => setPick(e.target.value as Stage)}
                className="min-h-10 w-full rounded-[10px] border border-[#DCD5D1] bg-surface px-2.5 text-[13px] text-ink"
              >
                {STAGES.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </label>
            <button
              type="button"
              onClick={changeStage}
              disabled={pick === stage}
              className="min-h-10 cursor-pointer rounded-[10px] border-0 bg-rail px-4 text-[13px] font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40"
            >
              Change stage
            </button>
          </div>
          <p className="m-0 text-[12px] text-plum">
            Leaving &ldquo;Messaged&rdquo; asks for the message that was sent.
            &ldquo;Purchased&rdquo; asks what they bought.
          </p>
        </div>
      </Card>

      {/* Left: the lead's own details. Right: who owns it and what happens next. */}
      <section className="grid items-start gap-4 [grid-template-columns:minmax(0,1fr)] lg:[grid-template-columns:minmax(0,1.9fr)_minmax(250px,1fr)]">
        <div className="flex min-w-0 flex-col gap-4">
          <Card className="flex flex-col gap-1">
            <CardHead title="Contact information" aside="Missing details can be added by hand" />
            <dl className="m-0 flex flex-col">
              <Row label="Full name" value={L.name} chip={L.answers[0]?.[0] === 'Form' ? 'From form' : 'From Meta'} action="Edit" />
              {L.metaName && L.metaName !== L.name ? (
                <Row
                  label="Meta name"
                  value={L.metaName}
                  chip="Meta profile"
                  action="Copy"
                  onAction={() =>
                    navigator.clipboard.writeText(L.metaName).then(
                      () => setToast('Meta name copied.'),
                      () => setToast('Could not copy the name.'),
                    )
                  }
                />
              ) : null}
              <Row
                label="Phone"
                value={L.phone === 'No phone' ? null : L.phone}
                chip={L.phone === 'No phone' ? undefined : 'From Meta'}
                action={L.phone === 'No phone' ? '+ Add phone' : 'Edit'}
              />
              <Row label="Alternate phone" value={null} action="+ Add alternate phone" />
              <Row
                label="Email"
                value={L.email || null}
                chip={L.email ? 'From Meta' : undefined}
                action={L.email ? 'Edit' : '+ Add email'}
              />
              <Row label="City / area" value={null} action="+ Add city" />
              <Row label="Birthday" value={null} action="+ Add birthday" />
              <Row label="Anniversary" value={null} action="+ Add anniversary" />
              <Row label="Address" value={null} action="+ Add address" />
            </dl>
          </Card>

          <Card className="flex flex-col gap-3">
            <CardHead
              title="Where this lead came from"
              aside={
                <span className="rounded-md bg-chip px-2 py-0.5 text-[11px] font-medium text-ink-soft">
                  Filled in automatically from Meta
                </span>
              }
            />
            <dl className="m-0 grid gap-x-6 gap-y-3 text-[13px] [grid-template-columns:repeat(auto-fit,minmax(170px,1fr))]">
              {(
                [
                  ['Source', L.source],
                  ['Received', L.received],
                  ['Campaign', L.campaign],
                  ['Ad set', L.adset],
                ] as [string, string][]
              ).map(([k, v]) => (
                <div key={k} className="flex flex-col gap-0.5">
                  <dt className="text-ink-mute">{k}</dt>
                  <dd className="m-0 font-medium">{v}</dd>
                </div>
              ))}
            </dl>
            {L.answers.length ? (
              <dl className="m-0 flex flex-col gap-2 rounded-[10px] bg-well p-3 text-[13px]">
                {L.answers.map(([q, a]) => (
                  <div key={q} className="flex flex-col gap-0.5">
                    <dt className="text-xs text-ink-mute">{q}</dt>
                    <dd className="m-0 break-all text-ink">
                      {/^https?:\/\//.test(a) ? (
                        <span className="flex items-start gap-2">
                          <a href={a} target="_blank" rel="noreferrer" className="min-w-0 font-medium text-plum">
                            {a}
                          </a>
                          <button
                            type="button"
                            onClick={() =>
                              navigator.clipboard.writeText(a).then(
                                () => setToast('Link copied.'),
                                () => setToast('Could not copy the link.'),
                              )
                            }
                            className="shrink-0 cursor-pointer rounded-md border border-line bg-white px-2 py-0.5 text-xs font-medium text-ink-soft hover:text-ink"
                          >
                            Copy link
                          </button>
                        </span>
                      ) : (
                        a
                      )}
                    </dd>
                  </div>
                ))}
              </dl>
            ) : null}
          </Card>

          {L.thread.length ? (
            <Card className="flex flex-col gap-3">
              <CardHead
                title={L.source.includes('comment') ? 'Comments' : 'Conversation'}
                aside={`${L.thread.length} message${L.thread.length === 1 ? '' : 's'}`}
              />
              <ol className="m-0 flex max-h-[480px] list-none flex-col gap-2 overflow-y-auto p-0">
                {L.thread.map((m, i) => (
                  <li key={i} className={`flex max-w-[85%] flex-col gap-0.5 ${m.me ? 'items-end self-end' : 'items-start'}`}>
                    <span
                      className={`whitespace-pre-wrap break-words rounded-[10px] px-3 py-2 text-[13px] ${m.me ? 'bg-chip text-ink-soft' : 'bg-well text-ink'}`}
                    >
                      {!m.me && <MessageCircle size={14} aria-hidden className="mr-1.5 inline align-[-2px] text-plum" />}
                      {m.text}
                    </span>
                    <span className="text-[11px] text-ink-mute">
                      {m.me ? 'You · ' : ''}
                      {new Date(m.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
                    </span>
                  </li>
                ))}
              </ol>
            </Card>
          ) : null}

          <Card className="flex flex-col gap-1">
            <CardHead title="Activity" aside="1 entry" />
            <div className="grid gap-x-4 gap-y-0.5 py-3 [grid-template-columns:minmax(90px,110px)_1fr]">
              <span className="text-xs text-ink-mute">{L.received}</span>
              <span className="text-[13px] font-semibold text-ink">Lead created from {L.source}</span>
              <span />
              <p className="m-0 text-[13px] text-ink-mute">{L.campaign}</p>
            </div>
          </Card>
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <Card className="flex flex-col gap-3">
            <CardHead title="Owner & status" />
            <Select label="Salesperson" value={rep} options={SALES} onChange={setRep} wide />
            <Select
              label="Status"
              value={status}
              options={['Hot', 'Warm', 'Cold']}
              onChange={(v) => setStatus(v as Temp)}
              wide
            />
            <Select
              label="Collection"
              value={collection}
              options={COLLECTIONS}
              onChange={setCollection}
              wide
            />
          </Card>

          <Card className="flex flex-col gap-3">
            <CardHead
              title="Next task"
              aside={
                <a
                  href="#/tasks"
                  onClick={(e) => {
                    e.preventDefault()
                    go('tasks')
                  }}
                  className="text-[13px] font-semibold"
                >
                  All tasks
                </a>
              }
            />
            {task ? (
              <div className="flex flex-col gap-0.5 rounded-[10px] bg-[#F3EFF1] p-3">
                <span className="text-[13px] font-semibold text-plum">
                  {task.title} — {task.time}
                </span>
                <span className="text-xs text-ink-mute">{task.rep} · also shows in the Calendar</span>
              </div>
            ) : (
              <p className="m-0 text-[13px] text-ink-mute">No task yet.</p>
            )}
            <button
              type="button"
              className="min-h-10 cursor-pointer rounded-[10px] border border-line bg-surface text-[13px] font-semibold text-ink"
            >
              + Add task for this lead
            </button>
          </Card>

          <Card className="flex flex-col gap-3">
            <CardHead title="Notes" />
            <label className="flex flex-col gap-1 text-xs font-medium text-ink-mute">
              Add a note
              <textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) addNote()
                }}
                rows={2}
                placeholder="e.g. Prefers rose-gold finish"
                className="resize-y rounded-[10px] border border-[#DCD5D1] bg-surface px-3 py-2 text-[13px] text-ink"
              />
            </label>
            {note.trim() ? (
              <button
                type="button"
                onClick={addNote}
                className="min-h-10 w-fit cursor-pointer rounded-[10px] border-0 bg-rail px-4 text-[13px] font-semibold text-white"
              >
                Save note
              </button>
            ) : null}
            {notes.map((n, i) => (
              <div key={i} className="flex flex-col gap-1 rounded-[10px] bg-well p-3">
                <p className="m-0 text-[13px] text-ink">{n.text}</p>
                <span className="text-xs text-ink-mute">
                  {n.who} · {n.at}
                </span>
              </div>
            ))}
          </Card>

          <Card className="flex flex-col gap-2">
            <CardHead title="AI genuineness" aside={ai ? `${ai.score} / 100` : undefined} />
            {ai ? (
              <>
                <AiBadge s={ai} />
                <dl className="m-0 grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
                  {(Object.keys(PARTS) as (keyof typeof PARTS)[]).map((k) => (
                    <div key={k} className="flex justify-between gap-2">
                      <dt className="capitalize text-ink-mute">{k}</dt>
                      <dd className="m-0 font-medium text-ink">
                        {ai.parts[k]} / {PARTS[k]}
                      </dd>
                    </div>
                  ))}
                </dl>
                {ai.redFlag ? <p className="m-0 text-xs font-semibold text-bad">Red flag: capped at 15</p> : null}
                <ul className="m-0 flex flex-col gap-1 pl-4 text-[13px] text-ink">
                  {ai.reasons.map((r) => (
                    <li key={r}>{r}</li>
                  ))}
                </ul>
                <button
                  type="button"
                  onClick={aiCheck}
                  disabled={checking}
                  className="min-h-8 w-fit cursor-pointer rounded-lg border border-line bg-surface px-2.5 text-[12px] font-semibold text-ink disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {checking ? 'Checking…' : 'Check again'}
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={aiCheck}
                disabled={checking || autoChecking}
                className="min-h-10 cursor-pointer rounded-[10px] border border-line bg-surface text-[13px] font-semibold text-ink disabled:cursor-not-allowed disabled:opacity-50"
              >
                {checking || autoChecking ? 'Checking…' : 'Check this lead'}
              </button>
            )}
            <p className="m-0 text-xs text-ink-mute">
              Whether the lead looks real, not whether they will buy. AI can be wrong: use it as a warning only.
            </p>
          </Card>

          <Card className="flex flex-col gap-2">
            <CardHead title="Duplicate check" />
            <p className="m-0 text-[13px] text-plum">
              {L.phone === 'No phone'
                ? 'No phone number yet. Once one is added, the CRM checks it for repeat enquiries.'
                : dupes.length
                  ? `Same phone as ${dupes.map((d) => d.name).join(', ')}.`
                  : 'No other lead has this phone number.'}
            </p>
          </Card>
        </div>
      </section>

      {toast ? <Toast text={toast} onDismiss={() => setToast(null)} /> : null}
    </>
  )
}
