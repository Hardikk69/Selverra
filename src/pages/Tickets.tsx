// Tickets: the owner and managers raise issues and track them to resolved. Kept in the CRM doc
// (data/crm.ts); each new or edited ticket is also filed on the Google Form, as a normal response.
import { useState, type FormEvent } from 'react'
import { CheckCircle2, Headphones, Pencil, Plus } from 'lucide-react'
import { Modal } from '../components/LeadIO'
import { Card, PageHead, Pill, Segmented, Toast } from '../components/ui'
import type { Route } from '../components/Shell'
import { SESSION } from '../data/auth'
import { getTickets, saveTickets, useCrmStore, type Ticket, type TicketStatus } from '../data/crm'

const FORM = 'https://docs.google.com/forms/d/e/1FAIpQLSe0BWmVMnIZ4UXehYWZeWgcEMvG7airfUSSz-W7xOkfrtQx3Q/formResponse'

/** File the ticket on the Google Form. no-cors: Google sends no CORS headers, so the answer is unreadable; fire-and-forget. */
const fileOnForm = (t: Ticket, updated: boolean) =>
  void fetch(FORM, {
    method: 'POST',
    mode: 'no-cors',
    body: new URLSearchParams({
      'entry.2019959835': `${ticketNo(t.number)} ${t.title}${updated ? ' (updated)' : ''}`, // Subject
      'entry.1647905827': `${t.body}\n\nRaised by ${t.by}`, // Body
    }),
  }).catch(() => {})

export const ticketNo = (n: number) => `#TK-${String(n).padStart(3, '0')}`
const LABEL: Record<TicketStatus, string> = { pending: 'Pending', in_progress: 'In progress', resolved: 'Resolved' }
const TONE: Record<TicketStatus, string> = {
  pending: 'bg-[#FEF3C7] text-[#7A4A06]',
  in_progress: 'bg-[#E0ECFF] text-[#1D4ED8]',
  resolved: 'bg-[#DCF5E3] text-good',
}
const when = (iso?: string) =>
  iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : ''
const BTN = 'min-h-10 cursor-pointer rounded-[10px] border border-line bg-surface px-4 text-[13px] font-semibold text-ink disabled:opacity-60'
const PRIMARY = 'min-h-10 cursor-pointer rounded-[10px] border-0 bg-ink px-4 text-[13px] font-semibold text-white disabled:opacity-60'
const INPUT = 'min-h-10 w-full rounded-[10px] border border-[#DCD5D1] bg-surface px-2.5 text-[13px] text-ink'

export default function Tickets(_: { go: (r: Route) => void }) {
  useCrmStore()
  const all = [...getTickets()].sort((a, b) => b.number - a.number)
  const [tab, setTab] = useState<TicketStatus | 'all'>('all')
  const [raising, setRaising] = useState(false)
  const [openId, setOpenId] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const rows = tab === 'all' ? all : all.filter((t) => t.status === tab)
  const open = all.find((t) => t.id === openId)
  const count = (s: TicketStatus) => all.filter((t) => t.status === s).length

  return (
    <>
      <PageHead title="Tickets" sub="Raise issues or support requests and track them through to resolved">
        <button type="button" onClick={() => setRaising(true)} className={`${PRIMARY} flex items-center gap-2`}>
          <Plus size={15} /> Raise ticket
        </button>
      </PageHead>

      <Segmented
        label="Status"
        value={tab}
        onChange={setTab}
        options={[
          { id: 'all', label: `All (${all.length})` },
          ...(['pending', 'in_progress', 'resolved'] as const).map((s) => ({ id: s, label: `${LABEL[s]} (${count(s)})` })),
        ]}
      />

      <Card className="p-0">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-[13px]">
            <thead className="text-xs text-ink-mute">
              <tr>
                <th scope="col" className="px-5 py-3 font-medium">Number</th>
                <th scope="col" className="px-3 py-3 font-medium">Subject</th>
                <th scope="col" className="px-3 py-3 font-medium">Status</th>
                <th scope="col" className="px-5 py-3 font-medium">Raised</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((t) => (
                <tr key={t.id} onClick={() => setOpenId(t.id)} className="cursor-pointer border-t border-line-soft align-top hover:bg-well">
                  <td className="px-5 py-3 font-mono whitespace-nowrap text-ink-soft">{ticketNo(t.number)}</td>
                  <td className="px-3 py-3">
                    <button type="button" onClick={() => setOpenId(t.id)} className="block max-w-[32rem] cursor-pointer truncate border-0 bg-transparent p-0 text-left font-semibold text-ink">
                      {t.title}
                    </button>
                    <span className="block max-w-[32rem] truncate text-xs text-ink-mute">{t.body}</span>
                  </td>
                  <td className="px-3 py-3">
                    <Pill tone={TONE[t.status]}>{LABEL[t.status]}</Pill>
                  </td>
                  <td className="px-5 py-3 whitespace-nowrap text-xs text-ink-mute">
                    {when(t.at)} · {t.by}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {rows.length ? null : <p className="m-0 px-5 py-8 text-center text-sm text-ink-mute">No tickets here.</p>}
      </Card>

      {raising ? (
        <Modal title="Raise a ticket" onClose={() => setRaising(false)}>
          <TicketForm onDone={(msg) => (setRaising(false), msg && setToast(msg))} />
        </Modal>
      ) : null}
      {open ? (
        <Modal title={`${ticketNo(open.number)}: ${open.title}`} onClose={() => setOpenId(null)}>
          <TicketDetail t={open} onClose={() => setOpenId(null)} onToast={setToast} />
        </Modal>
      ) : null}
      {toast ? <Toast text={toast} onDismiss={() => setToast(null)} /> : null}
    </>
  )
}

function TicketDetail({ t, onClose, onToast }: { t: Ticket; onClose: () => void; onToast: (m: string) => void }) {
  const [editing, setEditing] = useState(false)
  if (editing) return <TicketForm t={t} onDone={(msg) => (setEditing(false), msg && onToast(msg))} />
  const set = (patch: Partial<Ticket>) => {
    const err = saveTickets(getTickets().map((x) => (x.id === t.id ? { ...x, ...patch } : x)))
    if (err) onToast(err)
  }
  const now = () => new Date().toISOString()
  const steps = [
    { at: t.at, label: `Raised by ${t.by}`, icon: Plus },
    { at: t.startedAt, label: 'Work started', icon: Headphones },
    { at: t.resolvedAt, label: 'Resolved', icon: CheckCircle2 },
  ]

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-2 border-b border-line-soft pb-3">
        <Pill tone={TONE[t.status]}>{LABEL[t.status]}</Pill>
        <span className="text-xs text-ink-mute">Created {when(t.at)}</span>
      </div>
      <div>
        <h4 className="m-0 mb-1 text-xs font-semibold tracking-wider text-ink-mute uppercase">What happened</h4>
        <p className="m-0 rounded-[10px] bg-well p-3 text-sm whitespace-pre-line text-ink">{t.body}</p>
      </div>
      <div>
        <h4 className="m-0 mb-2 text-xs font-semibold tracking-wider text-ink-mute uppercase">Activity</h4>
        <ol className="m-0 flex list-none flex-col gap-3 rounded-[10px] bg-well p-3">
          {steps.map((s) => (
            <li key={s.label} className="flex items-center gap-3">
              <span className={`flex size-6 shrink-0 items-center justify-center rounded-full ${s.at ? 'bg-ink text-white' : 'bg-chip text-ink-mute'}`}>
                <s.icon size={13} />
              </span>
              <span className={`text-sm font-semibold ${s.at ? 'text-ink' : 'text-ink-mute'}`}>{s.label}</span>
              {s.at ? <span className="text-xs text-ink-mute">{when(s.at)}</span> : null}
            </li>
          ))}
        </ol>
      </div>
      <div className="flex flex-wrap justify-end gap-2 border-t border-line-soft pt-3">
        <button
          type="button"
          className={`${BTN} text-bad`}
          onClick={() => {
            if (!confirm(`Delete ${ticketNo(t.number)}?`)) return
            const err = saveTickets(getTickets().filter((x) => x.id !== t.id))
            onToast(err ?? 'Ticket deleted.')
            if (!err) onClose()
          }}
        >
          Delete
        </button>
        {t.by === SESSION.user!.name ? (
          <button type="button" className={`${BTN} flex items-center gap-1.5`} onClick={() => setEditing(true)}>
            <Pencil size={14} /> Edit
          </button>
        ) : null}
        {t.status === 'pending' ? (
          <button type="button" className={BTN} onClick={() => set({ status: 'in_progress', startedAt: t.startedAt ?? now() })}>
            Start work
          </button>
        ) : null}
        {t.status !== 'resolved' ? (
          <button type="button" className={PRIMARY} onClick={() => set({ status: 'resolved', resolvedAt: now() })}>
            Mark resolved
          </button>
        ) : (
          <button type="button" className={BTN} onClick={() => set({ status: 'pending', resolvedAt: undefined })}>
            Reopen
          </button>
        )}
      </div>
    </div>
  )
}

/** Raise a ticket, or edit one already raised (`t`). Calls onDone with a message, or '' on cancel. */
function TicketForm({ t, onDone }: { t?: Ticket; onDone: (msg: string) => void }) {
  const [title, setTitle] = useState(t?.title ?? '')
  const [body, setBody] = useState(t?.body ?? '')
  const [err, setErr] = useState('')
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!title.trim() || !body.trim()) return setErr('Fill in the subject and what happened.')
    const list = getTickets()
    const next: Ticket = t
      ? { ...t, title: title.trim(), body: body.trim() }
      : {
          id: `tk-${Date.now().toString(36)}`,
          // ponytail: two tickets raised in the same instant can share a number; fine for a handful of managers.
          number: Math.max(0, ...list.map((x) => x.number)) + 1,
          title: title.trim(),
          body: body.trim(),
          status: 'pending',
          by: SESSION.user!.name,
          at: new Date().toISOString(),
        }
    const error = saveTickets(t ? list.map((x) => (x.id === t.id ? next : x)) : [...list, next])
    if (error) return setErr(error)
    fileOnForm(next, !!t)
    onDone(t ? 'Ticket updated.' : `Ticket ${ticketNo(next.number)} raised.`)
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <label className="flex flex-col gap-1 text-xs font-medium text-ink-mute">
        Subject
        <input className={INPUT} required maxLength={120} autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Leads page does not load" />
      </label>
      <label className="flex flex-col gap-1 text-xs font-medium text-ink-mute">
        What happened
        <textarea
          className={`${INPUT} py-2`}
          required
          rows={5}
          maxLength={4000}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="What you did, what you expected, and what you saw instead."
        />
      </label>
      {err ? (
        <p role="alert" className="m-0 text-[13px] text-bad">
          {err}
        </p>
      ) : null}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={() => onDone('')} className={BTN}>
          Cancel
        </button>
        <button type="submit" className={PRIMARY}>
          {t ? 'Save changes' : 'Raise ticket'}
        </button>
      </div>
    </form>
  )
}
