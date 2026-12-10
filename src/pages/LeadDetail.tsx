import { useState, type FormEvent } from 'react'
import { MessageCircle, Pencil, Trash2 } from 'lucide-react'
import type { Route } from '../components/Shell'
import { IconBack, IconCalendar, IconPhone, IconPlus, SourceLogo } from '../components/icons'
import { AiBadge, Card, CardHead, Pill, Segmented, Select, Toast } from '../components/ui'
import { PARTS, checkLeads, scoreBusy, useScores } from '../data/score'
import { getActivity, useCrmStore } from '../data/crm'
import { CallDialog, DecisionDialog, moveLead, StageDialog, TaskDialog } from '../components/CrmDialogs'
import { Modal } from '../components/LeadIO'
import { SESSION } from '../data/auth'
import { can, CATEGORIES, DOC, purchasesOf, samePerson, save, useCrm } from '../data/db'
import { CopilotCard, KeyDateRows, WishlistCard } from '../components/LeadModules'
import { FORM_INFO, LEADS, OPEN_LEAD, SALESPEOPLE, TASKS, isEventImport, managerOf, managers, scoreOf, aiChecks, waLink, leadNo } from '../data/store'
import { COLLECTIONS, DECISIONS, DECISION_COLOR, STAGE_COLOR, TEMP_PILL, type Decision, type Lead, type Stage, type Task } from '../data/types'

/** The stages a lead walks through in order. Decisions (Not interested, Future contact) sit beside them. */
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

const SALES = ['Unassigned', ...SALESPEOPLE]
const TASK_ICON = 'flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-ink-mute hover:bg-well hover:text-ink'
/** An event as a dropdown choice: name and date, so two events with one name stay apart. */
const eventLabel = (id?: string) => {
  const x = DOC.events.find((e) => e.id === id)
  return x ? `${x.name} · ${x.date}` : 'No event'
}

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
  action?: string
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
        {action ? (
          <button
            type="button"
            onClick={onAction}
            className="min-h-8 cursor-pointer whitespace-nowrap rounded-lg border border-line bg-surface px-2.5 text-[12px] font-semibold text-ink"
          >
            {action}
          </button>
        ) : null}
      </div>
    </div>
  )
}

type Props = {
  go: (r: Route) => void
}

type Field = { key: 'name' | 'phone' | 'alt' | 'email' | 'city' | 'birthday' | 'anniversary' | 'address'; label: string; type?: string }

/** Add or change one contact detail. Saving it empty clears it (name, phone and email go back to Meta's). */
function ContactDialog({ lead, field, value, onClose, onDone }: { lead: Lead; field: Field; value: string; onClose: () => void; onDone: (msg: string) => void }) {
  const [v, setV] = useState(value)
  const [err, setErr] = useState('')
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (field.key === 'name' && !v.trim()) return setErr('Enter a name.')
    const error = save([{ t: 'lead', id: lead.id, name: lead.name, patch: { contact: { [field.key]: v } } }])
    if (error) return setErr(error)
    onDone(v.trim() ? `${field.label} saved.` : `${field.label} cleared.`)
  }
  const cls = 'min-h-10 w-full rounded-[10px] border border-[#DCD5D1] bg-surface px-2.5 text-[13px] text-ink'
  return (
    <Modal title={`${value ? 'Edit' : 'Add'} ${field.label.toLowerCase()} for ${lead.name}`} onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1 text-xs font-medium text-ink-mute">
          {field.label}
          {field.key === 'address' ? (
            <textarea autoFocus rows={3} className={`${cls} py-2`} value={v} onChange={(e) => setV(e.target.value)} />
          ) : (
            <input autoFocus type={field.type ?? 'text'} className={cls} value={v} onChange={(e) => setV(e.target.value)} />
          )}
        </label>
        {err ? (
          <p role="alert" className="m-0 text-sm text-bad">
            {err}
          </p>
        ) : null}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="min-h-10 cursor-pointer rounded-[10px] border border-[#DCD5D1] bg-surface px-3.5 text-sm font-semibold text-ink-soft">
            Cancel
          </button>
          <button type="submit" className="min-h-10 cursor-pointer rounded-[10px] border-0 bg-rail px-4 text-sm font-semibold text-white">
            Save
          </button>
        </div>
      </form>
    </Modal>
  )
}

export default function LeadDetail(props: Props) {
  const L = OPEN_LEAD.id ? LEADS.find((l) => l.id === OPEN_LEAD.id) : LEADS.find((l) => !!l.no && leadNo(l.no) === OPEN_LEAD.no)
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

function LeadView({ L, go }: Props & { L: Lead }) {
  useCrm()
  const stage = L.stage
  const e = DOC.leads[L.id] ?? {}
  const [dialog, setDialog] = useState<'call' | 'task' | Stage | null>(null)
  const [decision, setDecision] = useState<Decision | '' | null>(null)
  const [deleting, setDeleting] = useState(false)
  const boss = SESSION.user?.role === 'owner' || SESSION.user?.role === 'manager'
  const [field, setField] = useState<Field | null>(null)
  // Owner or manager filling in the price of a sale a salesperson logged without one.
  const [pricing, setPricing] = useState<{ n: number; amount: string; bill: string } | null>(null)
  const seller = SESSION.user?.role === 'sales'
  const [tab, setTab] = useState<'overview' | 'profile' | 'quotes' | 'activity'>('overview')
  const c = e.contact ?? {}
  const form = FORM_INFO.get(L.id)
  const editable = can('leads.edit')
  /** The button for a contact row: Edit when there is a value, + Add when not, nothing without edit rights. */
  const act = (f: Field, value: string | null | undefined) =>
    !editable || value?.includes('•')
      ? {}
      : { action: value ? 'Edit' : `+ Add ${f.label.toLowerCase()}`, onAction: () => setField(f) }
  const [note, setNote] = useState('')
  const openTasks = TASKS.filter((t) => !t.done && (t.leadId ? t.leadId === L.id : t.lead === L.name)).sort((a, b) =>
    `${a.date ?? ''}${a.at ?? ''}`.localeCompare(`${b.date ?? ''}${b.at ?? ''}`),
  )
  const [editTask, setEditTask] = useState<Task | null>(null)
  const dupes = samePerson(L)
  const [toast, setToast] = useState<string | null>(null)
  const [checking, setChecking] = useState(false)
  useScores()
  useCrmStore()
  // The CRM's own log (stages, calls, visits, purchases) with the module activity (wishlist, estimates, orders).
  const leadActivity = [
    ...getActivity(L.id),
    ...(e.log ?? []).map((x, i) => ({ id: `log${i}`, at: x.at, summary: x.text, actor: x.who, detail: '' })),
  ].sort((x, y) => y.at.localeCompare(x.at))
  const autoChecking = scoreBusy()
  // Event guests imported from Excel get no AI genuineness and no AI replies.
  const noAi = isEventImport(L)
  // AI genuineness: Instagram and Facebook leads only.
  const ai = scoreOf(L)
  const aiCheck = async () => {
    setChecking(true)
    setToast(await checkLeads([L]).catch((e: Error) => `AI check failed: ${e.message}`))
    setChecking(false)
  }

  const reached = PATH.indexOf(stage)
  const been = new Set(L.reached ?? PATH.slice(0, reached + 1))
  /** Save, and say what went wrong if it was refused. */
  const edit = (patch: { rep?: string; status?: string; collection?: string; collections?: string[]; category?: string; event?: string; refBy?: string }, ok: string) =>
    setToast(save([{ t: 'lead', id: L.id, name: L.name, patch }]) ?? ok)

  const addNote = () => {
    const text = note.trim()
    if (!text) return
    const err = save([{ t: 'note', id: L.id, text }])
    if (!err) setNote('')
    setToast(err ?? 'Note saved on this lead.')
  }

  const changeStage = (pick: Stage) => {
    if (pick === stage) return
    if (!can('leads.stage')) return setToast('You are not allowed to change stages.')
    const r = moveLead(L, pick)
    if (r === 'detail') setDialog(pick)
    else setToast(r ?? `Moved to ${pick}.`)
  }
  const closeDialog = () => setDialog(null)
  const dialogDone = (msg: string) => {
    setDialog(null)
    setToast(msg)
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
              <Pill tone={TEMP_PILL[L.status]}>{L.status}</Pill>
              <AiBadge s={ai} />
              <span className="flex items-center gap-2 rounded-md bg-[#F3F0EE] px-2 py-1 text-xs font-medium text-[#3F3A36]">
                <span
                  aria-hidden="true"
                  className="h-2 w-2 rounded-[2px]"
                  style={{ background: STAGE_COLOR[stage] }}
                />
                {stage}
              </span>
              {L.flag ? (
                <span className="rounded-md px-2 py-1 text-xs font-semibold text-white" style={{ background: DECISION_COLOR[L.flag] }}>
                  {L.flag}
                  {L.flagDate ? ` · ${L.flagDate}` : ''}
                </span>
              ) : null}
            </div>
            <p className="m-0 text-sm text-ink-soft">
              {L.no ? <span className="font-mono">{leadNo(L.no)} · </span> : null}
              {L.phone} · {L.collection}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => setDialog('call')}
              className="flex min-h-10 cursor-pointer items-center gap-2 rounded-[10px] border border-line bg-surface px-3.5 text-[13px] font-semibold text-ink"
            >
              <IconPhone />
              Log call
            </button>
            <button
              type="button"
              onClick={() => setDialog('Visit scheduled')}
              className="flex min-h-10 cursor-pointer items-center gap-2 rounded-[10px] border border-line bg-surface px-3.5 text-[13px] font-semibold text-ink"
            >
              <IconCalendar size={16} />
              {e.visitAt ? 'Change visit' : 'Schedule visit'}
            </button>
            <button
              type="button"
              onClick={() => setDialog('task')}
              className="flex min-h-10 cursor-pointer items-center gap-2 rounded-[10px] bg-rail px-3.5 text-[13px] font-semibold text-white"
            >
              <IconPlus />
              Add task
            </button>
            {boss ? (
              <button
                type="button"
                onClick={() => setDeleting(true)}
                className="flex min-h-10 cursor-pointer items-center gap-2 rounded-[10px] border border-line bg-surface px-3.5 text-[13px] font-semibold text-bad"
              >
                <Trash2 size={15} />
                Delete
              </button>
            ) : null}
          </div>
        </div>

        {/* Stage track is the stage control: click a step to move the lead there. Steps it skipped stay grey. Decisions sit beside it. */}
        <div className="flex flex-wrap items-end gap-x-6 gap-y-3 border-t border-line-soft pt-4">
          <ol aria-label="Stage" className="m-0 grid min-w-0 flex-1 basis-[480px] list-none gap-1.5 p-0 [grid-template-columns:repeat(auto-fit,minmax(70px,1fr))]">
            {PATH.map((s, i) => (
              <li key={s}>
                <button
                  type="button"
                  aria-current={i === reached ? 'step' : undefined}
                  onClick={() => changeStage(s)}
                  title={i === reached ? 'Current stage' : `${been.has(s) ? '' : 'Skipped · '}Move to ${s}`}
                  className="group flex w-full cursor-pointer flex-col gap-1.5 rounded-md border-0 bg-transparent px-0 py-1 text-left"
                >
                  <span
                    aria-hidden="true"
                    className="block h-1.5 w-full rounded-full transition-opacity group-hover:opacity-70"
                    style={{ background: been.has(s) ? STAGE_COLOR[stage] : 'var(--color-line)' }}
                  />
                  <span
                    className={`text-[11px] ${i === reached ? 'font-semibold text-ink' : 'font-medium text-ink-mute group-hover:text-ink'}`}
                  >
                    {s}
                  </span>
                </button>
              </li>
            ))}
          </ol>

          <div role="group" aria-label="Decision" className="flex items-center gap-1.5 border-l border-line-soft pl-6">
            {DECISIONS.map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={L.flag === s}
                title={L.flag === s ? 'Click to take this decision off' : `Mark ${s}; the stage stays`}
                onClick={() => (can('leads.stage') ? setDecision(L.flag === s ? '' : s) : setToast('You are not allowed to change stages.'))}
                className={`min-h-8 cursor-pointer whitespace-nowrap rounded-lg border px-2.5 text-[12px] font-semibold ${
                  L.flag === s ? 'border-transparent text-white' : 'border-line bg-surface text-ink-soft'
                }`}
                style={L.flag === s ? { background: DECISION_COLOR[s] } : undefined}
              >
                {L.flag === s ? `✓ ${s}` : s}
              </button>
            ))}
          </div>
        </div>
        <p className="m-0 -mt-1 text-[12px] text-ink-mute">
          Click a step to move this lead. &ldquo;Visit scheduled&rdquo; asks for the time and &ldquo;Purchased&rdquo; for what they bought.
          &ldquo;Not interested&rdquo; and &ldquo;Future contact&rdquo; are decisions: the stage stays, and clicking again takes them off.
        </p>
      </Card>


      {/* Left: tabbed workspace so only one focused view is shown at a time. Right: owner, task, notes. */}
      <section className="grid items-start gap-4 [grid-template-columns:minmax(0,1fr)] lg:[grid-template-columns:minmax(0,1.9fr)_minmax(270px,1fr)]">
        <div className="flex min-w-0 flex-col gap-4">
          <Segmented
            label="Lead sections"
            value={tab}
            onChange={setTab}
            options={[
              { id: 'overview', label: 'Overview' },
              { id: 'profile', label: dupes.length ? `Profile & source (${dupes.length + 1})` : 'Profile & source' },
              { id: 'quotes', label: 'Occasion & budget' },
              { id: 'activity', label: `Activity (${leadActivity.length + 1})` },
            ]}
          />

          {tab === 'overview' ? (
            <>
              {dupes.length ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[#F3D3CD] bg-[#FFF4F2] px-4 py-2.5 text-[13px] text-[#5C1610]">
                  <span>
                    <strong>Repeat enquiry:</strong> {dupes.length} other lead{dupes.length === 1 ? '' : 's'} with the same phone/email.
                  </span>
                  <button
                    type="button"
                    onClick={() => setTab('profile')}
                    className="cursor-pointer border-0 bg-transparent p-0 text-xs font-semibold text-plum underline"
                  >
                    View matches →
                  </button>
                </div>
              ) : null}

              <Card className="grid gap-3 text-[13px] sm:grid-cols-3">
                <div>
                  <span className="block text-xs text-ink-mute">Phone &amp; email</span>
                  <span className="font-semibold text-ink">{L.phone}</span>
                  {L.phone !== 'No phone' && !L.phone.includes('•') ? (
                    <a href={waLink(L.phone)} target="_blank" rel="noreferrer" className="ml-2 text-xs font-semibold text-plum">
                      WhatsApp
                    </a>
                  ) : null}
                  {L.email ? <span className="block truncate text-xs text-ink-soft">{L.email}</span> : null}
                </div>
                <div>
                  <span className="block text-xs text-ink-mute">Source &amp; campaign</span>
                  <span className="font-semibold text-ink">{L.source}</span>
                  <span className="block truncate text-xs text-ink-soft">{L.campaign}</span>
                </div>
                <div>
                  <span className="block text-xs text-ink-mute">Received</span>
                  <span className="font-semibold text-ink">{L.received}</span>
                  {c.city ? <span className="block text-xs text-ink-soft">{c.city}</span> : null}
                </div>
              </Card>

              {L.thread.length ? (
                <Card className="flex flex-col gap-3">
                  <CardHead
                    title={L.source.includes('comment') ? 'Comments' : 'Conversation'}
                    aside={`${L.thread.length} message${L.thread.length === 1 ? '' : 's'}`}
                  />
                  <ol className="m-0 flex max-h-[420px] list-none flex-col gap-2 overflow-y-auto p-0">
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

              {/* Links (profile URLs and the like) live in Profile & source, not here. */}
              {L.answers.some(([, a]) => !/^https?:\/\//.test(a)) ? (
                <Card className="flex flex-col gap-2.5">
                  <CardHead title="Form answers" />
                  <dl className="m-0 grid gap-3 sm:grid-cols-2 text-[13px]">
                    {L.answers.filter(([, a]) => !/^https?:\/\//.test(a)).map(([q, a]) => (
                      <div key={q} className="flex flex-col gap-0.5 rounded-[10px] bg-well p-2.5">
                        <dt className="text-xs text-ink-mute">{q}</dt>
                        <dd className="m-0 break-all font-medium text-ink">{a}</dd>
                      </div>
                    ))}
                  </dl>
                </Card>
              ) : null}

              {noAi ? null : <CopilotCard lead={L} onApplyCollection={(col) => edit({ collection: col }, `Collection set to ${col}.`)} onToast={setToast} />}
            </>
          ) : null}

          {tab === 'profile' ? (
            <>
              <Card className="flex flex-col gap-1">
                <CardHead title="Contact information" aside="Missing details can be added by hand" />
                <dl className="m-0 flex flex-col">
                  <Row
                    label="Full name"
                    value={L.name}
                    chip={c.name ? 'Edited' : L.answers[0]?.[0] === 'Form' ? 'From form' : 'From Meta'}
                    {...act({ key: 'name', label: 'Name' }, L.name)}
                  />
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
                  {(
                    [
                      [{ key: 'phone', label: 'Phone', type: 'tel' }, L.phone === 'No phone' ? null : L.phone, c.phone ? 'Edited' : 'From Meta'],
                      [{ key: 'alt', label: 'Alternate phone', type: 'tel' }, c.alt, undefined],
                      [{ key: 'email', label: 'Email', type: 'email' }, L.email || null, c.email ? 'Edited' : 'From Meta'],
                      [{ key: 'city', label: 'City / area' }, c.city || form?.city, c.city ? undefined : 'From Meta form'],
                      [{ key: 'address', label: 'Address' }, c.address || form?.address, c.address ? undefined : 'From Meta form'],
                    ] as [Field, string | null | undefined, string | undefined][]
                  ).map(([f, value, chip]) => (
                    <Row
                      key={f.key}
                      label={f.label}
                      value={value || null}
                      chip={value ? chip : undefined}
                      {...act(f, value)}
                    />
                  ))}
                  <KeyDateRows lead={L} onToast={setToast} editable={!!editable} />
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

              <Card className="flex flex-col gap-2">
                <CardHead title="Repeat customer check" aside={dupes.length ? `${dupes.length + 1} enquiries` : undefined} />
                {dupes.length ? (
                  <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                    {dupes.map((d) => {
                      const p = DOC.leads[d.id]?.purchase
                      return (
                        <li key={d.id} className="flex flex-col gap-0.5 rounded-[10px] bg-well p-2.5 text-[13px]">
                          <a
                            href="#/lead"
                            onClick={(ev) => {
                              ev.preventDefault()
                              OPEN_LEAD.id = d.id
                              go('lead')
                            }}
                            className="font-semibold text-plum no-underline"
                          >
                            {d.name}
                          </a>
                          <span className="text-xs text-ink-mute">
                            {d.source} · {d.received} · {d.stage} · {d.rep}
                          </span>
                          {p ? <span className="text-xs font-semibold text-[#15803D]">Bought {p.items}{p.amount && !seller ? ` · ₹${p.amount.toLocaleString('en-IN')}` : ''}</span> : null}
                        </li>
                      )
                    })}
                  </ul>
                ) : (
                  <p className="m-0 text-[13px] text-ink-mute">
                    {L.phone === 'No phone' && !L.email ? 'No phone or email yet to match on.' : 'No other lead has this phone or email.'}
                  </p>
                )}
              </Card>
            </>
          ) : null}

          {tab === 'quotes' ? (
            <>
              <WishlistCard lead={L} />
            </>
          ) : null}

          {tab === 'activity' ? (
            <Card className="flex flex-col gap-1">
              <CardHead title="Action history" aside={`${leadActivity.length + 1} ${leadActivity.length === 0 ? 'entry' : 'entries'}`} />
              {leadActivity.map((a) => (
                <div key={a.id} className="grid gap-x-4 gap-y-0.5 border-b border-line-soft py-2.5 [grid-template-columns:minmax(90px,110px)_1fr]">
                  <span className="text-xs text-ink-mute">
                    {new Date(a.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
                  </span>
                  <span className="text-[13px] font-semibold text-ink">{a.summary}</span>
                  <span className="text-[11px] text-ink-mute">{a.actor}</span>
                  {a.detail ? <p className="m-0 text-xs text-ink-mute">{a.detail}</p> : <span />}
                </div>
              ))}
              <div className="grid gap-x-4 gap-y-0.5 py-3 [grid-template-columns:minmax(90px,110px)_1fr]">
                <span className="text-xs text-ink-mute">{L.received}</span>
                <span className="text-[13px] font-semibold text-ink">Lead created from {L.source}</span>
                <span />
                <p className="m-0 text-[13px] text-ink-mute">{L.campaign}</p>
              </div>
            </Card>
          ) : null}
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <Card className="flex flex-col gap-3">
            <CardHead title="Owner & status" />
            {/* The salesperson's manager, shown with them. */}
            <p className="m-0 text-[13px] text-ink-soft">
              Manager: <strong className="text-ink">{managerOf(L.rep) || (managers().includes(L.rep) ? L.rep : 'No manager')}</strong>
            </p>
            {can('leads.assign') ? (
              <Select label="Salesperson" value={L.rep} options={[...new Set([...SALES, L.rep])]} onChange={(v) => edit({ rep: v }, `Assigned to ${v}.`)} wide />
            ) : (
              <p className="m-0 text-[13px] text-ink-soft">Salesperson: <strong className="text-ink">{L.rep}</strong></p>
            )}
            {can('leads.edit') ? (
              <>
                <Select label="Status" value={L.status} options={['Hot', 'Warm', 'Cold']} onChange={(v) => edit({ status: v }, `Marked ${v}.`)} wide />
                {SESSION.user?.role === 'owner' || !L.collection || L.collection === '—' ? (
                  <Select label="Collection" value={L.collection} options={[...new Set([L.collection, ...COLLECTIONS])]} onChange={(v) => edit({ collection: v }, `Collection set to ${v}.`)} wide />
                ) : (
                  <p className="m-0 flex flex-col gap-1 text-xs font-medium text-ink-mute">
                    Original collection
                    <span className="text-[13px] font-semibold text-ink" title="Only the owner can change the collection the lead came in for">
                      {L.collection}
                    </span>
                  </p>
                )}
                <div className="flex flex-col gap-1.5 text-xs font-medium text-ink-mute">
                  Also interested in
                  {L.collections?.length ? (
                    <span className="flex flex-wrap gap-1.5">
                      {L.collections.map((c) => (
                        <span key={c} className="inline-flex items-center gap-1 rounded-md bg-chip px-2 py-0.5 text-[12px] font-medium text-ink">
                          {c}
                          {SESSION.user?.role === 'owner' ? (
                            <button
                              type="button"
                              aria-label={`Remove ${c}`}
                              onClick={() => edit({ collections: L.collections!.filter((x) => x !== c) }, `${c} removed.`)}
                              className="cursor-pointer border-0 bg-transparent p-0 text-ink-mute hover:text-bad"
                            >
                              ×
                            </button>
                          ) : null}
                        </span>
                      ))}
                    </span>
                  ) : null}
                  <select
                    aria-label="Add a collection"
                    value=""
                    onChange={(ev) => ev.target.value && edit({ collections: [...(L.collections ?? []), ev.target.value] }, `${ev.target.value} added.`)}
                    className="min-h-10 w-full rounded-[10px] border border-[#DCD5D1] bg-surface px-2.5 text-[13px] text-ink"
                  >
                    <option value="">+ Add a collection</option>
                    {COLLECTIONS.filter((c) => c !== L.collection && !L.collections?.includes(c)).map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </div>
                <Select
                  label="Category"
                  value={L.category || 'Regular'}
                  options={[...CATEGORIES]}
                  onChange={(v) => edit({ category: v === 'Regular' ? '' : v }, `Marked ${v}.`)}
                  wide
                />
                {DOC.events.length ? (
                  <Select
                    label="Came through event"
                    value={eventLabel(L.event)}
                    options={['No event', ...DOC.events.map((x) => eventLabel(x.id))]}
                    onChange={(v) => {
                      const id = DOC.events.find((x) => eventLabel(x.id) === v)?.id ?? ''
                      edit({ event: id }, id ? `Linked to ${v}.` : 'Removed from the event.')
                    }}
                    wide
                  />
                ) : null}
                <label className="flex flex-col gap-1 text-xs font-medium text-ink-mute">
                  Referred by
                  <input
                    key={L.id}
                    defaultValue={L.refBy ?? ''}
                    placeholder="Who sent them, if anyone"
                    onBlur={(ev) => {
                      const v = ev.target.value.trim()
                      if (v !== (L.refBy ?? '')) edit({ refBy: v }, v ? `Referred by ${v}.` : 'Referrer removed.')
                    }}
                    className="min-h-10 w-full rounded-[10px] border border-[#DCD5D1] bg-surface px-3 text-[13px] text-ink placeholder:text-ink-mute"
                  />
                </label>
              </>
            ) : L.category || L.refBy ? (
              <p className="m-0 text-[13px] text-ink-soft">
                {L.category ? <>Category: <strong className="text-ink">{L.category}</strong> </> : null}
                {L.refBy ? <>· Referred by <strong className="text-ink">{L.refBy}</strong></> : null}
              </p>
            ) : null}
          </Card>

          {(() => {
            const ps = purchasesOf(e)
            if (!ps.length) return null
            const total = ps.reduce((n, x) => n + x.amount, 0)
            const events = DOC.events as { id: string; name: string }[]
            return (
              <Card className="flex flex-col gap-2.5">
                <CardHead
                  title={ps.length > 1 ? `Purchases (${ps.length})` : 'Purchase'}
                  aside={
                    can('leads.purchase') ? (
                      <button
                        type="button"
                        onClick={() => setDialog('Purchased')}
                        className="cursor-pointer border-0 bg-transparent p-0 text-xs font-semibold text-plum underline"
                      >
                        + Add purchase
                      </button>
                    ) : undefined
                  }
                />
                {ps.length > 1 && !seller ? (
                  <p className="m-0 text-xl font-bold text-[#15803D]">
                    ₹{total.toLocaleString('en-IN')} <span className="text-xs font-normal text-ink-mute">total</span>
                  </p>
                ) : null}
                <div className="flex flex-col gap-2">
                  {ps.map((p, i) => ({ p, n: i })).reverse().map(({ p, n }) => {
                    const evName = p.eventId ? (events.find((x) => x.id === p.eventId)?.name ?? 'Event') : undefined
                    const srcLabel = evName ? `Event: ${evName}` : p.refBy ? `Ref: ${p.refBy}` : p.source || L.source
                    return (
                      <div key={n} className="flex flex-col gap-0.5 rounded-[10px] bg-well p-2.5">
                        <div className="flex items-center justify-between gap-2">
                          {seller ? (
                            <span className="text-sm font-bold text-ink">{p.items}</span>
                          ) : p.amount ? (
                            <span className="text-sm font-bold text-[#15803D]">₹{p.amount.toLocaleString('en-IN')}</span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setPricing({ n, amount: '', bill: p.bill ?? '' })}
                              className="cursor-pointer border-0 bg-transparent p-0 text-xs font-semibold text-plum underline"
                            >
                              Add amount
                            </button>
                          )}
                          <span className="flex flex-wrap justify-end gap-1">
                            <Pill tone="bg-surface text-ink-soft">{n ? 'Repeat' : 'First'}</Pill>
                            {srcLabel ? <Pill tone="bg-surface text-plum">{srcLabel}</Pill> : null}
                          </span>
                        </div>
                        {seller ? null : (
                          <span className="text-[13px] text-ink">
                            {p.items}
                            {p.weight ? ` · ${p.weight}` : ''}
                          </span>
                        )}
                        {pricing?.n === n ? (
                          <form
                            className="flex flex-wrap items-end gap-2"
                            onSubmit={(ev) => {
                              ev.preventDefault()
                              const err = save([{ t: 'price', id: L.id, n, amount: Number(pricing.amount.replace(/[^\d.]/g, '')), bill: pricing.bill.trim() }])
                              setToast(err ?? 'Amount saved.')
                              if (!err) setPricing(null)
                            }}
                          >
                            <input
                              aria-label="Amount (₹)"
                              required
                              autoFocus
                              inputMode="decimal"
                              placeholder="Amount (₹)"
                              value={pricing.amount}
                              onChange={(ev) => setPricing({ ...pricing, amount: ev.target.value })}
                              className="min-h-8 w-28 rounded-lg border border-line bg-surface px-2 text-xs"
                            />
                            <input
                              aria-label="Bill number"
                              placeholder="Bill number"
                              value={pricing.bill}
                              onChange={(ev) => setPricing({ ...pricing, bill: ev.target.value })}
                              className="min-h-8 w-28 rounded-lg border border-line bg-surface px-2 text-xs"
                            />
                            <button type="submit" className="min-h-8 cursor-pointer rounded-lg border-0 bg-ink px-3 text-xs font-semibold text-white">Save</button>
                            <button type="button" onClick={() => setPricing(null)} className="min-h-8 cursor-pointer rounded-lg border border-line bg-surface px-3 text-xs">Cancel</button>
                          </form>
                        ) : null}
                        <span className="text-[11px] text-ink-mute">
                          {p.at ? new Date(p.at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : ''}
                          {p.bill && !seller ? `${p.at ? ' · ' : ''}Bill ${p.bill}` : ''}
                        </span>
                      </div>
                    )
                  })}
                </div>
              </Card>
            )
          })()}

          {e.visitAt ? (
            <Card className="flex flex-col gap-1.5">
              <CardHead
                title="Studio visit"
                aside={
                  <a href="#/visits" onClick={(ev) => (ev.preventDefault(), go('visits'))} className="text-[13px] font-semibold">
                    Visits
                  </a>
                }
              />
              <p className="m-0 text-[13px] font-semibold text-ink">
                {new Date(e.visitAt).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
              </p>
              <span className="text-xs text-ink-mute">
                {e.visit?.arrived
                  ? `Came in${e.visit.consultant ? ` · with ${e.visit.consultant}` : ''}${e.visit.outcome ? ` · ${e.visit.outcome}` : ''}`
                  : e.visit?.noShow
                    ? 'Did not come'
                    : e.visit?.confirmed
                      ? 'Confirmed'
                      : 'Not confirmed yet'}
              </span>
            </Card>
          ) : null}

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
            {openTasks.length ? (
              <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                {openTasks.map((t, i) => (
                  <li key={t.id} className={`flex items-start gap-2 rounded-[10px] p-3 ${i === 0 ? 'bg-[#F3EFF1]' : 'border border-line-soft'}`}>
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className={`text-[13px] font-semibold ${i === 0 ? 'text-plum' : 'text-ink'}`}>
                        {t.title} — {t.time}
                      </span>
                      <span className="text-xs text-ink-mute">
                        {t.rep}
                        {i === 0 ? ' · next up, also in the Calendar' : ''}
                      </span>
                    </span>
                    {can('tasks.edit') ? (
                      <button type="button" aria-label={`Edit ${t.title}`} title="Edit task" onClick={() => setEditTask(t)} className={TASK_ICON}>
                        <Pencil size={14} />
                      </button>
                    ) : null}
                    {can('tasks.delete') ? (
                      <button
                        type="button"
                        aria-label={`Delete ${t.title}`}
                        title="Delete task"
                        onClick={() => window.confirm(`Delete the task "${t.title}"?`) && setToast(save([{ t: 'untask', id: t.id }]) ?? 'Task deleted.')}
                        className={`${TASK_ICON} hover:text-bad`}
                      >
                        <Trash2 size={14} />
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="m-0 text-[13px] text-ink-mute">No task yet.</p>
            )}
            <button
              type="button"
              onClick={() => setDialog('task')}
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
            {(e.notes ?? []).map((n, i) => (
              <div key={i} className="flex flex-col gap-1 rounded-[10px] bg-well p-3">
                <p className="m-0 whitespace-pre-wrap text-[13px] text-ink">{n.text}</p>
                <span className="text-xs text-ink-mute">
                  {n.who} · {new Date(n.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
                </span>
              </div>
            ))}
          </Card>

          {!aiChecks(L) ? null : (
          <Card className="flex flex-col gap-2">
            <CardHead title="AI genuineness" aside={ai ? `${ai.score} / 100` : undefined} />
            {ai ? (
              <details className="group">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-2 select-none">
                  <AiBadge s={ai} />
                  <span className="text-xs font-medium text-plum group-open:hidden">Details ▾</span>
                  <span className="hidden text-xs font-medium text-plum group-open:inline">Hide ▴</span>
                </summary>
                <div className="mt-3 flex flex-col gap-2 border-t border-line-soft pt-2.5">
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
                </div>
              </details>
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
          </Card>
          )}
        </div>
      </section>

      {dialog === 'call' ? <CallDialog lead={L} onClose={closeDialog} onDone={dialogDone} /> : null}
      {dialog === 'task' ? <TaskDialog lead={L} assign={can('tasks.assign') === true} onClose={closeDialog} onDone={dialogDone} /> : null}
      {editTask ? (
        <TaskDialog
          lead={L}
          task={editTask}
          assign={can('tasks.assign') === true}
          onClose={() => setEditTask(null)}
          onDone={(msg) => {
            setEditTask(null)
            setToast(msg)
          }}
        />
      ) : null}
      {/^Call \d$/.test(dialog ?? '') ? (
        <CallDialog lead={L} call={Number(dialog!.slice(5))} onClose={closeDialog} onDone={dialogDone} />
      ) : null}
      {dialog && dialog !== 'call' && dialog !== 'task' && !/^Call \d$/.test(dialog) ? <StageDialog leads={[L]} to={dialog} onClose={closeDialog} onDone={dialogDone} /> : null}
      {field ? (
        <ContactDialog
          lead={L}
          field={field}
          value={field.key === 'name' ? L.name : field.key === 'phone' ? (L.phone === 'No phone' ? '' : L.phone) : field.key === 'email' ? L.email : (c[field.key] ?? '')}
          onClose={() => setField(null)}
          onDone={(msg) => {
            setField(null)
            setToast(msg)
          }}
        />
      ) : null}
      {decision !== null ? (
        <DecisionDialog
          leads={[L]}
          to={decision}
          onClose={() => setDecision(null)}
          onDone={(msg) => {
            setDecision(null)
            setToast(msg)
          }}
        />
      ) : null}
      {deleting ? (
        <Modal title={`Delete ${L.name}?`} onClose={() => setDeleting(false)}>
          <div className="flex flex-col gap-4">
            <p className="m-0 text-[13px] text-ink-soft">
              The lead leaves every list, board and report, and its open tasks are closed. Nothing is erased: the owner can restore it from Leads → Deleted leads.
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setDeleting(false)} className="min-h-10 cursor-pointer rounded-[10px] border border-[#DCD5D1] bg-surface px-3.5 text-sm font-semibold text-ink-soft">
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const err = save([{ t: 'del', id: L.id }])
                  if (err) return setToast(err)
                  go('leads')
                }}
                className="min-h-10 cursor-pointer rounded-[10px] border-0 bg-bad px-4 text-sm font-semibold text-white"
              >
                Delete lead
              </button>
            </div>
          </div>
        </Modal>
      ) : null}
      {toast ? <Toast text={toast} onDismiss={() => setToast(null)} /> : null}
    </>
  )
}
