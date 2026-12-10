// Events: date, host, guest list (Excel upload), who came, what was spent and what business it brought.
// Guests become leads tagged with the event (Edit.event), so their purchases count here on their own;
// a lead someone else sent is tagged too, with "Referred by" filled in. Stored in Doc.events (server/crm.ts).
import { useState, type FormEvent, type ReactNode } from 'react'
import type { Route } from '../components/Shell'
import { IconBack, IconPlus } from '../components/icons'
import { guess, Modal } from '../components/LeadIO'
import { Avatar, Card, CardHead, PageHead, Pill, Stat, Toast } from '../components/ui'
import { can, DOC, previewSeesEvent, save, useCrm, type Op, fieldError } from '../data/db'
import { SESSION } from '../data/auth'
import { LEADS, MEMBERS, OPEN_EVENT, OPEN_LEAD, SALESPEOPLE, dayIso, leadBase, phoneKey } from '../data/store'
import { STAGE_COLOR, avatar, type Lead } from '../data/types'
import { boughtForEvent, eventTotals, isRef, type Ev, type Expense } from '../data/events'

export { eventTotals, type Ev } from '../data/events'
import { inr } from '../lib/format'
import { readSheet } from '../lib/sheet'


/** What most events spend on; each is switched on per event, since some have no hampers or a digital invite only. */
const EXPENSES = ['Venue', 'Food', 'Hampers', 'Invitations', 'Reel', 'Photoshoot', 'Decor', 'Other']
const blank = (): Ev => ({
  id: `ev-${Date.now().toString(36)}`,
  name: '',
  date: new Date().toLocaleDateString('en-CA'),
  host: '',
  venue: '',
  notes: '',
  sharedWith: [],
  came: [],
  walkIns: 0,
  expenses: EXPENSES.map((label) => ({ label, on: false, amount: 0, note: '' })),
})


const times = (r: number) => (r ? `${r.toFixed(1)}×` : '—')
const btn = 'inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-[10px] border-0 bg-rail px-4 text-[13px] font-semibold text-white'
const ghost = 'inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-[10px] border border-[#DCD5D1] bg-surface px-3.5 text-[13px] font-semibold text-ink-soft'
const input = 'min-h-10 w-full rounded-[10px] border border-[#DCD5D1] bg-surface px-3 text-[13px] text-ink placeholder:text-ink-mute'

const saveEvent = (ev: Ev) => save([{ t: 'event', event: ev }])

// ---- List ----

export function EventsList({ go }: { go: (r: Route) => void }) {
  useCrm()
  const [adding, setAdding] = useState(false)
  const events = (DOC.events as Ev[]).filter(previewSeesEvent)
  const open = (id: string) => {
    OPEN_EVENT.id = id
    go('event')
  }
  const all = events.map((ev) => ({ ev, t: eventTotals(ev) }))
  const spent = all.reduce((n, x) => n + x.t.spent, 0)
  const business = all.reduce((n, x) => n + x.t.business, 0)
  // Costs and business are for those who run events; managers see guests and staff only.
  const money = can('events.edit') === true
  const cols = money ? ['Event', 'Date', 'Host', 'Created by', 'Guests', 'Came', 'Spent', 'Business', 'Return'] : ['Event', 'Date', 'Venue', 'Staff on duty', 'Guests', 'Came']

  return (
    <>
      <PageHead title="Events" sub={money ? 'What each event cost and what business it brought, guests and references together' : 'Events shared with you: guests, who came and who is on duty'}>
        {can('events.edit') ? (
          <button type="button" className={btn} onClick={() => setAdding(true)}>
            <IconPlus />
            New event
          </button>
        ) : null}
      </PageHead>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Events" value={events.length} />
        {money ? (
          <>
            <Stat label="Spent on events" value={inr(spent)} />
            <Stat label="Business from events" value={inr(business)} noteTone="good" />
            <Stat label="Return" value={times(spent ? business / spent : 0)} note="Business ÷ spent" />
          </>
        ) : (
          <>
            <Stat label="Upcoming" value={events.filter((ev) => ev.date >= dayIso()).length} />
            <Stat label="Guests" value={all.reduce((n, x) => n + x.t.guests.length, 0)} />
            <Stat label="Came on the day" value={all.reduce((n, x) => n + x.t.came, 0)} />
          </>
        )}
      </div>

      <Card className="overflow-x-auto p-0">
        {events.length ? (
          <table className={`w-full border-collapse text-[13px] ${money ? 'min-w-[820px]' : 'min-w-[640px]'}`}>
            <thead>
              <tr className="bg-[#FAF8F7] text-left text-ink-mute">
                {cols.map((h, i) => (
                  <th key={h} scope="col" className={`py-2.5 font-medium ${i > 3 ? 'px-3 text-right' : i ? 'px-3' : 'px-5'}`}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {all.map(({ ev, t }) => (
                <tr key={ev.id} className="border-t border-line-soft">
                  <td className="px-5 py-3">
                    <a
                      href="#/event"
                      onClick={(e) => (e.preventDefault(), open(ev.id))}
                      className="font-semibold text-ink no-underline hover:underline"
                    >
                      {ev.name}
                    </a>
                  </td>
                  <td className="px-3 py-3">{new Date(ev.date + 'T00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</td>
                  <td className="px-3 py-3">{(money ? ev.host : ev.venue) || '—'}</td>
                  <td className="px-3 py-3">{(money ? ev.by : ev.staff?.join(', ')) || '—'}</td>
                  <td className="px-3 py-3 text-right">{t.guests.length}</td>
                  <td className="px-3 py-3 text-right">{t.came}</td>
                  {money ? (
                    <>
                      <td className="px-3 py-3 text-right">{inr(t.spent)}</td>
                      <td className="px-3 py-3 text-right font-semibold text-good">{inr(t.business)}</td>
                      <td className="px-3 py-3 text-right font-semibold">{times(t.ret)}</td>
                    </>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="m-0 p-5 text-[13px] text-ink-mute">
            {can('events.edit') ? 'No events yet. Add one, then upload its guest list.' : 'No events have been shared with you yet.'}
          </p>
        )}
      </Card>

      {adding ? (
        <EventForm
          ev={blank()}
          onClose={() => setAdding(false)}
          onSaved={(id) => {
            setAdding(false)
            open(id)
          }}
        />
      ) : null}
    </>
  )
}

/** New event, or edit name, date, host, venue and notes. */
function EventForm({ ev, onClose, onSaved }: { ev: Ev; onClose: () => void; onSaved: (id: string) => void }) {
  const [v, setV] = useState(ev)
  const [error, setError] = useState('')
  const set = (k: 'name' | 'date' | 'host' | 'venue' | 'notes') => (e: { target: { value: string } }) => setV((p) => ({ ...p, [k]: e.target.value }))
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const err = saveEvent(v)
    if (err) return setError(err)
    onSaved(v.id)
  }
  return (
    <Modal title={ev.name ? `Edit ${ev.name}` : 'New event'} onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <label className="flex flex-col gap-1 text-xs font-medium text-ink-mute">
          Event name
          <input required value={v.name} onChange={set('name')} placeholder="Diwali preview at the store" className={input} />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1 text-xs font-medium text-ink-mute">
            Date
            <input required type="date" value={v.date} onChange={set('date')} className={input} />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-ink-mute">
            Host
            <input value={v.host} onChange={set('host')} placeholder="Who is hosting" className={input} />
          </label>
        </div>
        <label className="flex flex-col gap-1 text-xs font-medium text-ink-mute">
          Venue
          <input value={v.venue} onChange={set('venue')} className={input} />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-ink-mute">
          Notes
          <textarea value={v.notes} onChange={set('notes')} rows={3} className={`${input} py-2`} />
        </label>
        {error ? (
          <p role="alert" className="m-0 text-[13px] text-[#9A2A1C]">
            {error}
          </p>
        ) : null}
        <div className="flex justify-end gap-2">
          <button type="button" className={ghost} onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className={btn}>
            {ev.name ? 'Save' : 'Create event'}
          </button>
        </div>
      </form>
    </Modal>
  )
}

// ---- Detail ----

export function EventDetail({ go }: { go: (r: Route) => void }) {
  useCrm()
  const ev = (DOC.events as Ev[]).find((x) => x.id === OPEN_EVENT.id)
  const [editing, setEditing] = useState(false)
  const [saleFor, setSaleFor] = useState<Lead | 'new' | null>(null)
  const [addingGuest, setAddingGuest] = useState(false)
  const [toast, setToast] = useState<string | null>(null)
  const back = (
    <a
      href="#/events"
      onClick={(e) => (e.preventDefault(), go('events'))}
      className="inline-flex min-h-8 items-center gap-1.5 text-[13px] font-semibold no-underline"
    >
      <IconBack />
      All events
    </a>
  )
  if (!ev) return <>{back}<Card className="text-[13px] text-ink-mute">This event is not open to you, or was deleted.</Card></>

  const edit = can('events.edit') === true
  const t = eventTotals(ev)
  const update = (patch: Partial<Ev>, ok?: string) => {
    const err = saveEvent({ ...ev, ...patch })
    if (err || ok) setToast(err ?? ok!)
  }
  const openLead = (id: string) => {
    OPEN_LEAD.id = id
    go('lead')
  }
  const managers = MEMBERS.filter((m) => m.role === 'Manager' && m.active).map((m) => m.name)
  const staffPool = [...new Set([...MEMBERS.filter((m) => m.active).map((m) => m.name), ...SALESPEOPLE, ...(ev.staff ?? [])])]

  return (
    <>
      {back}
      <PageHead
        title={ev.name}
        sub={[
          new Date(ev.date + 'T00:00').toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
          ev.host && `Hosted by ${ev.host}`,
          ev.venue,
          ev.by && `Created by ${ev.by}`,
        ]
          .filter(Boolean)
          .join(' · ')}
      >
        {edit ? (
          <>
            <button type="button" className={btn} onClick={() => setSaleFor('new')}>
              <IconPlus />
              Record sale
            </button>
            <button type="button" className={ghost} onClick={() => setEditing(true)}>
              Edit details
            </button>
            <button
              type="button"
              className={ghost}
              onClick={() => {
                if (!confirm(`Delete ${ev.name}? Its guests stay in Leads, no longer linked to the event.`)) return
                const err = save([{ t: 'unevent', id: ev.id }])
                if (err) setToast(err)
                else go('events')
              }}
            >
              Delete
            </button>
          </>
        ) : null}
      </PageHead>

      {/* The one number the owner asked for: what the event cost against what it brought. */}
      {edit ? (
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Spent" value={inr(t.spent)} note={`${ev.expenses.filter((x) => x.on).length} items provided`} />
        <Stat label="Business" value={inr(t.business)} note={`${t.sales} bought · ${inr(t.refBusiness)} from references`} noteTone="good" />
        <Stat
          label="Return"
          value={times(t.ret)}
          note={t.spent ? (t.business >= t.spent ? `${inr(t.business - t.spent)} more than spent` : `${inr(t.spent - t.business)} short of spend`) : 'Add expenses'}
          noteTone={t.business >= t.spent ? 'good' : 'bad'}
        />
        <Stat label="Came on the day" value={t.came} note={`${ev.came.length} of ${t.guests.length} guests · ${ev.walkIns} walk-ins`} />
      </div>
      ) : (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <Stat label="Guests" value={t.guests.length} />
          <Stat label="Came on the day" value={t.came} note={`${ev.came.length} of ${t.guests.length} guests · ${ev.walkIns} walk-ins`} />
          <Stat label="References" value={t.refs.length} />
          <Stat label="Staff on duty" value={(ev.staff ?? []).length} />
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[1fr_380px]">
        <div className="flex min-w-0 flex-col gap-4">
          <Guests
            ev={ev}
            guests={t.guests}
            edit={edit}
            update={update}
            openLead={openLead}
            onAddGuest={() => setAddingGuest(true)}
            onRecordSale={(l) => setSaleFor(l)}
            onToast={setToast}
          />
          <Card className="flex flex-col gap-2">
            <CardHead title="References" aside={edit ? `${t.refs.length} leads · ${t.refSales} bought · ${inr(t.refBusiness)}` : `${t.refs.length} leads`} />
            {t.refs.length ? (
              t.refs.map((l) => (
                <LeadRow
                  key={l.id}
                  ev={ev}
                  l={l}
                  sub={l.refBy ? `Referred by ${l.refBy}` : 'Reference'}
                  openLead={openLead}
                  onRecordSale={edit ? () => setSaleFor(l) : undefined}
                />
              ))
            ) : (
              <p className="m-0 text-[13px] text-ink-mute">
                When a guest sends someone, click &ldquo;Record sale&rdquo; or &ldquo;+ Add guest&rdquo; and mark them as a reference. Their purchase counts here.
              </p>
            )}
          </Card>
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          {edit ? <Expenses ev={ev} edit={edit} update={update} /> : null}
          <Card className="flex flex-col gap-2">
            <CardHead title="Staff on duty" aside={`${(ev.staff ?? []).length} people`} />
            {edit ? (
              staffPool.map((m) => (
                <label key={m} className="flex min-h-9 cursor-pointer items-center gap-2 text-[13px]">
                  <input
                    type="checkbox"
                    checked={(ev.staff ?? []).includes(m)}
                    onChange={(e) => {
                      const staff = ev.staff ?? []
                      update({ staff: e.target.checked ? [...staff, m] : staff.filter((x) => x !== m) }, e.target.checked ? `${m} is on duty.` : `${m} is off duty.`)
                    }}
                    className="h-[18px] w-[18px] accent-[var(--color-plum,#7A1F3D)]"
                  />
                  {m}
                </label>
              ))
            ) : (ev.staff ?? []).length ? (
              <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                {ev.staff!.map((m) => {
                  const [ini, bg] = avatar(m)
                  return (
                    <li key={m} className="flex items-center gap-2 text-[13px] text-ink">
                      <Avatar initials={ini} bg={bg} />
                      {m}
                    </li>
                  )
                })}
              </ul>
            ) : (
              <p className="m-0 text-[13px] text-ink-mute">No one is on duty yet.</p>
            )}
          </Card>
          {edit && managers.length ? (
            <Card className="flex flex-col gap-2">
              <CardHead title="Shared with managers" />
              <p className="m-0 text-xs text-ink-mute">Managers see only the events shared with them, read-only.</p>
              {managers.map((m) => (
                <label key={m} className="flex min-h-9 cursor-pointer items-center gap-2 text-[13px]">
                  <input
                    type="checkbox"
                    checked={ev.sharedWith.includes(m)}
                    onChange={(e) =>
                      update(
                        { sharedWith: e.target.checked ? [...ev.sharedWith, m] : ev.sharedWith.filter((x) => x !== m) },
                        e.target.checked ? `Shared with ${m}.` : `No longer shared with ${m}.`,
                      )
                    }
                    className="h-[18px] w-[18px] accent-[var(--color-plum,#7A1F3D)]"
                  />
                  {m}
                </label>
              ))}
            </Card>
          ) : null}
          {ev.notes ? (
            <Card className="flex flex-col gap-1">
              <CardHead title="Notes" />
              <p className="m-0 whitespace-pre-wrap text-[13px] text-ink-soft">{ev.notes}</p>
            </Card>
          ) : null}
        </div>
      </div>

      {editing ? <EventForm ev={ev} onClose={() => setEditing(false)} onSaved={() => setEditing(false)} /> : null}
      {addingGuest ? (
        <AddGuestDialog
          ev={ev}
          onClose={() => setAddingGuest(false)}
          onDone={(msg) => {
            setAddingGuest(false)
            setToast(msg)
          }}
        />
      ) : null}
      {saleFor ? (
        <EventSaleDialog
          ev={ev}
          lead={saleFor === 'new' ? undefined : saleFor}
          onClose={() => setSaleFor(null)}
          onDone={(msg) => {
            setSaleFor(null)
            setToast(msg)
          }}
        />
      ) : null}
      {toast ? <Toast text={toast} onDismiss={() => setToast(null)} /> : null}
    </>
  )
}

function LeadRow({
  ev,
  l,
  sub,
  openLead,
  aside,
  onRecordSale,
}: {
  ev: Ev
  l: Lead
  sub: string
  openLead: (id: string) => void
  aside?: ReactNode
  onRecordSale?: () => void
}) {
  const amount = boughtForEvent(l, ev)
  return (
    <div className="flex min-h-11 items-center gap-3 border-t border-line-soft py-1.5 first:border-t-0">
      {aside}
      <a href="#/lead" onClick={(e) => (e.preventDefault(), openLead(l.id))} className="flex min-w-0 flex-1 flex-col no-underline">
        <span className="truncate text-[13px] font-semibold text-ink">{l.name}</span>
        <span className="truncate text-xs text-ink-mute">
          {l.phone} · {sub}
        </span>
      </a>
      <Pill tone="bg-chip text-ink-soft">
        <span style={{ color: STAGE_COLOR[l.stage] }}>{l.stage}</span>
      </Pill>
      {can('events.edit') === true ? (
        <span className={`w-24 text-right text-[13px] font-semibold ${amount ? 'text-good' : 'text-ink-mute'}`}>{amount ? inr(amount) : '—'}</span>
      ) : null}
      {onRecordSale ? (
        <button
          type="button"
          onClick={onRecordSale}
          className="min-h-8 shrink-0 cursor-pointer rounded-lg border border-line bg-surface px-2.5 text-xs font-semibold text-plum"
        >
          + Sale
        </button>
      ) : null}
    </div>
  )
}

function AddGuestDialog({ ev, onClose, onDone }: { ev: Ev; onClose: () => void; onDone: (msg: string) => void }) {
  const [mode, setMode] = useState<'new' | 'existing'>('new')
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [isRefLead, setIsRefLead] = useState(false)
  const [refBy, setRefBy] = useState('')
  const [existingId, setExistingId] = useState('')
  const [q, setQ] = useState('')
  const [err, setErr] = useState('')
  const term = q.trim().toLowerCase()
  const digits = q.replace(/\D/g, '')
  const found = (term ? LEADS.filter((l) => l.name.toLowerCase().includes(term) || (digits.length >= 3 && l.phone.replace(/\D/g, '').includes(digits))) : LEADS).slice(0, 50)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (mode === 'existing') {
      if (!existingId) return setErr('Pick a lead.')
      const error = save([
        {
          t: 'lead',
          id: existingId,
          patch: { event: ev.id, ...(isRefLead && refBy.trim() ? { refBy: refBy.trim() } : {}) },
        },
      ])
      if (error) return setErr(error)
      return onDone('Lead linked to event.')
    }
    if (!name.trim()) return setErr('Enter guest name.')
    const id = `ev-${Date.now().toString(36)}`
    const lead: Lead = {
      ...leadBase(new Date().toISOString()),
      id,
      name: name.trim(),
      metaName: '',
      phone: phone.trim() || 'No phone',
      email: '',
      source: isRefLead ? 'Reference' : 'Event guest',
      campaign: ev.name,
      adset: '—',
      collection: '—',
      answers: [['Event', ev.name]],
      thread: [],
      rep: SESSION.user!.name,
      event: ev.id,
      ...(isRefLead && refBy.trim() ? { refBy: refBy.trim() } : {}),
    }
    const error = save([
      { t: 'add', lead },
      { t: 'lead', id, name: lead.name, patch: { event: ev.id, category: 'HNI', ...(isRefLead && refBy.trim() ? { refBy: refBy.trim() } : {}) } },
    ])
    if (error) return setErr(error)
    onDone(`Added ${lead.name} to ${ev.name}.`)
  }

  return (
    <Modal title={`Add guest to ${ev.name}`} onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <div className="flex gap-2">
          <button type="button" onClick={() => setMode('new')} className={mode === 'new' ? btn : ghost}>New guest</button>
          <button type="button" onClick={() => setMode('existing')} className={mode === 'existing' ? btn : ghost}>Existing CRM lead</button>
        </div>
        {mode === 'new' ? (
          <>
            <label className="flex flex-col gap-1 text-xs font-medium text-ink-mute">
              Full name
              <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Guest name" className={input} />
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium text-ink-mute">
              Phone
              <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+91 98250 12345" className={input} />
            </label>
          </>
        ) : (
          <>
            <label className="flex flex-col gap-1 text-xs font-medium text-ink-mute">
              Find by name or phone
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Neha or 98250" className={input} />
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium text-ink-mute">
              Select lead
              <select value={existingId} onChange={(e) => setExistingId(e.target.value)} className={input}>
                <option value="">{found.length ? 'Choose a lead…' : 'No lead matches'}</option>
                {found.map((l) => (
                  <option key={l.id} value={l.id}>{l.name} ({l.phone})</option>
                ))}
              </select>
            </label>
          </>
        )}
        <label className="flex items-center gap-2 text-[13px]">
          <input type="checkbox" checked={isRefLead} onChange={(e) => setIsRefLead(e.target.checked)} className="h-4 w-4 accent-plum" />
          Came as a reference from a guest
        </label>
        {isRefLead ? (
          <label className="flex flex-col gap-1 text-xs font-medium text-ink-mute">
            Referred by
            <input value={refBy} onChange={(e) => setRefBy(e.target.value)} placeholder="Name of who referred them" className={input} />
          </label>
        ) : null}
        {err ? <p role="alert" className="m-0 text-sm text-bad">{err}</p> : null}
        <div className="flex justify-end gap-2">
          <button type="button" className={ghost} onClick={onClose}>Cancel</button>
          <button type="submit" className={btn}>Add to event</button>
        </div>
      </form>
    </Modal>
  )
}

function EventSaleDialog({ ev, lead, onClose, onDone }: { ev: Ev; lead?: Lead; onClose: () => void; onDone: (msg: string) => void }) {
  const [name, setName] = useState(lead?.name ?? '')
  const [phone, setPhone] = useState(lead?.phone === 'No phone' ? '' : (lead?.phone ?? ''))
  const [isRefSale, setIsRefSale] = useState(lead ? isRef(lead) : false)
  const [refBy, setRefBy] = useState(lead?.refBy ?? '')
  const [items, setItems] = useState('')
  const [weight, setWeight] = useState('')
  const [amount, setAmount] = useState('')
  const [bill, setBill] = useState('')
  const [err, setErr] = useState('')

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const amt = Number(amount.replace(/[^\d.]/g, ''))
    if (!items.trim() || !(amt > 0)) return setErr('Enter what they bought and the amount.')
    const ops: Op[] = []
    let targetId = lead?.id
    let targetName = lead?.name ?? name.trim()
    if (!targetId) {
      if (!targetName) return setErr('Enter customer name.')
      targetId = `evsale-${Date.now().toString(36)}`
      const newLead: Lead = {
        ...leadBase(new Date().toISOString()),
        id: targetId,
        name: targetName,
        metaName: '',
        phone: phone.trim() || 'No phone',
        email: '',
        source: isRefSale ? 'Reference' : 'Event guest',
        campaign: ev.name,
        adset: '—',
        collection: '—',
        answers: [['Event', ev.name]],
        thread: [],
        rep: SESSION.user!.name,
        event: ev.id,
        ...(isRefSale && refBy.trim() ? { refBy: refBy.trim() } : {}),
      }
      ops.push({ t: 'add', lead: newLead })
    }
    ops.push({
      t: 'lead',
      id: targetId,
      name: targetName,
      patch: {
        stage: 'Purchased',
        event: ev.id,
        ...(isRefSale && refBy.trim() ? { refBy: refBy.trim() } : {}),
        purchase: {
          items: items.trim(),
          weight: weight.trim(),
          amount: amt,
          bill: bill.trim(),
          source: isRefSale ? 'Reference' : 'Event',
          eventId: ev.id,
          ...(isRefSale && refBy.trim() ? { refBy: refBy.trim() } : {}),
        },
      },
    })
    if (!ev.came.includes(targetId)) {
      ops.push({ t: 'event', event: { ...ev, came: [...ev.came, targetId] } })
    }
    const error = save(ops)
    if (error) return setErr(error)
    onDone(`Recorded ₹${amt.toLocaleString('en-IN')} sale for ${ev.name}.`)
  }

  return (
    <Modal title={lead ? `Record sale · ${lead.name}` : `Record sale for ${ev.name}`} onClose={onClose}>
      <form onSubmit={submit} className="grid grid-cols-2 gap-3">
        {!lead ? (
          <>
            <label className="col-span-2 flex flex-col gap-1 text-xs font-medium text-ink-mute sm:col-span-1">
              Customer name
              <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Walk-in or guest name" className={input} />
            </label>
            <label className="col-span-2 flex flex-col gap-1 text-xs font-medium text-ink-mute sm:col-span-1">
              Phone
              <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+91 98250 12345" className={input} />
            </label>
          </>
        ) : null}
        <label className="col-span-2 flex items-center gap-2 text-[13px]">
          <input type="checkbox" checked={isRefSale} onChange={(e) => setIsRefSale(e.target.checked)} className="h-4 w-4 accent-plum" />
          This is a reference sale
        </label>
        {isRefSale ? (
          <label className="col-span-2 flex flex-col gap-1 text-xs font-medium text-ink-mute">
            Referred by
            <input value={refBy} onChange={(e) => setRefBy(e.target.value)} placeholder="Who sent this customer?" className={input} />
          </label>
        ) : null}
        <label className="col-span-2 flex flex-col gap-1 text-xs font-medium text-ink-mute">
          What they bought
          <input required value={items} onChange={(e) => setItems(e.target.value)} placeholder="Polki bangle pair" className={input} />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-ink-mute">
          Weight
          <input value={weight} onChange={(e) => setWeight(e.target.value)} placeholder="36.0 g" className={input} />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-ink-mute">
          Amount (₹)
          <input required inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="240000" className={input} />
        </label>
        <label className="col-span-2 flex flex-col gap-1 text-xs font-medium text-ink-mute">
          Bill number
          <input value={bill} onChange={(e) => setBill(e.target.value)} placeholder="SV-2026-0190" className={input} />
        </label>
        {err ? <p role="alert" className="col-span-2 m-0 text-sm text-bad">{err}</p> : null}
        <div className="col-span-2 flex justify-end gap-2">
          <button type="button" className={ghost} onClick={onClose}>Cancel</button>
          <button type="submit" className={btn}>Save sale</button>
        </div>
      </form>
    </Modal>
  )
}

/** Guest list: Excel upload, tick who came, walk-ins. */
function Guests({
  ev,
  guests,
  edit,
  update,
  openLead,
  onAddGuest,
  onRecordSale,
  onToast,
}: {
  ev: Ev
  guests: Lead[]
  edit: boolean
  update: (p: Partial<Ev>, ok?: string) => void
  openLead: (id: string) => void
  onAddGuest: () => void
  onRecordSale: (l: Lead) => void
  onToast: (s: string) => void
}) {
  const [busy, setBusy] = useState(false)
  const [walkIns, setWalkIns] = useState(String(ev.walkIns))

  const upload = async (f?: File) => {
    if (!f) return
    setBusy(true)
    try {
      onToast(await importGuests(ev, f))
    } catch (e) {
      onToast(e instanceof Error ? e.message : 'Could not read this file.')
    }
    setBusy(false)
  }

  return (
    <Card className="flex flex-col gap-2">
      <CardHead title="Guest list" aside={`${guests.length} guests · ${ev.came.length} came`} />
      {edit ? (
        <div className="flex flex-wrap items-end gap-3 pb-2">
          <button type="button" className={ghost} onClick={onAddGuest}>
            + Add guest
          </button>
          <label className={`${ghost} ${busy ? 'opacity-60' : ''}`}>
            {busy ? 'Adding guests…' : 'Upload guest list (Excel or CSV)'}
            <input
              type="file"
              disabled={busy}
              accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              onChange={(e) => (void upload(e.target.files?.[0]), (e.target.value = ''))}
              className="sr-only"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-ink-mute">
            Walk-ins on the day
            <input
              type="number"
              min={0}
              value={walkIns}
              onChange={(e) => setWalkIns(e.target.value)}
              onBlur={() => Number(walkIns) !== ev.walkIns && update({ walkIns: Math.max(0, Number(walkIns) || 0) })}
              className={`${input} w-32`}
            />
          </label>
          <p className="m-0 basis-full text-xs text-ink-mute">
            First row must be the headings, such as Name, Phone, Email. A guest already in the CRM (same phone) is linked, not added twice.
          </p>
        </div>
      ) : null}
      {guests.length ? (
        guests.map((l) => (
          <LeadRow
            key={l.id}
            ev={ev}
            l={l}
            sub={ev.came.includes(l.id) ? 'Came' : 'Invited'}
            openLead={openLead}
            onRecordSale={edit ? () => onRecordSale(l) : undefined}
            aside={
              <input
                type="checkbox"
                aria-label={`${l.name} came`}
                checked={ev.came.includes(l.id)}
                disabled={!edit}
                onChange={(e) => update({ came: e.target.checked ? [...ev.came, l.id] : ev.came.filter((x) => x !== l.id) })}
                className="h-[18px] w-[18px] shrink-0 accent-[var(--color-plum,#7A1F3D)]"
              />
            }
          />
        ))
      ) : (
        <p className="m-0 text-[13px] text-ink-mute">No guests yet.</p>
      )}
    </Card>
  )
}

/** Read the guest file: each row becomes a lead tagged with the event, or tags the lead that has that phone. */
async function importGuests(ev: Ev, f: File): Promise<string> {
  const rows = await readSheet(f)
  if (rows.length < 2) throw new Error('The file needs a heading row and at least one guest.')
  const map = rows[0].map(guess)
  const byPhone = new Map(LEADS.filter((l) => phoneKey(l.phone).length >= 7).map((l) => [phoneKey(l.phone), l]))
  const ops: Op[] = []
  let added = 0
  let linked = 0
  let blank = 0
  const stamp = Date.now().toString(36)
  rows.slice(1).forEach((row, i) => {
    const get = (k: string) =>
      map
        .map((m, x) => (m === k ? (row[x] ?? '').trim() : ''))
        .filter(Boolean)
        .join(' ')
    const name = get('Full name')
    const phone = get('Phone')
    if (!name && !phone) return void blank++
    if (fieldError('phone', phone) || fieldError('email', get('Email'))) return void blank++
    const had = phone ? byPhone.get(phoneKey(phone)) : undefined
    if (had) {
      if (had.event !== ev.id) ops.push({ t: 'lead', id: had.id, patch: { event: ev.id } })
      return void linked++
    }
    const lead: Lead = {
      ...leadBase(new Date().toISOString()),
      id: `crm-${stamp}-g${i}`,
      name: name || phone,
      metaName: get('Instagram / Meta name'),
      phone: phone || 'No phone',
      email: get('Email'),
      source: 'Event guest',
      campaign: ev.name,
      adset: '—',
      collection: '—',
      rep: SESSION.user!.name,
      answers: [['Event', `${ev.name} · ${ev.date}`]],
      thread: [],
    }
    ops.push({ t: 'add', lead }, { t: 'lead', id: lead.id, patch: { event: ev.id } })
    if (phone) byPhone.set(phoneKey(phone), lead)
    added++
  })
  // The server takes up to 500 edits per save.
  for (let i = 0; i < ops.length; i += 400) {
    const err = save(ops.slice(i, i + 400))
    if (err) return `Stopped part-way, some guests were not added: ${err}`
  }
  return `Added ${added} guests${linked ? `, linked ${linked} already in the CRM` : ''}${blank ? `. Skipped ${blank} rows without a name, or with an invalid phone or email` : ''}.`
}

/** What was provided and what it cost. Each item is switched on only when the event had it. */
function Expenses({ ev, edit, update }: { ev: Ev; edit: boolean; update: (p: Partial<Ev>, ok?: string) => void }) {
  const [rows, setRows] = useState(ev.expenses)
  const [extra, setExtra] = useState('')
  const put = (next: Expense[]) => {
    setRows(next)
    update({ expenses: next })
  }
  const total = rows.reduce((n, x) => n + (x.on ? x.amount : 0), 0)
  return (
    <Card className="flex flex-col gap-2">
      <CardHead title="Expenses & what we provided" aside={inr(total)} />
      {rows.map((x, i) => (
        <div key={x.label + i} className="flex flex-col gap-1 border-t border-line-soft pt-2 first:border-t-0 first:pt-0">
          <div className="flex items-center gap-2">
            <label className="flex flex-1 cursor-pointer items-center gap-2 text-[13px] font-medium text-ink">
              <input
                type="checkbox"
                checked={x.on}
                disabled={!edit}
                onChange={(e) => put(rows.map((r, j) => (j === i ? { ...r, on: e.target.checked } : r)))}
                className="h-[18px] w-[18px] accent-[var(--color-plum,#7A1F3D)]"
              />
              {x.label}
            </label>
            {edit ? (
              <input
                type="number"
                min={0}
                aria-label={`${x.label} amount in rupees`}
                disabled={!x.on}
                value={x.on ? x.amount || '' : ''}
                placeholder="₹"
                onChange={(e) => setRows(rows.map((r, j) => (j === i ? { ...r, amount: Math.max(0, Number(e.target.value) || 0) } : r)))}
                onBlur={() => put(rows)}
                className={`${input} w-28 text-right disabled:bg-well`}
              />
            ) : (
              <span className="text-[13px] font-semibold">{x.on ? inr(x.amount) : 'Not provided'}</span>
            )}
          </div>
          {x.on && (edit || x.note) ? (
            edit ? (
              <input
                value={x.note}
                aria-label={`${x.label} note`}
                placeholder="Note, e.g. 40 hampers, digital invite only"
                onChange={(e) => setRows(rows.map((r, j) => (j === i ? { ...r, note: e.target.value } : r)))}
                onBlur={() => put(rows)}
                className={`${input} min-h-9 text-xs`}
              />
            ) : (
              <span className="text-xs text-ink-mute">{x.note}</span>
            )
          ) : null}
        </div>
      ))}
      {edit ? (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (!extra.trim()) return
            put([...rows, { label: extra.trim(), on: true, amount: 0, note: '' }])
            setExtra('')
          }}
          className="flex gap-2 border-t border-line-soft pt-2"
        >
          <input value={extra} onChange={(e) => setExtra(e.target.value)} placeholder="Add another item" className={input} />
          <button type="submit" className={ghost}>
            Add
          </button>
        </form>
      ) : null}
    </Card>
  )
}
