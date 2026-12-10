// Export, import and add-lead: the dialogs behind the Leads page buttons, and the import panel on Sync Data.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Download } from 'lucide-react'
import { collectionIn } from '../data/meta'
import {
  EXPORT_COLUMNS,
  LEADS,
  NO_FILTERS,
  SALESPEOPLE,
  managers,
  leadBase,
  leadLink,
  leadRow,
  matchesFilters,
  phoneKey,
  saveAddedLeads,
  type LeadFilters,
} from '../data/store'
import { COLLECTIONS, SOURCES, STAGES, type Lead } from '../data/types'
import { download, readSheet, type Rows } from '../lib/sheet'
import { AI_LABELS } from '../data/score'
import { MultiSelect, Select } from './ui'
import { SESSION } from '../data/auth'
import { fieldError } from '../data/db'

const PRIMARY =
  'min-h-10 cursor-pointer rounded-[10px] border-0 bg-rail px-4 text-[13px] font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50'
const SECONDARY =
  'min-h-10 cursor-pointer rounded-[10px] border border-[#DCD5D1] bg-surface px-3.5 text-[13px] font-semibold text-ink-soft'
const STEP = 'm-0 text-xs font-semibold uppercase tracking-wide text-ink-mute'
const INPUT = 'min-h-10 w-full rounded-[10px] border border-[#DCD5D1] bg-surface px-2.5 text-[13px] text-ink'

/** A native modal dialog: Esc and the close button both call onClose. Render it only while open. */
export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => ref.current?.showModal(), [])
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      className="m-auto max-h-[calc(100vh-48px)] w-[min(680px,calc(100vw-32px))] rounded-2xl border-0 bg-surface p-0 text-ink shadow-xl backdrop:bg-black/40"
    >
      <div className="flex flex-col gap-4 p-5">
        <header className="flex items-center justify-between gap-3">
          <h2 className="m-0 text-[17px] font-bold">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="min-h-9 min-w-9 cursor-pointer rounded-lg border-0 bg-transparent text-xl text-ink-mute">
            ×
          </button>
        </header>
        {children}
      </div>
    </dialog>
  )
}

const FORMATS = [
  { id: 'xlsx', label: 'Excel (.xlsx)', note: 'Excel, Google Sheets, Numbers. Phones stay as typed.' },
  { id: 'csv', label: 'CSV', note: 'Plain text for any tool.' },
] as const

const DATES = ['All time', 'Today', 'This week', 'This month', 'Custom range']
const uniq = (xs: string[]) => [...new Set(xs)].filter((x) => x && x !== '—').sort((a, b) => a.localeCompare(b))

/** Narrow these leads with the Leads filters, pick a file format, and download. */
export function ExportDialog({
  leads,
  init,
  what,
  onClose,
  onDone,
}: {
  /** The leads to choose from: every lead, or the ones picked in the table. */
  leads: Lead[]
  /** The filters to start with, e.g. the ones set on the Leads page. */
  init: LeadFilters
  /** What the leads are, e.g. "all leads" or "the 4 leads you selected". */
  what: string
  onClose: () => void
  onDone: (message: string) => void
}) {
  const [format, setFormat] = useState<'xlsx' | 'csv'>('xlsx')
  const [f, setF] = useState(init)
  const set = (k: keyof LeadFilters) => (v: string) =>
    // A new campaign makes the chosen ad set meaningless.
    setF((p) => ({ ...p, [k]: v, ...(k === 'campaign' ? { adset: 'All' } : {}) }))
  const picked = leads.filter((l) => matchesFilters(l, f))
  const dirty = (Object.keys(f) as (keyof LeadFilters)[]).some((k) => f[k] !== NO_FILTERS[k])
  const opts = (xs: string[], keep: string) => ['All', ...uniq(xs.includes(keep) || keep === 'All' ? xs : [...xs, keep])]

  const save = () => {
    download([EXPORT_COLUMNS, ...picked.map((l) => leadRow(l))], `leads-${new Date().toISOString().slice(0, 10)}`, format)
    onDone(`Downloaded ${picked.length} leads as ${format === 'csv' ? 'CSV' : 'Excel'}.`)
  }
  const day = (k: 'from' | 'to', label: string) => (
    <label className="flex flex-col gap-1 text-xs font-medium text-ink-mute">
      {label}
      <input type="date" value={f[k]} onChange={(e) => set(k)(e.target.value)} className={INPUT} />
    </label>
  )

  return (
    <Modal title="Export leads" onClose={onClose}>
      <section className="flex flex-col gap-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className={STEP}>1. Which leads</h3>
          {dirty ? (
            <button type="button" onClick={() => setF(NO_FILTERS)} className="cursor-pointer border-0 bg-transparent p-0 text-xs font-semibold text-plum underline">
              Clear filters
            </button>
          ) : null}
        </div>
        <div className="grid gap-x-3 gap-y-3 sm:grid-cols-3">
          <Select label="Date" value={f.date} options={DATES} wide onChange={set('date')} />
          {f.date === 'Custom range' ? (
            <>
              {day('from', 'From')}
              {day('to', 'To')}
            </>
          ) : null}
          <Select label="Campaign" value={f.campaign} options={opts(leads.map((l) => l.campaign), f.campaign)} wide onChange={set('campaign')} />
          <Select
            label="Ad set"
            value={f.adset}
            options={opts(leads.filter((l) => f.campaign === 'All' || l.campaign === f.campaign).map((l) => l.adset), f.adset)}
            wide
            onChange={set('adset')}
          />
          <Select label="Collection" value={f.collection} options={['All', ...COLLECTIONS]} wide onChange={set('collection')} />
          <Select label="Source" value={f.source} options={['All', ...SOURCES]} wide onChange={set('source')} />
          <Select label="Stage" value={f.stage} options={['All', ...STAGES]} wide onChange={set('stage')} />
          <Select label="Status" value={f.status} options={['All', 'Hot', 'Warm', 'Cold']} wide onChange={set('status')} />
          {SESSION.user!.role === 'owner' && managers().length ? (
            <Select label="Manager" value={f.manager} options={['All', ...managers()]} wide onChange={set('manager')} />
          ) : null}
          <Select label="Salesperson" value={f.rep} options={['All', 'Unassigned', ...SALESPEOPLE]} wide onChange={set('rep')} />
          <MultiSelect label="AI genuineness" value={f.ai} options={AI_LABELS} wide onChange={set('ai')} />
        </div>
        <p aria-live="polite" className="m-0 rounded-[10px] bg-well px-3 py-2 text-[13px] text-ink-soft">
          <strong className="font-semibold text-ink">{picked.length}</strong> match, out of {what === 'all leads' ? `all ${leads.length} leads` : what}.
        </p>
      </section>

      <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
        <legend className={`${STEP} mb-2 p-0`}>2. File format</legend>
        <div className="grid gap-2.5 sm:grid-cols-2">
          {FORMATS.map((o) => (
            <label key={o.id} className={`flex cursor-pointer items-start gap-2.5 rounded-[10px] border p-3 ${format === o.id ? 'border-plum bg-well/60' : 'border-line'}`}>
              <input type="radio" name="export-format" checked={format === o.id} onChange={() => setFormat(o.id)} className="mt-0.5 h-4 w-4 cursor-pointer accent-plum" />
              <span>
                <span className="block text-[13px] font-semibold">{o.label}</span>
                <span className="block text-xs text-ink-mute">{o.note}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-line-soft pt-4">
        <p className="m-0 max-w-[300px] text-xs text-ink-mute">Every column: contact, campaign, stage, form answers and messages.</p>
        <span className="ml-auto flex gap-2.5">
          <button type="button" className={SECONDARY} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={PRIMARY} disabled={!picked.length} onClick={save}>
            Download {picked.length} leads
          </button>
        </span>
      </footer>
    </Modal>
  )
}

const newId = (i = 0) => `crm-${Date.now().toString(36)}-${i}`

// ---- Import ----

const FIELDS = ['Full name', 'Phone', 'Email', 'Instagram / Meta name', 'Collection', 'Campaign', 'Source', 'Stage', 'Status', 'Salesperson', 'Note', 'Skip this column'] as const
type Field = (typeof FIELDS)[number]
/** The import template: every heading the import reads, with one example row to copy. */
const TEMPLATE = [
  FIELDS.filter((f) => f !== 'Skip this column'),
  ['Priya Shah', '+91 98250 12345', 'priya@example.com', '@priya.shah', 'Bridal', 'Diwali 2026', 'Walk-in & phone', 'New lead', 'Warm', '', 'Wants a choker for her wedding in March'],
]

/** The CRM field a column heading most likely means. */
export function guess(h: string): Field {
  const s = h.toLowerCase()
  if (/meta|insta|handle|user ?name/.test(s)) return 'Instagram / Meta name'
  if (/name/.test(s)) return 'Full name'
  if (/phone|mobile|whatsapp|contact|number/.test(s)) return 'Phone'
  if (/mail/.test(s)) return 'Email'
  if (/collection|product|interest/.test(s)) return 'Collection'
  if (/campaign/.test(s)) return 'Campaign'
  if (/source|channel/.test(s)) return 'Source'
  if (/stage/.test(s)) return 'Stage'
  if (/status|temperature/.test(s)) return 'Status'
  if (/sales|rep\b|assign|owner/.test(s)) return 'Salesperson'
  if (/note|remark|comment|message|answer/.test(s)) return 'Note'
  return 'Skip this column'
}

const ASSIGN = ['Leave unassigned', 'Share equally in Sales team', ...SALESPEOPLE]
const DUPES = ['Skip that row', 'Update the existing lead', 'Add anyway as a new lead']

/** Upload a CSV or Excel file, match its columns to CRM fields, and add the leads. */
export function ImportLeads({ onDone }: { onDone: (message: string) => void }) {
  const [file, setFile] = useState<{ name: string; rows: Rows } | null>(null)
  const [error, setError] = useState('')
  const [over, setOver] = useState(false)
  const [map, setMap] = useState<Field[]>([])
  const [opt, setOpt] = useState({ source: 'Imported / added by hand', campaign: 'No campaign', assign: ASSIGN[0], dupes: DUPES[0] })
  const setO = (k: keyof typeof opt) => (v: string) => setOpt((p) => ({ ...p, [k]: v }))

  const choose = async (f?: File) => {
    setError('')
    setFile(null)
    if (!f) return
    try {
      const rows = await readSheet(f)
      if (rows.length < 2) throw new Error('The file needs a heading row and at least one lead.')
      setFile({ name: f.name, rows })
      setMap(rows[0].map(guess))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not read this file.')
    }
  }

  const head = file?.rows[0] ?? []
  const body = file?.rows.slice(1) ?? []
  const named = map.includes('Full name') || map.includes('Phone')

  const run = () => {
    const byPhone = new Map(LEADS.filter((l) => phoneKey(l.phone).length >= 7).map((l) => [phoneKey(l.phone), l]))
    const out: Lead[] = []
    let added = 0
    let updated = 0
    let dupes = 0
    let blank = 0
    let invalid = 0
    body.forEach((row, i) => {
      // Several columns can feed one field: First name + Last name, two note columns.
      const get = (f: Field) =>
        map
          .map((m, x) => (m === f ? (row[x] ?? '').trim() : ''))
          .filter(Boolean)
          .join(f === 'Note' ? '\n' : ' ')
      const name = get('Full name')
      const phone = get('Phone')
      if (!name && !phone) return void blank++
      if (fieldError('phone', phone) || fieldError('email', get('Email'))) return void invalid++
      const stage = STAGES.find((s) => s.toLowerCase() === get('Stage').toLowerCase())
      const status = (['Hot', 'Warm', 'Cold'] as const).find((s) => s.toLowerCase() === get('Status').toLowerCase())
      const rep =
        get('Salesperson') ||
        (opt.assign === 'Leave unassigned'
          ? 'Unassigned'
          : opt.assign === 'Share equally in Sales team'
            ? (SALESPEOPLE[i % SALESPEOPLE.length] ?? 'Unassigned')
            : opt.assign)
      const fields = {
        name: name || phone,
        metaName: get('Instagram / Meta name'),
        phone: phone || 'No phone',
        email: get('Email'),
        source: SOURCES.find((s) => s.toLowerCase() === get('Source').toLowerCase()) ?? opt.source,
        campaign: get('Campaign') || opt.campaign,
        collection: collectionIn(get('Collection')),
        rep,
        ...(stage ? { stage } : {}),
        ...(status ? { status } : {}),
      }
      const note = get('Note')
      const had = phone ? byPhone.get(phoneKey(phone)) : undefined
      if (had && opt.dupes !== DUPES[2]) {
        if (opt.dupes === DUPES[0]) return void dupes++
        // Update: fill in what the file has, keep the rest.
        const filled = Object.fromEntries(Object.entries(fields).filter(([k, v]) => v && v !== '—' && v !== 'No phone' && !(k === 'rep' && !get('Salesperson'))))
        const merged: Lead = { ...had, ...filled, answers: note ? [...had.answers, ['Note', note]] : had.answers }
        out.push(merged)
        byPhone.set(phoneKey(phone), merged)
        return void updated++
      }
      const lead: Lead = {
        ...leadBase(new Date().toISOString()),
        id: newId(i),
        adset: '—',
        answers: [['Imported from', file!.name], ...(note ? [['Note', note] as [string, string]] : [])],
        thread: [],
        ...fields,
      }
      out.push(lead)
      if (phone) byPhone.set(phoneKey(phone), lead)
      added++
    })
    const error = saveAddedLeads(out)
    if (error) return onDone(`Import failed: ${error}`)
    const skipped = [
      dupes && `${dupes} already in the CRM`,
      blank && `${blank} without a name or phone`,
      invalid && `${invalid} with an invalid phone or email`,
    ].filter(Boolean)
    onDone(`Imported ${added} leads${updated ? `, updated ${updated}` : ''}${skipped.length ? `. Skipped ${skipped.join(' and ')}` : ''}.`)
    setFile(null)
  }

  return (
    <div className="flex flex-col gap-5">
      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className={STEP}>1. File</h3>
          <button
            type="button"
            onClick={() => download(TEMPLATE, 'selverra-leads-template', 'xlsx')}
            title="Download a template sheet with the expected column headings"
            className="flex items-center gap-1 rounded text-xs font-semibold text-plum hover:underline focus-visible:outline-2 focus-visible:outline-plum"
          >
            <Download size={14} />
            Download template
          </button>
        </div>
        <label
          onDragOver={(e) => (e.preventDefault(), setOver(true))}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => (e.preventDefault(), setOver(false), void choose(e.dataTransfer.files[0]))}
          className={`flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-xl border border-dashed px-4 py-3.5 focus-within:outline-2 focus-within:outline-plum ${
            over ? 'border-plum bg-well' : 'border-[#DCD5D1] bg-well/60 hover:bg-well'
          }`}
        >
          <input
            type="file"
            accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            onChange={(e) => (void choose(e.target.files?.[0]), (e.target.value = ''))}
            className="sr-only"
          />
          <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-surface text-lg text-plum">
            ↑
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="truncate text-[13px] font-semibold text-ink">{file ? file.name : 'Choose a file or drop it here'}</span>
            <span className="text-xs text-ink-mute">
              {file ? `${body.length} rows found` : 'Excel (.xlsx) or CSV. The first row must be the column headings.'}
            </span>
          </span>
          <span className={`${SECONDARY} hidden shrink-0 items-center sm:flex`}>{file ? 'Change file' : 'Browse'}</span>
        </label>
        {error ? (
          <p role="alert" className="m-0 text-xs font-semibold text-bad">
            {error}
          </p>
        ) : null}
      </section>

      {file ? (
        <section className="flex flex-col gap-2">
        <h3 className={STEP}>2. Match columns</h3>
        <div className="max-h-[260px] overflow-auto">
          <table className="w-full min-w-[320px] border-collapse text-[13px]">
            <thead>
              <tr className="bg-well text-left text-ink-mute">
                <th scope="col" className="rounded-l-lg px-3 py-2 font-medium">Column in your file</th>
                <th scope="col" className="px-3 py-2 font-medium">First value</th>
                <th scope="col" className="rounded-r-lg px-3 py-2 font-medium">Goes into CRM field</th>
              </tr>
            </thead>
            <tbody>
              {head.map((h, x) => (
                <tr key={x} className="border-t border-line-soft">
                  <td className="px-3 py-2 font-medium text-plum">{h || `Column ${x + 1}`}</td>
                  <td className="max-w-[160px] truncate px-3 py-2 text-ink-soft">{body[0]?.[x]}</td>
                  <td className="px-3 py-2">
                    <label>
                      <span className="sr-only">CRM field for {h}</span>
                      <select value={map[x]} onChange={(e) => setMap((m) => m.map((v, i) => (i === x ? (e.target.value as Field) : v)))} className={INPUT}>
                        {FIELDS.map((o) => (
                          <option key={o}>{o}</option>
                        ))}
                      </select>
                    </label>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </section>
      ) : null}

      <section className="flex flex-col gap-2">
        <h3 className={STEP}>{file ? '3' : '2'}. Settings</h3>
        <div className="grid gap-x-4 gap-y-3 sm:grid-cols-2">
          <Select label="Assign to" value={opt.assign} options={ASSIGN} wide onChange={setO('assign')} />
          <Select label="If the phone is already in the CRM" value={opt.dupes} options={DUPES} wide onChange={setO('dupes')} />
        </div>
        <p className="m-0 text-xs text-ink-mute">The salesperson is used only for rows where the file leaves it blank.</p>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line-soft pt-4">
        <p className="m-0 max-w-[380px] text-xs text-ink-mute">
          {file && !named ? 'Match a column to Full name or Phone to import.' : 'Imported leads are saved for the whole team.'}
        </p>
        <button type="button" disabled={!file || !named} onClick={run} className={`${PRIMARY} ml-auto`}>
          Import {file ? `${body.length} ` : ''}leads
        </button>
      </div>
    </div>
  )
}

export function ImportDialog({ onClose, onDone }: { onClose: () => void; onDone: (message: string) => void }) {
  return (
    <Modal title="Import leads" onClose={onClose}>
      <ImportLeads onDone={onDone} />
    </Modal>
  )
}

// ---- Add one lead ----

export function AddLeadDialog({ onClose, onAdded }: { onClose: () => void; onAdded: (lead: Lead) => void }) {
  const [v, setV] = useState({ name: '', phone: '', email: '', metaName: '', source: 'Walk-in & phone', collection: '—', rep: 'Unassigned', note: '' })
  const set = (k: keyof typeof v) => (x: string) => setV((p) => ({ ...p, [k]: x }))
  const dupe = phoneKey(v.phone).length >= 7 ? LEADS.find((l) => phoneKey(l.phone) === phoneKey(v.phone)) : undefined
  const ok = v.name.trim() && (v.phone.trim() || v.email.trim())
  const [err, setErr] = useState('')
  const [added, setAdded] = useState<Lead | null>(null)
  const [copied, setCopied] = useState(false)

  if (added) {
    // The server numbers the lead after the save; the link switches to SLN-… once it is back.
    const saved = LEADS.find((l) => l.id === added.id) ?? added
    // Like a new account's login: the filled-in details, ready to send on WhatsApp.
    const msg = [
      '*New lead*',
      '',
      ...([
        ['Name', v.name.trim()],
        ['Instagram / Meta', v.metaName.trim()],
        ['Phone', v.phone.trim()],
        ['Email', v.email.trim()],
        ['Source', v.source],
        ['Collection', v.collection === '—' ? '' : v.collection],
        ['Salesperson', v.rep],
        ['Note', v.note.trim()],
        ['Added by', SESSION.user!.name],
      ] as const)
        .filter(([, x]) => x)
        .map(([k, x]) => `${k}: ${x}`),
      '',
      `CRM: ${location.origin}`,
      `Lead: ${leadLink(saved)}`,
    ].join('\n')
    const done = () => onAdded(added)
    return (
      <Modal title="Lead added: share it" onClose={done}>
        <p className="m-0 text-[13px] text-ink-soft">Send these details on WhatsApp or copy them.</p>
        <pre className="m-0 rounded-xl bg-well p-4 font-mono text-[13px] whitespace-pre-wrap text-ink">{msg}</pre>
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className={SECONDARY} onClick={done}>
            Open lead
          </button>
          <button type="button" className={SECONDARY} onClick={() => navigator.clipboard.writeText(msg).then(() => setCopied(true))}>
            {copied ? 'Copied' : 'Copy details'}
          </button>
          <a href={`https://wa.me/?text=${encodeURIComponent(msg)}`} target="_blank" rel="noreferrer" className={`${PRIMARY} inline-flex items-center no-underline`}>
            Share on WhatsApp
          </a>
        </div>
      </Modal>
    )
  }

  const save = () => {
    const bad = fieldError('phone', v.phone) ?? fieldError('email', v.email)
    if (bad) return setErr(bad)
    const lead: Lead = {
      ...leadBase(new Date().toISOString()),
      id: newId(),
      name: v.name.trim(),
      metaName: v.metaName.trim(),
      phone: v.phone.trim() || 'No phone',
      email: v.email.trim(),
      source: v.source,
      campaign: 'No campaign',
      adset: '—',
      collection: v.collection,
      rep: v.rep,
      answers: v.note.trim() ? [['Note', v.note.trim()]] : [],
      thread: [],
    }
    const error = saveAddedLeads([lead])
    if (error) return setErr(error)
    setAdded(lead)
  }

  const text = (k: 'name' | 'phone' | 'email' | 'metaName', label: string, type = 'text', hint = '') => (
    <label className="flex flex-col gap-1 text-xs font-medium text-ink-mute">
      <span>
        {label}
        {k === 'name' ? (
          <span aria-hidden className="text-bad">
            {' '}*
          </span>
        ) : null}
      </span>
      <input
        type={type}
        value={v[k]}
        required={k === 'name'}
        placeholder={hint}
        onChange={(e) => set(k)(e.target.value)}
        className={`${INPUT} placeholder:text-ink-mute/70`}
      />
    </label>
  )

  return (
    <Modal title="Add a lead" onClose={onClose}>
      <form
        className="flex flex-col gap-5"
        onSubmit={(e) => {
          e.preventDefault()
          if (ok) save()
        }}
      >
        <section className="flex flex-col gap-2">
          <h3 className={STEP}>1. Contact</h3>
          <div className="grid gap-x-4 gap-y-3 sm:grid-cols-2">
            {text('name', 'Full name', 'text', 'As the customer gave it')}
            {text('metaName', 'Instagram / Meta name', 'text', '@handle or profile name')}
            {text('phone', 'Phone', 'tel', '+91 98250 12345')}
            {text('email', 'Email', 'email', 'name@example.com')}
          </div>
          {dupe ? (
            <p role="status" className="m-0 rounded-[10px] bg-[#FFF4E0] px-3 py-2 text-xs text-[#7A4B00]">
              This phone already belongs to <strong>{dupe.name}</strong> ({dupe.source}). You can still add it as a new lead.
            </p>
          ) : (
            <p className="m-0 text-xs text-ink-mute">Add a phone or an email, so the team can reach them.</p>
          )}
        </section>

        <section className="flex flex-col gap-2">
          <h3 className={STEP}>2. Lead details</h3>
          <div className="grid gap-x-4 gap-y-3 sm:grid-cols-3">
            <Select label="Source" value={v.source} options={SOURCES} wide onChange={set('source')} />
            <Select label="Collection" value={v.collection} options={['—', ...COLLECTIONS]} wide onChange={set('collection')} />
            <Select label="Salesperson" value={v.rep} options={['Unassigned', ...SALESPEOPLE]} wide onChange={set('rep')} />
          </div>
          <label className="flex flex-col gap-1 text-xs font-medium text-ink-mute">
            Note
            <textarea
              value={v.note}
              onChange={(e) => set('note')(e.target.value)}
              rows={3}
              placeholder="What they asked about, when to call back…"
              className={`${INPUT} resize-y py-2 placeholder:text-ink-mute/70`}
            />
          </label>
        </section>

        {err ? (
          <p role="alert" className="m-0 text-sm text-bad">
            {err}
          </p>
        ) : null}
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-line-soft pt-4">
          <p className="m-0 max-w-[300px] text-xs text-ink-mute">Saved for the whole team.</p>
          <span className="ml-auto flex gap-2.5">
            <button type="button" className={SECONDARY} onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className={PRIMARY} disabled={!ok}>
              Add lead
            </button>
          </span>
        </footer>
      </form>
    </Modal>
  )
}
