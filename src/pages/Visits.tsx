// The showroom queue: today's booked visits to confirm and check in, walk-ins, and the week ahead.
// What happens after a visit (no-show, left without buying) makes its follow-up call by itself.
import { useState, type FormEvent } from 'react'
import { BusyNote, StageDialog } from '../components/CrmDialogs'
import type { Route } from '../components/Shell'
import { Card, CardHead, PageHead, Pill, Segmented, Toast } from '../components/ui'
import { SESSION } from '../data/auth'
import { can, DOC, save, useCrm, type Op } from '../data/db'
import { LEADS, MEMBERS, OPEN_LEAD, SALESPEOPLE, dayIso, leadBase, phoneKey, waLink } from '../data/store'
import { COLLECTIONS, type Lead } from '../data/types'

const BTN = 'min-h-8 cursor-pointer whitespace-nowrap rounded-lg border border-line bg-surface px-2.5 text-[12px] font-semibold text-ink disabled:opacity-50'
const INPUT = 'min-h-10 w-full rounded-[10px] border border-[#DCD5D1] bg-surface px-2.5 text-[13px] text-ink'
const LABEL = 'flex flex-col gap-1 text-xs font-medium text-ink-mute'

const timeOf = (visitAt: string) =>
  new Date(visitAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })

/** The WhatsApp visit confirmation, e.g. "… on Tuesday, 8 December at 10:00 AM." */
const confirmText = (name: string, at: string) => {
  const d = new Date(at)
  const day = `${d.toLocaleDateString('en-GB', { weekday: 'long' })}, ${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}`
  const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
  return `Hi ${name.split(/\s+/)[0]}, this is Selverra Studio, Sindhubhavan, confirming your visit on ${day} at ${time}.

Please reply YES to confirm your appointment.

We look forward to welcoming you!`
}

export default function Visits({ go }: { go: (r: Route) => void }) {
  useCrm()
  const [toast, setToast] = useState<string | null>(null)
  const [buying, setBuying] = useState<Lead | null>(null)
  const staff = [...new Set([...SALESPEOPLE, ...MEMBERS.filter((m) => m.active).map((m) => m.name), SESSION.user!.name])]
  const [consultant, setConsultant] = useState<Record<string, string>>({})
  const today = dayIso()

  const byId = new Map(LEADS.map((l) => [l.id, l]))
  const booked = Object.entries(DOC.leads)
    .filter(([id, e]) => e.visitAt && byId.has(id))
    .map(([id, e]) => ({ l: byId.get(id)!, e, at: e.visitAt! }))
    .sort((a, b) => a.at.localeCompare(b.at))
  const todays = booked.filter((v) => v.at.startsWith(today))
  const upcoming = booked.filter((v) => v.at.slice(0, 10) > today)
  const waiting = todays.filter((v) => !v.e.visit?.arrived && !v.e.visit?.noShow)
  const inStore = todays.filter((v) => v.e.visit?.arrived)
  // Walk-ins: people who came in without a booking, the last 30 days, newest first.
  const since = dayIso(-30)
  const walkIns = booked
    .filter((v) => (v.l.source === 'Walk-in & phone' || v.l.id.startsWith('walkin-')) && v.e.visit?.arrived && v.at.slice(0, 10) >= since)
    .reverse()

  const act = (l: Lead, state: 'confirmed' | 'arrived' | 'no-show' | 'left', ok: string) => {
    const err = save([{ t: 'visit', id: l.id, name: l.name, state, consultant: state === 'arrived' ? consultant[l.id] || l.rep : undefined }])
    setToast(err ?? ok)
  }
  const open = (l: Lead) => {
    OPEN_LEAD.id = l.id
    go('lead')
  }

  // Walk-in now, or a visit booked for later. Same phone = same person; with no phone, a name only one lead has.
  const findLead = (name: string, phone: string) => {
    const p = phoneKey(phone)
    if (p.length === 10) return LEADS.find((l) => phoneKey(l.phone) === p)
    const same = LEADS.filter((l) => l.name.toLowerCase() === name.trim().toLowerCase())
    return same.length === 1 ? same[0] : undefined
  }
  const [mode, setMode] = useState<'now' | 'later'>('now')
  const [w, setW] = useState({ name: '', phone: '', collection: '—', consultant: SESSION.user!.name, at: `${dayIso(1)}T11:00` })
  const checkIn = (ev: FormEvent) => {
    ev.preventDefault()
    const name = w.name.trim()
    if (!name) return
    const known = findLead(name, w.phone)
    const lead: Lead = known ?? {
      ...leadBase(new Date().toISOString()),
      id: `walkin-${Date.now().toString(36)}`,
      name,
      metaName: '',
      phone: w.phone.trim() || 'No phone',
      email: '',
      source: 'Walk-in & phone',
      campaign: 'No campaign',
      adset: '—',
      collection: w.collection,
      rep: w.consultant,
      answers: [],
      thread: [],
    }
    const ops: Op[] = known ? [] : [{ t: 'add', lead }]
    if (mode === 'now') ops.push({ t: 'visit', id: lead.id, name: lead.name, state: 'arrived', consultant: w.consultant })
    else {
      // An unassigned lead goes to the salesperson picked for the visit.
      const rep = known && known.rep === 'Unassigned' && can('leads.assign') === true ? { rep: w.consultant } : {}
      ops.push({ t: 'lead', id: lead.id, name: lead.name, patch: { ...rep, stage: 'Visit scheduled', visitAt: w.at } })
    }
    const err = save(ops)
    if (err) return setToast(err)
    setW({ ...w, name: '', phone: '', collection: '—' })
    setToast(
      mode === 'now'
        ? `${lead.name} checked in with ${w.consultant}.`
        : `Visit booked for ${lead.name}, ${new Date(w.at).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}.`,
    )
  }
  const match = w.name.trim() ? findLead(w.name, w.phone) : undefined
  const known = !!match

  const row = (v: (typeof booked)[number], showDay = false) => {
    const s = v.e.visit ?? {}
    return (
      <li key={v.l.id} className="flex flex-wrap items-center gap-3 border-t border-line-soft py-3 first:border-0">
        <span className="w-[86px] shrink-0 text-[13px] font-semibold tabular-nums text-ink">
          {showDay ? new Date(v.at).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric' }) + ' · ' : ''}
          {timeOf(v.at)}
        </span>
        <span className="flex min-w-[180px] flex-1 flex-col gap-0.5">
          <a href="#/lead" onClick={(ev) => (ev.preventDefault(), open(v.l))} className="text-sm font-semibold text-ink no-underline">
            {v.l.name}
          </a>
          <span className="text-xs text-ink-mute">
            {v.l.collection} · {v.l.rep} · {v.l.phone}
          </span>
        </span>
        {s.arrived ? (
          <Pill tone="bg-[#DCF5E3] text-good">In store{s.consultant ? ` · ${s.consultant}` : ''}</Pill>
        ) : s.noShow ? (
          <Pill tone="bg-[#FDE8E6] text-[#9A2A1C]">No-show</Pill>
        ) : s.confirmed ? (
          <Pill tone="bg-[#E6F3FA] text-[#0B5A80]">Confirmed</Pill>
        ) : (
          <Pill tone="bg-[#FEF3C7] text-[#7A4A06]">Not confirmed</Pill>
        )}
        <span className="flex flex-wrap items-center gap-1.5">
          {!s.arrived && !s.noShow && !s.confirmed ? (
            <>
              <a
                className={`${BTN} no-underline`}
                href={waLink(
                  v.l.phone,
                  confirmText(v.l.name, v.at),
                )}
                target="_blank"
                rel="noreferrer"
              >
                Ask on WhatsApp
              </a>
              <button type="button" className={BTN} onClick={() => act(v.l, 'confirmed', `${v.l.name} confirmed.`)}>
                Confirmed
              </button>
            </>
          ) : null}
          {!showDay && !s.arrived ? (
            <>
              <select
                aria-label={`Consultant for ${v.l.name}`}
                value={consultant[v.l.id] ?? v.l.rep}
                onChange={(ev) => setConsultant({ ...consultant, [v.l.id]: ev.target.value })}
                className="min-h-8 rounded-lg border border-line bg-surface px-2 text-[12px]"
              >
                {[...new Set([v.l.rep, ...staff])].filter((x) => x !== 'Unassigned').map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
              <button type="button" className={BTN} onClick={() => act(v.l, 'arrived', `${v.l.name} checked in.`)}>
                Check in
              </button>
              {!s.noShow ? (
                <button type="button" className={BTN} onClick={() => act(v.l, 'no-show', `Marked no-show. A rebooking call is set for tomorrow.`)}>
                  No-show
                </button>
              ) : null}
            </>
          ) : null}
          {s.arrived && !v.e.purchase && !s.outcome ? (
            <>
              <button type="button" className={BTN} onClick={() => setBuying(v.l)}>
                Bought
              </button>
              <button type="button" className={BTN} onClick={() => act(v.l, 'left', 'Noted. A follow-up call is set for tomorrow.')}>
                Left without buying
              </button>
            </>
          ) : null}
          {v.e.purchase ? <Pill tone="bg-[#DCF5E3] text-good">Bought ₹{v.e.purchase.amount.toLocaleString('en-IN')}</Pill> : null}
          {s.outcome && !v.e.purchase ? <span className="text-xs text-ink-mute">{s.outcome}</span> : null}
        </span>
      </li>
    )
  }

  return (
    <>
      <PageHead title="Studio visits" sub="Confirm today's visits, check people in as they arrive, and record how each visit went" />

      <section className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(160px,1fr))]">
        {(
          [
            ['Booked today', todays.length],
            ['Confirmed', todays.filter((v) => v.e.visit?.confirmed || v.e.visit?.arrived).length],
            ['In store / came', inStore.length],
            ['No-shows', todays.filter((v) => v.e.visit?.noShow).length],
            ['Bought today', inStore.filter((v) => v.e.purchase).length],
          ] as [string, number][]
        ).map(([k, n]) => (
          <Card key={k} className="flex flex-col gap-1">
            <span className="text-xs text-ink-mute">{k}</span>
            <span className="text-2xl font-bold">{n}</span>
          </Card>
        ))}
      </section>

      <section className="grid items-start gap-4 lg:[grid-template-columns:minmax(0,1.8fr)_minmax(280px,1fr)]">
        <div className="flex min-w-0 flex-col gap-4">
          <Card className="flex flex-col">
            <CardHead title="Today" aside={`${waiting.length} still to come`} />
            {todays.length ? <ul className="m-0 list-none p-0">{todays.map((v) => row(v))}</ul> : <p className="m-0 text-[13px] text-ink-mute">No visits booked for today.</p>}
          </Card>
          <Card className="flex flex-col">
            <CardHead title="Upcoming" aside={`${upcoming.length} booked`} />
            {upcoming.length ? (
              <ul className="m-0 list-none p-0">{upcoming.map((v) => row(v, true))}</ul>
            ) : (
              <p className="m-0 text-[13px] text-ink-mute">Nothing booked yet. Book a visit from a lead, or log a call as “Visit booked”.</p>
            )}
          </Card>
        </div>

        <Card className="flex flex-col gap-3">
          <CardHead title="Add a visit" />
          <Segmented
            label="When"
            value={mode}
            onChange={setMode}
            options={[
              { id: 'now', label: 'In store now' },
              { id: 'later', label: 'Book for later' },
            ]}
          />
          <form onSubmit={checkIn} className="flex flex-col gap-3">
            <label className={LABEL}>
              Name
              <input className={INPUT} required list="visit-leads" value={w.name} onChange={(e) => setW({ ...w, name: e.target.value })} placeholder="Pick a lead or type a new name" />
              <datalist id="visit-leads">
                {LEADS.map((l) => (
                  <option key={l.id} value={l.name}>
                    {l.phone}
                  </option>
                ))}
              </datalist>
              {w.name.trim() ? (
                <span className="font-normal">{match ? `Existing lead: ${match.name} · ${match.phone}` : 'New lead: added to Leads'}</span>
              ) : null}
            </label>
            <label className={LABEL}>
              Phone
              <input className={INPUT} type="tel" value={w.phone} onChange={(e) => setW({ ...w, phone: e.target.value })} />
            </label>
            {!known ? (
              <label className={LABEL}>
                Interested in
                <select className={INPUT} value={w.collection} onChange={(e) => setW({ ...w, collection: e.target.value })}>
                  {['—', ...COLLECTIONS].map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
              </label>
            ) : null}
            {mode === 'later' ? (
              <label className={LABEL}>
                Visit date and time
                <input type="datetime-local" className={INPUT} required min={`${today}T00:00`} value={w.at} onChange={(e) => setW({ ...w, at: e.target.value })} />
                <BusyNote at={w.at} />
                <span className="font-normal">Adds a visit task, and a call to confirm 2 hours before.</span>
              </label>
            ) : null}
            {mode === 'now' || !known || (match?.rep === 'Unassigned' && can('leads.assign') === true) ? (
              <label className={LABEL}>
                {mode === 'now' ? 'Consultant' : 'Salesperson'}
                <select className={INPUT} value={w.consultant} onChange={(e) => setW({ ...w, consultant: e.target.value })}>
                  {staff.map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
              </label>
            ) : null}
            <button type="submit" className="min-h-10 cursor-pointer rounded-[10px] border-0 bg-rail px-4 text-sm font-semibold text-white">
              {mode === 'now' ? 'Check in' : 'Book visit'}
            </button>
          </form>
        </Card>
      </section>

      <Card className="flex flex-col">
        <CardHead title="Walk-ins" aside={`${walkIns.length} in the last 30 days`} />
        {walkIns.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse text-left text-[13px]">
              <thead>
                <tr className="text-[11px] font-semibold tracking-wide text-ink-mute uppercase">
                  {['Came in', 'Name', 'Phone', 'Interested in', 'Consultant', 'Result'].map((h) => (
                    <th key={h} className="border-b border-line-soft py-2 pr-3 font-semibold">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {walkIns.map(({ l, e, at }) => (
                  <tr key={l.id} className="border-b border-line-soft last:border-0">
                    <td className="py-2.5 pr-3 whitespace-nowrap tabular-nums text-ink-soft">
                      {new Date(at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} · {timeOf(at)}
                    </td>
                    <td className="py-2.5 pr-3">
                      <a href="#/lead" onClick={(ev) => (ev.preventDefault(), open(l))} className="font-semibold text-ink no-underline hover:underline">
                        {l.name}
                      </a>
                    </td>
                    <td className="py-2.5 pr-3 whitespace-nowrap text-ink-soft">{l.phone}</td>
                    <td className="py-2.5 pr-3 text-ink-soft">{l.collection}</td>
                    <td className="py-2.5 pr-3 text-ink-soft">{e.visit?.consultant || l.rep}</td>
                    <td className="py-2.5 pr-3">
                      {e.purchase ? (
                        <Pill tone="bg-[#DCF5E3] text-good">Bought ₹{e.purchase.amount.toLocaleString('en-IN')}</Pill>
                      ) : e.visit?.outcome ? (
                        <span className="text-xs text-ink-mute">{e.visit.outcome}</span>
                      ) : (
                        <Pill tone="bg-[#E6F3FA] text-[#0B5A80]">In store</Pill>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="m-0 text-[13px] text-ink-mute">No walk-ins yet. Check someone in with “In store now” above.</p>
        )}
      </Card>

      {buying ? (
        <StageDialog
          leads={[buying]}
          to="Purchased"
          onClose={() => setBuying(null)}
          onDone={(msg) => {
            setBuying(null)
            setToast(msg)
          }}
        />
      ) : null}
      {toast ? <Toast text={toast} onDismiss={() => setToast(null)} /> : null}
    </>
  )
}
