// Dialogs that save CRM edits: a stage move that needs a detail (purchase, visit time, follow-up
// date), bulk assign and bulk stage change.
import { useState, type FormEvent, type ReactNode } from 'react'
import { DOC, OUTCOMES, busyAt, purchasesOf, save, type Op } from '../data/db'
import { SESSION } from '../data/auth'
import { LEADS, SALESPEOPLE, dayIso, managers, taskWhen, waLink } from '../data/store'
import { COLLECTIONS, SOURCES, STAGES, type Decision, type Lead, type Stage, type Task, type TaskType } from '../data/types'
import { Modal } from './LeadIO'
import { Segmented } from './ui'

const INPUT = 'min-h-10 w-full rounded-[10px] border border-[#DCD5D1] bg-surface px-2.5 text-[13px] text-ink'
const LABEL = 'flex flex-col gap-1 text-xs font-medium text-ink-mute'
const PRIMARY = 'min-h-10 cursor-pointer rounded-[10px] border-0 bg-rail px-4 text-sm font-semibold text-white disabled:opacity-50'
const PLAIN = 'min-h-10 cursor-pointer rounded-[10px] border border-[#DCD5D1] bg-surface px-3.5 text-sm font-semibold text-ink-soft'

/** Stages that ask for a detail before the move is saved. */
export const NEEDS_DETAIL: Stage[] = ['Purchased', 'Visit scheduled']
/** Stages that are a call or a message: the move asks what came of it (optional). */
export const ASKS_OUTCOME: Stage[] = ['Messaged', 'Call 1', 'Call 2', 'Call 3', 'Call 4']

/** Move a lead, or say which dialog to open first. Returns an error, 'detail', or null when saved. */
export function moveLead(l: Lead, to: Stage): string | null {
  if (l.stage === to) return null
  if (NEEDS_DETAIL.includes(to) || ASKS_OUTCOME.includes(to)) return 'detail'
  return save([{ t: 'lead', id: l.id, name: l.name, patch: { stage: to } }])
}

/**
 * Mark leads Not interested or Future contact, or take the mark off (`to` = ''). The stage stays;
 * Future contact asks for the day and books a task for it.
 */
export function DecisionDialog({ leads, to, onClose, onDone }: { leads: Lead[]; to: Decision | ''; onClose: () => void; onDone: (msg: string) => void }) {
  const [followDate, setFollowDate] = useState(dayIso(7))
  const [note, setNote] = useState('')
  const [err, setErr] = useState('')
  const who = leads.length === 1 ? leads[0].name : `${leads.length} leads`
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const patch: Extract<Op, { t: 'lead' }>['patch'] = { flag: to, ...(to === 'Future contact' ? { followDate } : {}), ...(note.trim() ? { outcome: note.trim() } : {}) }
    const error = save(leads.map((l): Op => ({ t: 'lead', id: l.id, name: l.name, patch })))
    if (error) return setErr(error)
    onDone(to ? `${who} marked ${to}.` : `${who} back in the active list.`)
  }
  return (
    <Modal title={to ? `${who}: ${to}` : `${who}: remove decision`} onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <p className="m-0 text-[13px] text-ink-soft">
          {to
            ? `The stage and progress stay as they are. The lead leaves the active lists; find it with the Decision filter.${to === 'Not interested' ? ' Open tasks are closed.' : ''}`
            : 'The lead goes back to the active lists at the stage it is at.'}
        </p>
        {to === 'Future contact' ? (
          <label className={LABEL}>
            Contact them again on
            <input type="date" className={INPUT} required min={dayIso()} value={followDate} onChange={(e) => setFollowDate(e.target.value)} />
            <span className="font-normal">Adds a task for that day.</span>
          </label>
        ) : null}
        <label className={LABEL}>
          Reason (optional)
          <textarea rows={2} className={`${INPUT} py-2`} value={note} onChange={(e) => setNote(e.target.value)} placeholder={to === 'Not interested' ? 'Bought elsewhere, budget too low…' : 'Wedding is next year, call after Diwali…'} />
        </label>
        {err ? (
          <p role="alert" className="m-0 text-sm text-bad">
            {err}
          </p>
        ) : null}
        <Buttons label={to ? `Mark ${to}` : 'Remove decision'} onClose={onClose} />
      </form>
    </Modal>
  )
}

function Buttons({ busy, label, onClose }: { busy?: boolean; label: string; onClose: () => void }) {
  return (
    <div className="flex justify-end gap-2">
      <button type="button" className={PLAIN} onClick={onClose}>
        Cancel
      </button>
      <button type="submit" className={PRIMARY} disabled={busy}>
        {label}
      </button>
    </div>
  )
}

/**
 * Move leads to a stage, asking for what it needs. With no `to`, a stage picker shows (bulk);
 * Purchased and Visit scheduled are one lead at a time, so bulk leaves them out.
 */
export function StageDialog({ leads, to, onClose, onDone }: { leads: Lead[]; to?: Stage; onClose: () => void; onDone: (msg: string) => void }) {
  const one = leads.length === 1
  const lead = leads[0]
  const seen = (DOC.events ?? []) as { id: string; name: string }[]
  // A salesperson is not sent the events list, but may still put a sale down to the event this lead came through.
  const events = lead?.event && !seen.some((x) => x.id === lead.event) ? [...seen, { id: lead.event, name: 'The event they came through' }] : seen
  // Bought before (whatever the stage is now, e.g. moved on to Future contact): this one is a repeat purchase.
  const prior = one ? purchasesOf(DOC.leads[lead.id]) : []
  const alreadyPurchased = prior.length > 0
  // 'Original lead source' would say "Event guest" with no event: for those leads 'Event' says it properly.
  const ownSource = !!lead && lead.source !== 'Event guest'
  const [stage, setStage] = useState<Stage>(to ?? 'Messaged')
  const [err, setErr] = useState('')
  const [p, setP] = useState({ items: '', weight: '', amount: '', bill: '' })
  const [pSource, setPSource] = useState<string>(() =>
    alreadyPurchased ? 'Repeat / Direct' : lead?.event ? 'Event' : 'Original lead source',
  )
  const [pEventId, setPEventId] = useState<string>(() => (alreadyPurchased ? '' : lead?.event ?? ''))
  const [pRefBy, setPRefBy] = useState<string>(() => (alreadyPurchased ? '' : lead?.refBy ?? ''))
  const last = prior.at(-1)
  const [visitAt, setVisitAt] = useState(`${dayIso(1)}T11:00`)
  const [outcome, setOutcome] = useState('')
  const options = one ? STAGES : STAGES.filter((s) => s !== 'Purchased' && s !== 'Visit scheduled')

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const patch: Extract<Op, { t: 'lead' }>['patch'] = { stage }
    if (stage === 'Purchased') {
      const eventId = pSource === 'Event' || pSource === 'Reference' ? pEventId : ''
      patch.purchase = {
        items: p.items,
        weight: p.weight,
        amount: Number(p.amount.replace(/[^\d.]/g, '')),
        bill: p.bill,
        source: pSource === 'Original lead source' ? lead.source : pSource,
        ...(eventId ? { eventId } : {}),
        ...(pSource === 'Reference' && pRefBy.trim() ? { refBy: pRefBy.trim() } : {}),
      }
    }
    if (stage === 'Visit scheduled') patch.visitAt = visitAt
    if (ASKS_OUTCOME.includes(stage) && outcome.trim()) patch.outcome = outcome.trim()
    const error = save(
      leads
        .filter((l) => l.stage !== stage || stage === 'Visit scheduled' || stage === 'Purchased')
        .map((l): Op => ({ t: 'lead', id: l.id, name: l.name, patch })),
    )
    if (error) return setErr(error)
    onDone(
      stage === 'Purchased' && alreadyPurchased
        ? `Added repeat purchase for ${lead.name}.`
        : one
          ? `${lead.name} moved to ${stage}.`
          : `${leads.length} leads moved to ${stage}.`,
    )
  }

  const title =
    stage === 'Purchased' && alreadyPurchased
      ? `${lead.name}: Add repeat purchase`
      : to
        ? `${lead.name}: ${to}`
        : `Change stage of ${leads.length} lead${one ? '' : 's'}`
  return (
    <Modal title={title} onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        {!to ? (
          <label className={LABEL}>
            New stage
            <select className={INPUT} value={stage} onChange={(e) => setStage(e.target.value as Stage)}>
              {options.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
            {!one ? <span className="font-normal">Purchased and Visit scheduled are set one lead at a time.</span> : null}
          </label>
        ) : null}
        {stage === 'Purchased' ? (
          <div className="grid grid-cols-2 gap-3">
            <label className={`${LABEL} col-span-2`}>
              What they bought
              <input className={INPUT} required value={p.items} onChange={(e) => setP({ ...p, items: e.target.value })} placeholder="Bridal choker set, 2 bangles" />
            </label>
            {SESSION.user?.role === 'sales' ? null : (<>
            <label className={LABEL}>
              Weight
              <input className={INPUT} value={p.weight} onChange={(e) => setP({ ...p, weight: e.target.value })} placeholder="42.5 g" />
            </label>
            <label className={LABEL}>
              Amount (₹)
              <input className={INPUT} required inputMode="decimal" value={p.amount} onChange={(e) => setP({ ...p, amount: e.target.value })} placeholder="185000" />
            </label>
            <label className={`${LABEL} col-span-2`}>
              Bill number
              <input className={INPUT} value={p.bill} onChange={(e) => setP({ ...p, bill: e.target.value })} placeholder="SV-2026-0142" />
            </label>
            <label className={`${LABEL} col-span-2`}>
              Purchase source
              <select className={INPUT} value={pSource} onChange={(e) => setPSource(e.target.value)}>
                {ownSource ? <option value="Original lead source">Where the lead came from ({lead?.source})</option> : null}
                <option value="Repeat / Direct">Repeat customer, came back on their own</option>
                <option value="Walk-in">Walk-in</option>
                <option value="Event">Event</option>
                <option value="Reference">Reference</option>
              </select>
              {last ? (
                <span className="font-normal">
                  Bought {prior.length === 1 ? 'once' : `${prior.length} times`} before, last on{' '}
                  {last.at ? new Date(last.at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : 'an earlier date'}
                  {last.source ? ` (${last.source})` : ''}. Credit for this sale goes only where you pick here.
                </span>
              ) : null}
            </label>
            {pSource === 'Event' || (pSource === 'Reference' && events.length > 0) ? (
              <label className={`${LABEL} col-span-2`}>
                {pSource === 'Event' ? 'Which event?' : 'Event (optional)'}
                <select className={INPUT} value={pEventId} onChange={(e) => setPEventId(e.target.value)} required={pSource === 'Event'}>
                  <option value="">None</option>
                  {events.map((ev) => (
                    <option key={ev.id} value={ev.id}>{ev.name}</option>
                  ))}
                </select>
              </label>
            ) : null}
            {pSource === 'Reference' ? (
              <label className={`${LABEL} col-span-2`}>
                Referred by
                <input className={INPUT} value={pRefBy} onChange={(e) => setPRefBy(e.target.value)} placeholder="Name of who sent them" />
              </label>
            ) : null}
            </>)}
          </div>
        ) : null}
        {stage === 'Visit scheduled' ? (
          <label className={LABEL}>
            Visit date and time
            <input type="datetime-local" className={INPUT} required value={visitAt} onChange={(e) => setVisitAt(e.target.value)} />
            <BusyNote at={visitAt} />
            <span className="font-normal">Adds a visit task, and a call to confirm 2 hours before.</span>
          </label>
        ) : null}
        {ASKS_OUTCOME.includes(stage) ? (
          <label className={LABEL}>
            {stage === 'Messaged' ? 'How did the message go?' : `How did ${stage.toLowerCase()} go?`} (optional)
            <textarea
              autoFocus
              rows={3}
              className={`${INPUT} py-2`}
              value={outcome}
              onChange={(e) => setOutcome(e.target.value)}
              placeholder={stage === 'Messaged' ? 'Sent the Regalia catalogue, waiting for a reply' : 'Picked up, wants rose gold, budget around ₹2 lakh'}
            />
            <span className="font-normal">Saved in the lead's action history.</span>
          </label>
        ) : null}
        {err ? (
          <p role="alert" className="m-0 text-sm text-bad">
            {err}
          </p>
        ) : null}
        <Buttons label="Save" onClose={onClose} />
      </form>
    </Modal>
  )
}

type Method = 'manual' | 'group' | 'filter' | 'turns' | 'quota'
const METHODS: { id: Method; label: string; hint: string }[] = [
  { id: 'manual', label: 'Manual', hint: 'Give the leads you ticked to one salesperson.' },
  { id: 'group', label: 'Group', hint: 'Hand a whole campaign or collection to one salesperson.' },
  { id: 'filter', label: 'Filter', hint: 'Match leads by source, stage or collection, then assign them all.' },
  { id: 'turns', label: 'Round-robin', hint: 'Share the leads out evenly, one each in turn.' },
  { id: 'quota', label: 'Quota', hint: 'Set how many leads each salesperson gets.' },
]
const plural = (n: number) => `${n} lead${n === 1 ? '' : 's'}`

/**
 * Assign leads: the ticked ones to one person, a whole campaign or collection, everything matching
 * a filter, or share a pool out by turns or by quota. Open tasks move with the lead.
 */
export function AssignDialog({ leads, onClose, onDone }: { leads: Lead[]; onClose: () => void; onDone: (msg: string) => void }) {
  const n = leads.length
  const [method, setMethod] = useState<Method>(n ? 'manual' : 'turns')
  const [rep, setRep] = useState('')
  const [override, setOverride] = useState(false)
  const [group, setGroup] = useState('')
  const [f, setF] = useState({ source: '', stage: '', collection: '', unassigned: true })
  const [pool, setPool] = useState<'selected' | 'unassigned'>(n ? 'selected' : 'unassigned')
  const [turns, setTurns] = useState<string[]>([])
  const [quota, setQuota] = useState<Record<string, number>>({})
  const [err, setErr] = useState('')

  const load = (r: string) => LEADS.filter((l) => l.rep === r).length
  const unassigned = LEADS.filter((l) => l.rep === 'Unassigned')
  const poolLeads = pool === 'selected' ? leads : unassigned
  const groups = [...new Set(LEADS.flatMap((l) => [l.campaign !== 'No campaign' ? `Campaign: ${l.campaign}` : '', l.collection !== '—' ? `Collection: ${l.collection}` : '']))].filter(Boolean).sort()
  const inGroup = group ? LEADS.filter((l) => group === `Campaign: ${l.campaign}` || group === `Collection: ${l.collection}`) : []
  const matched = LEADS.filter(
    (l) => (!f.source || l.source === f.source) && (!f.stage || l.stage === f.stage) && (!f.collection || l.collection === f.collection) && (!f.unassigned || l.rep === 'Unassigned'),
  )
  const owned = leads.filter((l) => l.rep !== 'Unassigned' && l.rep !== rep)
  const quotaTotal = Object.values(quota).reduce((s, q) => s + q, 0)

  // Each method comes down to a list of (lead, salesperson) pairs, saved in one go: all or none.
  const pairs = (): [Lead, string][] => {
    if (method === 'manual') return leads.map((l) => [l, rep])
    if (method === 'group') return inGroup.map((l) => [l, rep])
    if (method === 'filter') return matched.map((l) => [l, rep])
    if (method === 'turns') return poolLeads.map((l, i) => [l, turns[i % turns.length]])
    const slots = Object.entries(quota).flatMap(([r, q]) => Array<string>(q).fill(r))
    return poolLeads.slice(0, slots.length).map((l, i) => [l, slots[i]])
  }
  const count = { manual: n, group: inGroup.length, filter: matched.length, turns: poolLeads.length, quota: quotaTotal }[method]
  const blocked =
    !count ||
    (['manual', 'group', 'filter'].includes(method) && !rep) ||
    (method === 'turns' && turns.length < 2) ||
    (method === 'quota' && quotaTotal > poolLeads.length) ||
    (method === 'manual' && owned.length > 0 && !override)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (blocked) return
    const error = save(pairs().filter(([l, r]) => l.rep !== r).map(([l, r]): Op => ({ t: 'lead', id: l.id, name: l.name, patch: { rep: r } })))
    if (error) return setErr(error)
    onDone(
      method === 'turns'
        ? `${plural(count)} shared across ${turns.length} people.`
        : method === 'quota'
          ? `${plural(count)} shared out by quota.`
          : rep === 'Unassigned'
            ? `${plural(count)} unassigned.`
            : `${plural(count)} assigned to ${rep}.`,
    )
  }
  const pick = (r: string) => (setRep(r), setErr(''))
  const poolPicker = (
    <Segmented
      label="Leads to share out"
      value={pool}
      onChange={setPool}
      options={[...(n ? [{ id: 'selected' as const, label: `Selected (${n})` }] : []), { id: 'unassigned' as const, label: `All unassigned (${unassigned.length})` }]}
    />
  )

  return (
    <Modal title="Assign leads" onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <div className="overflow-x-auto">
          <Segmented label="How to assign" value={method} onChange={(m) => (setMethod(m), setErr(''))} options={METHODS} />
        </div>
        <p className="m-0 -mt-2 text-xs text-ink-mute">{METHODS.find((m) => m.id === method)!.hint}</p>

        {method === 'manual' ? (
          <>
            {n ? (
              <p className="m-0 rounded-xl bg-chip px-3.5 py-3 text-[13px]">
                <strong className="font-semibold">{plural(n)} selected</strong>
                <span className="block truncate text-xs text-ink-mute">
                  {leads.slice(0, 3).map((l) => l.name).join(', ')}
                  {n > 3 ? ` +${n - 3} more` : ''}
                </span>
              </p>
            ) : (
              <p className="m-0 rounded-xl border border-dashed border-line p-4 text-center text-xs text-ink-mute">
                No leads selected. Tick leads in the table first, or pick another way to assign.
              </p>
            )}
            <RepList label="Assign to" reps={SALESPEOPLE} load={load} on={(r) => r === rep} onPick={pick} unassign />
            {owned.length && rep ? (
              <label className="flex cursor-pointer items-start gap-2.5 rounded-xl bg-[#FEF3C7] p-3 text-xs text-[#7A4A06]">
                <span className="flex-1">
                  <strong>{plural(owned.length)}</strong> already {owned.length === 1 ? 'has' : 'have'} a salesperson. Move {owned.length === 1 ? 'it' : 'them'} anyway?
                </span>
                <input type="checkbox" className="size-4 accent-rail" checked={override} onChange={(e) => setOverride(e.target.checked)} />
              </label>
            ) : null}
          </>
        ) : null}

        {method === 'group' ? (
          <>
            <label className={LABEL}>
              Campaign or collection
              <select className={INPUT} value={group} onChange={(e) => setGroup(e.target.value)}>
                <option value="">Choose one</option>
                {groups.map((g) => (
                  <option key={g}>{g}</option>
                ))}
              </select>
              {group ? <span className="font-normal">{plural(inGroup.length)} in this group</span> : null}
            </label>
            <RepList label="Assign to" reps={SALESPEOPLE} load={load} on={(r) => r === rep} onPick={pick} />
          </>
        ) : null}

        {method === 'filter' ? (
          <>
            <div className="grid gap-3 sm:grid-cols-3">
              {(
                [
                  ['source', 'Source', 'All sources', SOURCES],
                  ['stage', 'Stage', 'All stages', STAGES],
                  ['collection', 'Collection', 'All collections', COLLECTIONS],
                ] as const
              ).map(([k, label, all, opts]) => (
                <label key={k} className={LABEL}>
                  {label}
                  <select className={INPUT} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })}>
                    <option value="">{all}</option>
                    {opts.map((o) => (
                      <option key={o}>{o}</option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
            <label className="flex cursor-pointer items-center gap-2 text-xs text-ink-soft">
              <input type="checkbox" className="size-4 accent-rail" checked={f.unassigned} onChange={(e) => setF({ ...f, unassigned: e.target.checked })} />
              Only unassigned leads
            </label>
            <p className="m-0 rounded-xl bg-chip px-3.5 py-2.5 text-xs">
              <strong className="text-ink">{plural(matched.length)}</strong> match
              {matched.length ? `: ${matched.slice(0, 3).map((l) => l.name).join(', ')}${matched.length > 3 ? ` +${matched.length - 3} more` : ''}` : ''}
            </p>
            <RepList label="Assign to" reps={SALESPEOPLE} load={load} on={(r) => r === rep} onPick={pick} />
          </>
        ) : null}

        {method === 'turns' ? (
          <>
            {poolPicker}
            <RepList
              label="People taking turns"
              aside={turns.length > 1 ? `about ${Math.round(poolLeads.length / turns.length)} each` : 'Pick at least 2'}
              reps={SALESPEOPLE}
              load={load}
              multi
              on={(r) => turns.includes(r)}
              onPick={(r) => setTurns((t) => (t.includes(r) ? t.filter((x) => x !== r) : [...t, r]))}
            />
          </>
        ) : null}

        {method === 'quota' ? (
          <>
            {poolPicker}
            <div className="flex flex-col gap-2">
              <span className="flex justify-between text-xs font-medium text-ink-mute">
                Leads each
                <span className={quotaTotal > poolLeads.length ? 'text-bad' : ''}>
                  {quotaTotal} of {poolLeads.length} given out
                </span>
              </span>
              <div className="max-h-64 divide-y divide-line-soft overflow-y-auto rounded-xl border border-line">
                {SALESPEOPLE.map((r) => (
                  <label key={r} className="flex items-center gap-3 px-3.5 py-2.5">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-semibold text-ink">{r}</span>
                      <span className="text-xs text-ink-mute">{load(r)} leads now</span>
                    </span>
                    <input
                      type="number"
                      min={0}
                      inputMode="numeric"
                      aria-label={`Leads for ${r}`}
                      value={quota[r] || ''}
                      placeholder="0"
                      onChange={(e) => setQuota({ ...quota, [r]: Math.max(0, parseInt(e.target.value, 10) || 0) })}
                      className="min-h-9 w-20 rounded-lg border border-[#DCD5D1] bg-surface px-2.5 text-right text-[13px]"
                    />
                  </label>
                ))}
              </div>
            </div>
          </>
        ) : null}

        {err ? (
          <p role="alert" className="m-0 text-sm text-bad">
            {err}
          </p>
        ) : null}
        <div className="flex justify-end gap-2">
          <button type="button" className={PLAIN} onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className={PRIMARY} disabled={blocked}>
            {method === 'turns' || method === 'quota' ? `Share out ${plural(count)}` : rep === 'Unassigned' ? `Unassign ${plural(count)}` : `Assign ${plural(count)}`}
          </button>
        </div>
      </form>
    </Modal>
  )
}

/** Salesperson picker with each person's current load. Radio by default, checkboxes when `multi`. */
function RepList({ label, aside, reps, load, on, onPick, multi, unassign }: {
  label: string
  aside?: string
  reps: string[]
  load: (r: string) => number
  on: (r: string) => boolean
  onPick: (r: string) => void
  multi?: boolean
  unassign?: boolean
}) {
  const max = Math.max(1, ...reps.map(load))
  const row = (r: string, sub: string, n?: number) => (
    <button
      key={r}
      type="button"
      role={multi ? 'checkbox' : 'radio'}
      aria-checked={on(r)}
      onClick={() => onPick(r)}
      className={`flex w-full cursor-pointer items-center gap-3 border-0 px-3.5 py-2.5 text-left ${on(r) ? 'bg-chip' : 'bg-surface hover:bg-[#FAF8F7]'}`}
    >
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-semibold text-ink">{r}</span>
        <span className="text-xs text-ink-mute">{sub}</span>
      </span>
      {n !== undefined ? (
        <span aria-hidden="true" className="hidden h-1.5 w-24 shrink-0 overflow-hidden rounded-full bg-chip sm:block">
          <span className="block h-full rounded-full bg-ink-mute" style={{ width: `${(n / max) * 100}%` }} />
        </span>
      ) : null}
      <span
        aria-hidden="true"
        className={`flex size-5 shrink-0 items-center justify-center border text-[11px] font-bold ${multi ? 'rounded-md' : 'rounded-full'} ${
          on(r) ? 'border-rail bg-rail text-white' : 'border-[#C9C1BC] bg-surface'
        }`}
      >
        {on(r) ? '✓' : ''}
      </span>
    </button>
  )
  return (
    <div className="flex flex-col gap-2">
      <span className="flex justify-between text-xs font-medium text-ink-mute">
        {label}
        {aside ? <span className="font-normal">{aside}</span> : null}
      </span>
      {reps.length ? (
        <div role={multi ? 'group' : 'radiogroup'} aria-label={label} className="max-h-64 divide-y divide-line-soft overflow-y-auto rounded-xl border border-line">
          {unassign ? row('Unassigned', 'Remove the current salesperson') : null}
          {reps.map((r) => row(r, `${load(r)} leads now`, load(r)))}
        </div>
      ) : (
        <p className="m-0 rounded-xl border border-dashed border-line p-4 text-center text-xs text-ink-mute">No salespeople yet. Add them in Settings → People.</p>
      )}
    </div>
  )
}

type Outcome = (typeof OUTCOMES)[number]

/** Under a visit time: says when the owner or a manager has blocked that time, so the visit can move. */
export function BusyNote({ at }: { at: string }) {
  const b = busyAt(at)
  return b ? (
    <span role="alert" className="font-normal text-[#9A2A1C]">
      {b.by || 'The owner'} is busy {b.from}–{b.to}{b.note ? ` (${b.note})` : ''}. Pick another time if they should meet them.
    </span>
  ) : null
}
/** The four results to pick when a call is over: on the lead's call card, the call log and ticking off a call task. */
export const CALL_RESULTS: Outcome[] = ['Not interested', 'No reply', 'Call later', 'Other']
/** What each outcome is called on screen. */
const OUTCOME_LABEL: Partial<Record<Outcome, string>> = { 'Call later': 'Future contact', Other: 'Others' }
const outcomeName = (o: Outcome) => OUTCOME_LABEL[o] ?? o
const OUTCOME_NOTE: Record<Outcome, string> = {
  'No answer': 'Moves to the next call stage and adds a call for tomorrow. After the fourth miss the lead stays on Call 4.',
  Talked: 'Moves to the next call stage.',
  Messaged: 'A new lead moves to Messaged, with a call task for tomorrow.',
  'Visit booked': 'Adds the visit, and a call to confirm 2 hours before.',
  'Call later': 'Marks Future contact, with a task on the day you pick. The stage stays.',
  'Not interested': 'Marks Not interested and closes the open tasks. The stage stays.',
  'No reply': 'Saved as the call result: they did not pick up or answer. The stage stays as it is.',
  Other: 'Keeps the stage. Write what happened; it goes in the lead history.',
}

/**
 * What came of a call: pick an outcome, with the date for Future contact and the note for Others.
 * Saving logs the call, moves the stage and ticks off the lead's open call tasks (server/crm.ts 'call').
 */
export function CallOutcomeForm({
  lead,
  outcomes = OUTCOMES,
  onDone,
  onCancel,
  extra,
  call,
}: {
  lead: Lead
  outcomes?: readonly Outcome[]
  onDone: (msg: string) => void
  onCancel?: () => void
  /** Call 1-4 picked on the stage bar: the result is for that call. */
  call?: number
  /** More buttons beside Save, such as "Tick off without logging". */
  extra?: ReactNode
}) {
  const [outcome, setOutcome] = useState<Outcome>(outcomes[0])
  const [note, setNote] = useState('')
  const [visitAt, setVisitAt] = useState(`${dayIso(1)}T11:00`)
  const [followDate, setFollowDate] = useState(dayIso(7))
  const [err, setErr] = useState('')
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const error = save([{ t: 'call', id: lead.id, name: lead.name, outcome, note: note.trim(), visitAt, followDate, call }])
    if (error) return setErr(error)
    setNote('')
    setErr('')
    onDone(`Logged: ${outcomeName(outcome)}${outcome === 'Call later' ? ` on ${followDate}` : ''}.`)
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <fieldset className="m-0 grid grid-cols-2 gap-2 border-0 p-0 sm:grid-cols-4">
        <legend className="mb-1 text-xs font-medium text-ink-mute">What happened</legend>
        {outcomes.map((o) => (
          <label
            key={o}
            className={`flex min-h-10 cursor-pointer items-center gap-2 rounded-[10px] border px-3 text-[13px] font-semibold ${
              outcome === o ? 'border-ink bg-chip text-ink' : 'border-[#DCD5D1] bg-surface text-ink-soft'
            }`}
          >
            <input type="radio" name={`outcome-${lead.id}`} className="accent-rail" checked={outcome === o} onChange={() => setOutcome(o)} />
            {outcomeName(o)}
          </label>
        ))}
      </fieldset>
      <p className="m-0 text-xs text-ink-mute">{OUTCOME_NOTE[outcome]}</p>
      {outcome === 'Visit booked' ? (
        <label className={LABEL}>
          Visit date and time
          <input type="datetime-local" className={INPUT} required value={visitAt} onChange={(e) => setVisitAt(e.target.value)} />
          <BusyNote at={visitAt} />
        </label>
      ) : null}
      {outcome === 'Call later' ? (
        <label className={LABEL}>
          Contact them again on
          <input type="date" className={INPUT} required min={dayIso()} value={followDate} onChange={(e) => setFollowDate(e.target.value)} />
        </label>
      ) : null}
      <label className={LABEL}>
        {outcome === 'Other' ? 'What happened' : 'Note (optional)'}
        <input
          className={INPUT}
          required={outcome === 'Other'}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={outcome === 'Other' ? 'Wrong number, call back after Diwali, asked for catalogue…' : 'Wants rose gold, budget around ₹2 lakh'}
        />
      </label>
      {err ? (
        <p role="alert" className="m-0 text-sm text-bad">
          {err}
        </p>
      ) : null}
      <div className="flex flex-wrap justify-end gap-2">
        {extra}
        {onCancel ? (
          <button type="button" className={PLAIN} onClick={onCancel}>
            Cancel
          </button>
        ) : null}
        <button type="submit" className={PRIMARY}>
          Save
        </button>
      </div>
    </form>
  )
}

/** Log what happened on a call or message. The follow-up tasks are made by the CRM. */
export function CallDialog({
  lead,
  onClose,
  onDone,
  outcomes = OUTCOMES,
  extra,
  call,
}: {
  lead: Lead
  onClose: () => void
  onDone: (msg: string) => void
  outcomes?: readonly Outcome[]
  extra?: ReactNode
  call?: number
}) {
  return (
    <Modal title={call ? `How did call ${call} with ${lead.name} go?` : `Log a call with ${lead.name}`} onClose={onClose}>
      <div className="flex flex-col gap-4">
        {lead.phone !== 'No phone' && !lead.phone.includes('•') ? (
          <span className="flex gap-4">
            <a href={`tel:${lead.phone.replace(/[^\d+]/g, '')}`} className="w-fit text-sm font-semibold text-plum">
              Call {lead.phone}
            </a>
            <a href={waLink(lead.phone)} target="_blank" rel="noreferrer" className="w-fit text-sm font-semibold text-plum">
              WhatsApp
            </a>
          </span>
        ) : null}
        <CallOutcomeForm lead={lead} outcomes={outcomes} onDone={onDone} onCancel={onClose} extra={extra} call={call} />
      </div>
    </Modal>
  )
}

/** What a hand-made task can be. Visits and future contacts come from the lead's stage, not from here. */
/** 'Other' is any task the creator describes in their own words. */
export const TASK_TYPES: TaskType[] = ['Call', 'Message', 'Follow-up', 'Other']

/** The next round hour from now, as HH:MM: a sensible default due time. */
const nextHour = () => `${String(Math.min(new Date().getHours() + 1, 23)).padStart(2, '0')}:00`

/**
 * Add a task, or edit one (`task`). A lead is optional: a task can be any call, message or follow-up.
 * `lead` fixes the lead (opened from a lead's page); `rep` picks who it is for (the team dashboard's "+ Task").
 */
export function TaskDialog({
  lead,
  task,
  rep,
  onClose,
  onDone,
  assign,
}: {
  lead?: Lead
  task?: Task
  rep?: string
  onClose: () => void
  onDone: (msg: string) => void
  assign: boolean
}) {
  const me = SESSION.user!.name
  const [f, setF] = useState(() =>
    task
      ? { type: task.type, title: task.title, lead: task.lead, context: task.context, date: task.date ?? dayIso(), at: task.at ?? '11:00', rep: task.rep, urgent: !!task.urgent }
      : {
          type: 'Call' as TaskType,
          title: '',
          lead: lead?.name ?? '',
          context: '',
          date: dayIso(),
          at: nextHour(),
          rep: rep || (lead && lead.rep !== 'Unassigned' ? lead.rep : me),
          urgent: false,
        },
  )
  const [err, setErr] = useState('')
  const types = task && !TASK_TYPES.includes(task.type) ? [...TASK_TYPES, task.type] : TASK_TYPES
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const l = lead ?? LEADS.find((x) => x.name === f.lead.trim())
    const title = f.title.trim() || (l && f.type !== 'Other' ? `${f.type}: ${l.name}` : '')
    if (!title) return setErr(f.type === 'Other' ? 'Write what the task is.' : 'Say what needs doing.')
    const next: Task = {
      ...(task ?? { id: `t${Date.now().toString(36)}`, done: false, due: 'today', time: '' }),
      type: f.type,
      title,
      lead: l?.name ?? f.lead.trim(),
      leadId: l?.id,
      context: f.context.trim(),
      rep: assign ? f.rep : (task?.rep ?? me),
      date: f.date,
      at: f.at,
      urgent: f.urgent,
      ...taskWhen(f.date, f.at),
    }
    const error = save([{ t: 'task', task: next }])
    if (error) return setErr(error)
    onDone(task ? 'Task updated.' : `Task added${next.rep === me ? '' : ` for ${next.rep}`}, ${f.date === dayIso() ? 'today' : f.date} at ${f.at}.`)
  }
  return (
    <Modal title={task ? 'Edit task' : lead ? `Task for ${lead.name}` : 'New task'} onClose={onClose}>
      <form onSubmit={submit} className="grid grid-cols-2 gap-3">
        <fieldset className="col-span-2 m-0 flex flex-col gap-1 border-0 p-0">
          <legend className="mb-1 p-0 text-xs font-medium text-ink-mute">Type</legend>
          <Segmented label="Task type" value={f.type} onChange={(type) => setF({ ...f, type })} options={types.map((t) => ({ id: t, label: t }))} />
        </fieldset>
        <label className={`${LABEL} col-span-2`}>
          What to do
          <input
            className={INPUT}
            autoFocus
            value={f.title}
            onChange={(e) => setF({ ...f, title: e.target.value })}
            required={f.type === 'Other'}
            placeholder={f.type === 'Other' ? 'e.g. Collect the ring for resizing, send the invoice' : f.lead ? `${f.type}: ${f.lead}` : 'e.g. Call back about the bridal set price'}
          />
        </label>
        <label className={`${LABEL} col-span-2`}>
          Lead (optional)
          <input
            className={INPUT}
            list="task-leads"
            disabled={!!lead}
            value={f.lead}
            onChange={(e) => setF({ ...f, lead: e.target.value })}
            placeholder="Type a name, or leave empty"
          />
          <datalist id="task-leads">
            {LEADS.map((l) => (
              <option key={l.id} value={l.name} />
            ))}
          </datalist>
        </label>
        <label className={LABEL}>
          Date
          <input type="date" className={INPUT} required value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
        </label>
        <label className={LABEL}>
          Time
          <input type="time" className={INPUT} required value={f.at} onChange={(e) => setF({ ...f, at: e.target.value })} />
        </label>
        <label className={LABEL}>
          For
          <select className={INPUT} value={f.rep} disabled={!assign} onChange={(e) => setF({ ...f, rep: e.target.value })}>
            {/* The owner can also give a task to a manager. */}
            {[...new Set([me, f.rep, ...(SESSION.user!.role === 'owner' ? managers() : []), ...SALESPEOPLE])].map((s) => (
              <option key={s} value={s}>
                {s === me ? `${s} (me)` : s}
              </option>
            ))}
          </select>
        </label>
        <label className="flex min-h-10 cursor-pointer items-center gap-2 self-end text-[13px] text-ink-soft">
          <input type="checkbox" checked={f.urgent} onChange={(e) => setF({ ...f, urgent: e.target.checked })} className="h-4 w-4 accent-bad" />
          High priority
        </label>
        <label className={`${LABEL} col-span-2`}>
          Notes
          <textarea
            rows={2}
            className={`${INPUT} py-2`}
            value={f.context}
            onChange={(e) => setF({ ...f, context: e.target.value })}
            placeholder="Anything they should know before doing it"
          />
        </label>
        {err ? (
          <p role="alert" className="col-span-2 m-0 text-sm text-bad">
            {err}
          </p>
        ) : null}
        <div className="col-span-2">
          <Buttons label={task ? 'Save task' : 'Add task'} onClose={onClose} />
        </div>
      </form>
    </Modal>
  )
}

/** Owner and manager alert: leads nobody has picked up within the alert time. */
export function SlaBanner({ onOpen, label = 'Assign now' }: { onOpen: () => void; label?: string }) {
  const a = DOC.settings.assign
  const late = LEADS.filter(
    (l) => l.rep === 'Unassigned' && l.created >= a.since && Date.now() - new Date(l.created).getTime() > a.slaMins * 60e3,
  ).length
  if (!late) return null
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-[#F3D3CD] bg-[#FDE8E6] px-[18px] py-3 text-sm text-[#9A2A1C]">
      <span>
        <strong>{late} {late === 1 ? 'lead has' : 'leads have'}</strong> waited over {a.slaMins} minutes with nobody assigned.
      </span>
      <button type="button" onClick={onOpen} className="min-h-9 cursor-pointer rounded-lg border-0 bg-[#9A2A1C] px-3 text-[13px] font-semibold text-white">
        {label}
      </button>
    </div>
  )
}
