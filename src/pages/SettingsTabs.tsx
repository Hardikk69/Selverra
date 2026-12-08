import { useState, type ReactNode } from 'react'
import { Avatar, Card, Pill, Toast } from '../components/ui'
import { AUTO_RULES, DOC, save as saveDoc, useCrm } from '../data/db'
import { getAllCollections, getCollectionSettings, getTeams, saveCollections, savePipeline } from '../data/crm'
import { LEADS, SALESPEOPLE, SYNC, dayIso } from '../data/store'
import { STAGES, avatar, STAGE_COLOR, type Stage } from '../data/types'

const SELECT =
  'min-h-10 rounded-[10px] border border-[#DCD5D1] bg-surface px-2.5 text-[13px] text-ink'
const BTN_DARK = 'min-h-10 rounded-[10px] bg-[#2B2724] px-4 text-[13px] font-medium text-white'
const BTN_LIGHT =
  'min-h-10 rounded-[10px] border border-[#DCD5D1] bg-surface px-4 text-[13px] font-medium text-ink'
const ICON_BTN =
  'flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-surface text-[13px] text-ink-soft disabled:opacity-30'

/** Dark save strip. With onSave the change is saved for real; it returns an error or null. */
export function SaveBar({ text, label, done, onSave }: { text: string; label: string; done: string; onSave?: () => string | null }) {
  const [state, setState] = useState<'idle' | 'saving' | 'saved'>('idle')
  const [err, setErr] = useState('')
  const save = () => {
    if (onSave) {
      const e = onSave()
      setErr(e ?? '')
      if (!e) setState('saved')
      return
    }
    setState('saving')
    // ponytail: fake delay, swap for the real API call when there is a backend
    window.setTimeout(() => {
      setState('saved')
      window.setTimeout(() => setState('idle'), 4000)
    }, 600)
  }
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#2B2724] px-5 py-3.5 text-[13px] text-white">
        <span>{text}</span>
        <button
          type="button"
          onClick={save}
          disabled={state === 'saving'}
          className="min-h-10 min-w-[132px] rounded-[10px] bg-white px-4 text-[13px] font-medium text-[#2B2724] disabled:cursor-wait disabled:opacity-70"
        >
          {state === 'saving' ? 'Saving…' : state === 'saved' ? 'Saved ✓' : label}
        </button>
      </div>
      {state === 'saved' ? <Toast text={done} onDismiss={() => setState('idle')} /> : null}
      {err ? <Toast text={err} onDismiss={() => setErr('')} /> : null}
    </>
  )
}

function Row({ label, hint, children }: { label: string; hint: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line-soft px-5 py-3.5">
      <div className="min-w-0">
        <div className="text-[13px] font-medium">{label}</div>
        <div className="text-xs text-ink-mute">{hint}</div>
      </div>
      {children}
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Pipeline stages                                                     */
/* ------------------------------------------------------------------ */

type StageKind = 'Working' | 'Won' | 'Closed' | 'Parked'
type StageRow = { id: Stage; color: string; leads: number }

const KIND_PILL: Record<StageKind, string> = {
  Working: 'bg-[#E6F3FA] text-[#0B5A80]',
  Won: 'bg-[#E7F5EC] text-[#1E6B3A]',
  Closed: 'bg-[#EFEEED] text-[#52504D]',
  Parked: 'bg-[#DDF3F1] text-[#0F5F58]',
}
const KIND_OF = (s: Stage): StageKind =>
  s === 'Purchased' ? 'Won' : s === 'Not interested' ? 'Closed' : s === 'Future contact' ? 'Parked' : 'Working'
const FOLLOW_UP: Partial<Record<Stage, string>> = {
  'New lead': 'Within 15 minutes',
  Messaged: 'Next day',
  'Call 1': 'After 2 days',
  'Call 2': 'After 2 days',
  'Call 3': 'After 3 days',
  'Call 4': 'After 3 days',
  'Visit scheduled': 'Day before visit',
  'Future contact': 'On the chosen date',
}

export function PipelineStages() {
  const [rows, setRows] = useState<StageRow[]>(() =>
    STAGES.map((s) => ({ id: s, color: STAGE_COLOR[s], leads: LEADS.filter((l) => l.stage === s).length })),
  )
  const set = (id: string, patch: Partial<StageRow>) => setRows((all) => all.map((r) => (r.id === id ? { ...r, ...patch } : r)))
  const move = (i: number, d: number) =>
    setRows((all) => {
      const next = [...all]
      ;[next[i], next[i + d]] = [next[i + d], next[i]]
      return next
    })

  return (
    <div className="flex flex-col gap-4">
      <Card className="p-0">
        <div className="px-5 py-4">
          <h2 className="m-0 text-base font-semibold">Pipeline stages</h2>
          <p className="mt-0.5 mb-0 text-[13px] text-ink-mute">
            Columns on the Leads board, in this order, and their colours. Names are fixed because the automatic tasks (Tasks → Automatic rules) work off them.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] border-collapse text-[13px]">
            <thead>
              <tr className="bg-[#FAF8F7] text-left text-ink-mute">
                <th scope="col" className="w-[84px] px-5 py-2.5 font-medium">Order</th>
                <th scope="col" className="px-3 py-2.5 font-medium">Stage name</th>
                <th scope="col" className="px-3 py-2.5 font-medium">Counts as</th>
                <th scope="col" className="px-3 py-2.5 font-medium">Automatic follow-up task</th>
                <th scope="col" className="px-3 py-2.5 text-right font-medium">Leads now</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.id} className="border-t border-line-soft">
                  <td className="px-5 py-2.5">
                    <span className="flex gap-1">
                      <button type="button" aria-label={`Move ${r.id} up`} disabled={i === 0} onClick={() => move(i, -1)} className={ICON_BTN}>↑</button>
                      <button type="button" aria-label={`Move ${r.id} down`} disabled={i === rows.length - 1} onClick={() => move(i, 1)} className={ICON_BTN}>↓</button>
                    </span>
                  </td>
                  <td className="px-3 py-2.5">
                    <span className="flex items-center gap-2">
                      <input type="color" aria-label={`${r.id} colour`} value={r.color} onChange={(e) => set(r.id, { color: e.target.value })} className="h-7 w-7 shrink-0 cursor-pointer rounded border-0 bg-transparent p-0" />
                      <span className="font-medium">{r.id}</span>
                    </span>
                  </td>
                  <td className="px-3 py-2.5">
                    <Pill tone={KIND_PILL[KIND_OF(r.id)]}>{KIND_OF(r.id)}</Pill>
                  </td>
                  <td className="px-3 py-2.5 text-ink-soft">{FOLLOW_UP[r.id] ?? 'No task'}</td>
                  <td className="px-3 py-2.5 text-right font-semibold tabular-nums">{r.leads}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line-soft px-5 py-3.5">
          <div className="flex flex-wrap gap-2 text-xs text-ink-mute">
            {(Object.keys(KIND_PILL) as StageKind[]).map((k) => (
              <span key={k} className="flex items-center gap-1.5">
                <Pill tone={KIND_PILL[k]}>{k}</Pill>
                {{ Working: 'still being followed up', Won: 'counts as a sale', Closed: 'lost, no more tasks', Parked: 'come back later' }[k]}
              </span>
            ))}
          </div>
        </div>
      </Card>
      <SaveBar
        text="Saved for everyone. Leads stay in their stages."
        label="Save stages"
        done="Pipeline stages saved. The Leads board now uses the new order."
        onSave={() => savePipeline(rows.map((r) => r.id), Object.fromEntries(rows.map((r) => [r.id, r.color])))}
      />
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Lead assignment                                                     */
/* ------------------------------------------------------------------ */

const METHODS = [
  { id: 'turns', label: 'Take turns across everyone', hint: 'Every active salesperson gets the next lead in order, up to their daily limit. Starts with the next lead that arrives.' },
  { id: 'manual', label: 'Manager assigns by hand', hint: 'New leads wait as Unassigned until a manager picks someone.' },
] as const
type Method = (typeof METHODS)[number]['id']

const teamOf = (rep: string) => getTeams().find((t) => t.members.includes(rep))?.name ?? '—'
const CAPS: [number, string][] = [[5, '5'], [10, '10'], [15, '15'], [20, '20'], [30, '30'], [0, 'No limit']]
const MINUTES: [number, string][] = [[30, '30 minutes'], [60, '1 hour'], [120, '2 hours'], [240, '4 hours'], [0, 'Never']]
const ALERT: [number, string][] = [[15, '15 minutes'], [30, '30 minutes'], [60, '1 hour']]

export function LeadAssignment() {
  useCrm()
  const a = DOC.settings.assign
  const [method, setMethod] = useState<Method>(a.method)
  const [pool, setPool] = useState(() => SALESPEOPLE.map((rep) => ({ rep, on: a.pool[rep]?.on ?? true, cap: a.pool[rep]?.cap ?? 0 })))
  const [reassignMins, setReassignMins] = useState(a.reassignMins)
  const [offHours, setOffHours] = useState(a.offHours)
  const [slaMins, setSlaMins] = useState(a.slaMins)
  const waiting = LEADS.filter((l) => l.rep === 'Unassigned').length
  const today = dayIso()
  const gotToday = (rep: string) =>
    Object.values(DOC.leads).filter((e) => e.rep === rep && e.assignedAt && new Date(e.assignedAt).toLocaleDateString('en-CA') === today).length
  const onSave = () =>
    saveDoc([{ t: 'settings', patch: { assign: { ...a, method, reassignMins, offHours, slaMins, pool: Object.fromEntries(pool.map((p) => [p.rep, { on: p.on, cap: p.cap }])) } } }])
  const pick = (opts: [number, string][], v: number, set: (n: number) => void, label: string) => (
    <select aria-label={label} value={v} onChange={(e) => set(Number(e.target.value))} className={`${SELECT} w-[172px]`}>
      {opts.map(([n, t]) => (
        <option key={n} value={n}>
          {t}
        </option>
      ))}
    </select>
  )

  return (
    <div className="flex flex-col gap-4">
      <Card className="p-0">
        <div className="px-5 py-4">
          <h2 className="m-0 text-base font-semibold">How new leads are shared</h2>
          <p className="mt-0.5 mb-0 text-[13px] text-ink-mute">
            Applies to every lead that arrives from Meta. {waiting} leads are waiting as Unassigned right now.
          </p>
        </div>
        {METHODS.map((m) => (
          <label key={m.id} className="flex cursor-pointer items-start gap-3 border-t border-line-soft px-5 py-3.5">
            <input type="radio" name="assign-method" checked={method === m.id} onChange={() => setMethod(m.id)} className="mt-0.5 h-[18px] w-[18px] shrink-0 accent-[var(--color-plum,#7A1F3D)]" />
            <span>
              <span className="block text-[13px] font-medium">{m.label}</span>
              <span className="block text-xs text-ink-mute">{m.hint}</span>
            </span>
          </label>
        ))}
      </Card>

      {method !== 'manual' ? (
        <Card className="p-0">
          <div className="px-5 py-4">
            <h2 className="m-0 text-base font-semibold">Who gets leads</h2>
            <p className="mt-0.5 mb-0 text-[13px] text-ink-mute">
              Switch someone off for leave or training. When everyone hits their daily limit, new leads wait as Unassigned and the manager is alerted.
            </p>
            {pool.length === 0 ? <p className="mt-2 mb-0 text-[13px] text-ink-mute">No salespeople yet. Add them under People.</p> : null}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[620px] border-collapse text-[13px]">
              <thead>
                <tr className="bg-[#FAF8F7] text-left text-ink-mute">
                  <th scope="col" className="px-5 py-2.5 font-medium">Salesperson</th>
                  <th scope="col" className="px-3 py-2.5 font-medium">Team</th>
                  <th scope="col" className="px-3 py-2.5 font-medium">Gets new leads</th>
                  <th scope="col" className="px-3 py-2.5 font-medium">Daily limit</th>
                  <th scope="col" className="px-5 py-2.5 text-right font-medium">Got today</th>
                </tr>
              </thead>
              <tbody>
                {pool.map((p) => {
                  const [initials, bg] = avatar(p.rep)
                  const upd = (patch: Partial<typeof p>) => setPool((all) => all.map((x) => (x.rep === p.rep ? { ...x, ...patch } : x)))
                  return (
                    <tr key={p.rep} className="border-t border-line-soft">
                      <td className="px-5 py-2.5">
                        <span className="flex items-center gap-2.5">
                          <Avatar initials={initials} bg={bg} />
                          <span className="font-semibold">{p.rep}</span>
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-ink-soft">{teamOf(p.rep)}</td>
                      <td className="px-3 py-2.5">
                        <label className="flex cursor-pointer items-center gap-2">
                          <input type="checkbox" checked={p.on} onChange={(e) => upd({ on: e.target.checked })} className="h-[18px] w-[18px] accent-[var(--color-plum,#7A1F3D)]" />
                          <span className={p.on ? 'font-medium text-good' : 'text-ink-mute'}>{p.on ? 'Yes' : 'Paused'}</span>
                        </label>
                      </td>
                      <td className="px-3 py-2.5">
                        <select aria-label={`${p.rep} daily limit`} value={p.cap} disabled={!p.on} onChange={(e) => upd({ cap: Number(e.target.value) })} className={`${SELECT} w-[120px] disabled:opacity-50`}>
                          {CAPS.map(([n, t]) => (
                            <option key={n} value={n}>
                              {t}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-5 py-2.5 text-right font-semibold tabular-nums">{gotToday(p.rep)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </Card>
      ) : null}

      <Card className="p-0">
        <div className="px-5 py-4">
          <h2 className="m-0 text-base font-semibold">Rules</h2>
        </div>
        {method !== 'manual' ? (
          <>
            <Row label="Reassign if nobody replies" hint="Not called or messaged in this time: the lead moves to the next person">
              {pick(MINUTES, reassignMins, setReassignMins, 'Reassign after')}
            </Row>
            <Row label="Leads that arrive after store hours" hint="Store hours are 10:00 AM to 8:00 PM">
              <select aria-label="After hours" value={offHours} onChange={(e) => setOffHours(e.target.value as typeof offHours)} className={`${SELECT} w-[172px]`}>
                <option value="hold">Hold until 10:00 AM</option>
                <option value="now">Assign right away</option>
              </select>
            </Row>
          </>
        ) : null}
        <Row label="Alert when a lead is unassigned for" hint="The manager gets an urgent task, and the dashboard shows a warning">
          {pick(ALERT, slaMins, setSlaMins, 'Unassigned alert after')}
        </Row>
      </Card>

      <SaveBar
        text="New rules apply to the next lead that arrives. Leads already assigned stay where they are."
        label="Save assignment"
        done="Assignment rules saved. They apply from the next new lead."
        onSave={onSave}
      />
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Collections                                                         */
/* ------------------------------------------------------------------ */

const formsFor = (c: string) => SYNC.forms.filter((f) => f.name.toLowerCase().includes(c.toLowerCase()))

export function Collections() {
  const teams = getTeams().filter((t) => t.id !== 'owners' && t.id !== 'agency')
  const [rows, setRows] = useState(() =>
    (getCollectionSettings() ?? getAllCollections().map((name) => ({ name, team: '', words: name.toLowerCase(), on: true }))).map((c) => ({
      ...c,
      leads: LEADS.filter((l) => l.collection === c.name).length,
    })),
  )
  const [adding, setAdding] = useState('')
  const noTeam = rows.filter((r) => r.on && !r.team).length
  const set = (name: string, patch: Partial<(typeof rows)[number]>) => setRows((all) => all.map((r) => (r.name === name ? { ...r, ...patch } : r)))

  return (
    <div className="flex flex-col gap-4">
      {noTeam ? (
        <p className="m-0 rounded-xl border border-[#F5D9A8] bg-[#FEF6E7] px-5 py-3 text-[13px] text-[#7A4A06]">
          {noTeam} collections have no team set.
        </p>
      ) : null}
      <Card className="p-0">
        <div className="px-5 py-4">
          <h2 className="m-0 text-base font-semibold">Collections</h2>
          <p className="mt-0.5 mb-0 text-[13px] text-ink-mute">
            Every lead belongs to one collection. The collection decides which team gets the lead. Match words are looked for in the Meta form's "Interested Item" answer.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] border-collapse text-[13px]">
            <thead>
              <tr className="bg-[#FAF8F7] text-left text-ink-mute">
                <th scope="col" className="px-5 py-2.5 font-medium">Collection</th>
                <th scope="col" className="px-3 py-2.5 font-medium">Handled by team</th>
                <th scope="col" className="px-3 py-2.5 font-medium">Match words</th>
                <th scope="col" className="px-3 py-2.5 font-medium">Meta forms</th>
                <th scope="col" className="px-3 py-2.5 text-right font-medium">Leads</th>
                <th scope="col" className="px-5 py-2.5 text-right font-medium">Shown in lists</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const forms = formsFor(r.name)
                return (
                  <tr key={r.name} className={`border-t border-line-soft ${r.on ? '' : 'opacity-60'}`}>
                    <td className="px-5 py-2.5 font-semibold">{r.name}</td>
                    <td className="px-3 py-2.5">
                      <select aria-label={`${r.name} team`} value={r.team} onChange={(e) => set(r.name, { team: e.target.value })} className={`${SELECT} w-[190px] ${r.team ? '' : 'text-[#9A2A1C]'}`}>
                        <option value="">No team · Unassigned</option>
                        {teams.map((t) => <option key={t.id}>{t.name}</option>)}
                      </select>
                    </td>
                    <td className="px-3 py-2.5">
                      <input aria-label={`${r.name} match words`} value={r.words} onChange={(e) => set(r.name, { words: e.target.value })} placeholder="comma separated" className={`${SELECT} w-[200px]`} />
                    </td>
                    <td className="px-3 py-2.5">
                      {forms.length ? (
                        forms.map((f) => (
                          <Pill key={f.name} tone={f.mapped ? 'bg-[#E7F5EC] text-[#1E6B3A]' : 'bg-[#FEF3C7] text-[#7A4A06]'}>
                            {f.mapped ? f.name : `${f.name} · not linked`}
                          </Pill>
                        ))
                      ) : (
                        <span className="text-ink-mute">—</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right font-semibold tabular-nums">{r.leads}</td>
                    <td className="px-5 py-2.5 text-right">
                      <input type="checkbox" aria-label={`Show ${r.name}`} checked={r.on} onChange={(e) => set(r.name, { on: e.target.checked })} className="h-[18px] w-[18px] accent-[var(--color-plum,#7A1F3D)]" />
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <form
          className="flex flex-wrap items-end gap-3 border-t border-line-soft px-5 py-3.5"
          onSubmit={(e) => {
            e.preventDefault()
            const name = adding.trim()
            if (!name || rows.some((r) => r.name.toLowerCase() === name.toLowerCase())) return
            setRows((all) => [...all, { name, team: '', words: name.toLowerCase(), on: true, leads: 0 }])
            setAdding('')
          }}
        >
          <label className="flex flex-col gap-1 text-xs font-medium text-ink-mute">
            New collection
            <input value={adding} onChange={(e) => setAdding(e.target.value)} placeholder="e.g. Utsav" className={`${SELECT} w-[220px]`} />
          </label>
          <button type="submit" className={BTN_DARK}>Add collection</button>
          <p className="m-0 max-w-[300px] text-xs text-ink-mute">Hiding a collection keeps its leads. It only stops it showing in filters and new-lead forms.</p>
        </form>
      </Card>
      <SaveBar
        text="Saved for everyone. Match words apply to Meta leads that have no collection yet."
        label="Save collections"
        done="Collections saved."
        onSave={() => saveCollections(rows.map(({ leads: _l, ...c }) => c))}
      />
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Connections                                                         */
/* ------------------------------------------------------------------ */

type Conn = {
  id: string
  name: string
  what: string
  status: 'Connected' | 'Needs attention' | 'Not connected'
  details: [string, string][]
}

const CONN_PILL: Record<Conn['status'], string> = {
  Connected: 'bg-[#E7F5EC] text-[#1E6B3A]',
  'Needs attention': 'bg-[#FEF3C7] text-[#7A4A06]',
  'Not connected': 'bg-[#EFEEED] text-[#52504D]',
}

const unmapped = SYNC.forms.filter((f) => !f.mapped).length
const CONNECTIONS: Conn[] = [
  {
    id: 'meta',
    name: 'Meta ad account',
    what: 'Pulls leads from Instant Forms, Messenger and Instagram DMs, plus campaign spend and results.',
    status: !SYNC.live ? 'Not connected' : unmapped ? 'Needs attention' : 'Connected',
    details: SYNC.live
      ? [
          ['Account', SYNC.account],
          ['Pages', SYNC.pages.join(', ') || '—'],
          ['Lead forms', `${SYNC.forms.length} found · ${unmapped} not linked to a collection`],
          ['Last sync', `${SYNC.lastSync} · next ${SYNC.nextSync}`],
        ]
      : [],
  },
  {
    id: 'sheet',
    name: 'Google Sheet backup',
    what: 'Leads, purchases, tasks, visits and campaign numbers copied to a Google Sheet. Set up in Sync Data.',
    status: 'Not connected',
    details: [],
  },
  {
    id: 'whatsapp',
    name: 'WhatsApp Business',
    what: 'Send the first message to new leads and log replies on the lead timeline.',
    status: 'Not connected',
    details: [],
  },
]

export function Connections({ onOpenSync }: { onOpenSync: () => void }) {
  const [freq, setFreq] = useState('Every hour')
  useCrm()
  const sheet = DOC.settings.sheet
  const conns = CONNECTIONS.map((c): Conn =>
    c.id === 'sheet' && sheet.url
      ? { ...c, status: 'Connected', details: [['Last backup', sheet.last ? new Date(sheet.last).toLocaleString('en-IN') : 'Never'], ['Automatic', sheet.auto ? 'Every hour' : 'Off']] }
      : c,
  )
  return (
    <div className="flex flex-col gap-4">
      {conns.map((c) => (
        <Card key={c.id} className="p-0">
          <div className="flex flex-wrap items-start justify-between gap-4 px-5 py-4">
            <div className="min-w-0 max-w-[560px]">
              <span className="flex items-center gap-2">
                <h2 className="m-0 text-base font-semibold">{c.name}</h2>
                <Pill tone={CONN_PILL[c.status]}>{c.status}</Pill>
              </span>
              <p className="mt-0.5 mb-0 text-[13px] text-ink-mute">{c.what}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              {c.status === 'Not connected' ? (
                <button type="button" onClick={c.id === 'sheet' ? onOpenSync : undefined} className={BTN_DARK}>Connect</button>
              ) : (
                <>
                  {c.id === 'meta' || c.id === 'sheet' ? <button type="button" onClick={onOpenSync} className={BTN_LIGHT}>Open Sync Data</button> : null}
                  <button type="button" className={BTN_LIGHT}>Reconnect</button>
                  <button type="button" className="min-h-10 rounded-[10px] px-3 text-[13px] font-medium text-bad">Disconnect</button>
                </>
              )}
            </div>
          </div>
          {c.details.length ? (
            <dl className="m-0 grid gap-x-6 border-t border-line-soft px-5 py-3.5 text-[13px] sm:grid-cols-[140px_minmax(0,1fr)]">
              {c.details.map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="py-1 text-ink-mute">{k}</dt>
                  <dd className="m-0 py-1 font-medium">{v}</dd>
                </div>
              ))}
            </dl>
          ) : null}
          {c.id === 'meta' ? (
            <Row label="How often to pull new leads" hint="More often means faster first replies">
              <select aria-label="Sync frequency" value={freq} onChange={(e) => setFreq(e.target.value)} className={`${SELECT} w-[172px]`}>
                {['Every 15 minutes', 'Every 30 minutes', 'Every hour', 'Every 3 hours'].map((o) => <option key={o}>{o}</option>)}
              </select>
            </Row>
          ) : null}
        </Card>
      ))}
      <p className="m-0 text-xs text-ink-mute">
        Only owners can connect or disconnect accounts. Disconnecting stops new data coming in. Nothing already in the CRM is deleted.
      </p>
    </div>
  )
}

/** Settings → Automatic follow-ups: tasks the CRM makes when a lead's stage changes. Every rule starts off. */
export function AutoFollowUps() {
  useCrm()
  const [toast, setToast] = useState<string | null>(null)
  const auto = DOC.settings.auto
  const rules = AUTO_RULES.flatMap((g) => g.rules)
  const on = rules.filter((r) => auto[r.id] === true).length
  return (
    <Card className="flex flex-col gap-1">
      <div className="pb-2">
        <h2 className="m-0 text-base font-semibold">Automatic follow-ups</h2>
        <p className="mt-0.5 mb-0 text-[13px] text-ink-mute">
          Tasks the CRM makes when a lead's stage changes · {on} of {rules.length} on. Each rule stays off until you switch it on.
        </p>
      </div>
      <div className="grid gap-x-8 border-t border-line-soft md:grid-cols-2">
        {AUTO_RULES.map((g) => (
          <section key={g.group} className="flex flex-col py-2">
            <h3 className="m-0 py-1.5 text-[11px] font-semibold tracking-[0.06em] text-ink-mute uppercase">{g.group}</h3>
            {g.rules.map((r) => {
              const isOn = auto[r.id] === true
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
                      const err = saveDoc([{ t: 'settings', patch: { auto: { [r.id]: !isOn } } }])
                      if (err) setToast(err)
                    }}
                    className="peer sr-only"
                  />
                  <span
                    aria-hidden="true"
                    className={`flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-plum/30 ${isOn ? 'bg-plum' : 'bg-[#D8D2CE]'}`}
                  >
                    <span className={`h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${isOn ? 'translate-x-4' : 'translate-x-0'}`} />
                  </span>
                </label>
              )
            })}
          </section>
        ))}
      </div>
      {toast ? <Toast text={toast} onDismiss={() => setToast(null)} /> : null}
    </Card>
  )
}
