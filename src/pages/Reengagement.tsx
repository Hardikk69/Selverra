import { useMemo, useState } from 'react'
import { CalendarPlus, Copy } from 'lucide-react'
import { Card, CardHead, MultiSelect, PageHead, Pill, Select, Toast } from '../components/ui'
import { fillTemplate, getActivity, getBatches, scheduleReengageBatch, useCrmStore } from '../data/crm'
import { useCrm } from '../data/db'
import { AI_LABELS, useScores } from '../data/score'
import { LEADS, TASKS, dayIso, scoreOf, waLink } from '../data/store'
import { COLLECTIONS, STAGES, TEMP_PILL, type Lead } from '../data/types'

const TEMPLATES = [
  {
    occasion: 'Gentle Check-in',
    text: 'Hi {name}, {rep} here from Selverra! Are you still exploring {collection} pieces? Happy to share fresh designs or updated gold-rate estimates.',
  },
  {
    occasion: 'Win-back',
    text: 'Hi {name}, it has been a while! We have added new {collection} designs since you last checked in. Would you like a quick look on WhatsApp, or a showroom slot this week?',
  },
  {
    occasion: 'Thank You · Past Buyers',
    text: 'Hi {name}, thank you for choosing Selverra! As a valued client you get early access to our new {collection} arrivals. Shall I share the lookbook?',
  },
  {
    occasion: 'Akshaya Tritiya',
    text: 'Hi {name}, Akshaya Tritiya is around the corner! We have reserved early-access slots and special making-charge privileges on our {collection} collection. Would you like to book a private viewing?',
  },
  {
    occasion: 'Diwali & Dhanteras',
    text: 'Hi {name}, wishing you a luminous festive season! Explore our new {collection} arrivals at Selverra this week. Happy to share a curated lookbook or reserve a showroom slot.',
  },
  {
    occasion: 'Bridal Season Preview',
    text: 'Hi {name}, our new Bridal & Polki showcase is now in-store. Since you explored {collection} earlier, would you like a private styling session with our senior consultant?',
  },
]

/** Quick audiences. Each sets the filters below; editing a filter after makes it "Custom". */
const PRESETS: { id: string; label: string; stages?: string; temps?: string; quiet?: number }[] = [
  { id: 'all', label: 'Everyone' },
  { id: 'quiet', label: 'Gone quiet 30d+', quiet: 30, stages: STAGES.filter((s) => s !== 'Purchased' && s !== 'Not interested').join(',') },
  { id: 'noreply', label: 'No reply', stages: 'No reply' },
  { id: 'cold', label: 'Cold', temps: 'Cold' },
  { id: 'future', label: 'Future contact', stages: 'Future contact' },
  { id: 'buyers', label: 'Past buyers', stages: 'Purchased' },
  { id: 'lost', label: 'Lost', stages: 'Not interested' },
]

const QUIET = { Any: 0, '7+ days': 7, '30+ days': 30, '60+ days': 60, '90+ days': 90 } as const
type QuietKey = keyof typeof QUIET
const quietKey = (n = 0) => (Object.keys(QUIET) as QuietKey[]).find((k) => QUIET[k] === n) ?? 'Any'

const PAGE_SIZE = 30
const DAY = 86_400_000
const input = 'min-h-10 rounded-[10px] border border-[#DCD5D1] bg-surface px-3 text-[13px] text-ink'

export default function Reengagement() {
  useScores()
  useCrmStore()
  const v = useCrm()
  const batches = getBatches()

  const [preset, setPreset] = useState('all')
  const [stages, setStages] = useState('')
  const [temps, setTemps] = useState('')
  const [collections, setCollections] = useState('')
  const [aiFilter, setAiFilter] = useState('All')
  const [rep, setRep] = useState('All')
  const [quiet, setQuiet] = useState<QuietKey>('Any')
  const [skipBusy, setSkipBusy] = useState(true)
  const [skipFake, setSkipFake] = useState(true)
  const [excluded, setExcluded] = useState<Set<string>>(new Set())

  const [tplIdx, setTplIdx] = useState(0)
  const [message, setMessage] = useState(TEMPLATES[0].text)
  const [batchName, setBatchName] = useState(`${TEMPLATES[0].occasion} Outreach`)
  const [date, setDate] = useState(() => dayIso(1))
  const [spread, setSpread] = useState(1)
  const [page, setPage] = useState(1)
  const [toast, setToast] = useState<string | null>(null)

  /** Filter edits: drop back to page 1 and mark the audience as hand-built. */
  const edit = <T,>(set: (x: T) => void) => (x: T) => {
    set(x)
    setPreset('custom')
    setPage(1)
  }
  const applyPreset = (id: string) => {
    const p = PRESETS.find((x) => x.id === id)!
    setPreset(id)
    setStages(p.stages ?? '')
    setTemps(p.temps ?? '')
    setCollections('')
    setAiFilter('All')
    setRep('All')
    setQuiet(quietKey(p.quiet))
    setExcluded(new Set())
    setPage(1)
  }

  // Last time anyone touched each lead: newest activity, else when it arrived.
  const lastTouch = useMemo(() => {
    const m = new Map<string, number>()
    for (const l of LEADS) m.set(l.id, Date.parse(l.created) || 0)
    for (const a of getActivity()) {
      const t = Date.parse(a.at)
      if (a.leadId && t > (m.get(a.leadId) ?? 0)) m.set(a.leadId, t)
    }
    return m
  }, [v])

  const busy = useMemo(() => new Set(TASKS.filter((t) => !t.done && t.leadId).map((t) => t.leadId!)), [v])
  const reps = useMemo(() => ['All', ...new Set(LEADS.map((l) => l.rep || 'Unassigned'))].sort(), [v])

  const segment = useMemo(() => {
    const st = stages ? stages.split(',') : null
    const tp = temps ? temps.split(',') : null
    const co = collections ? collections.split(',') : null
    const cutoff = Date.now() - QUIET[quiet] * DAY
    return LEADS.filter((l) => {
      const sc = scoreOf(l)
      return (
        !!l.phone &&
        (!st || st.includes(l.stage)) &&
        (!tp || tp.includes(l.status)) &&
        (!co || co.includes(l.collection)) &&
        (aiFilter === 'All' || sc?.label === aiFilter) &&
        (rep === 'All' || (l.rep || 'Unassigned') === rep) &&
        (!QUIET[quiet] || (lastTouch.get(l.id) ?? 0) <= cutoff) &&
        !(skipBusy && busy.has(l.id)) &&
        !(skipFake && sc?.label === 'Not genuine')
      )
    })
  }, [v, stages, temps, collections, aiFilter, rep, quiet, skipBusy, skipFake, lastTouch, busy])

  const targets = useMemo(() => segment.filter((l) => !excluded.has(l.id)), [segment, excluded])

  const totalPages = Math.max(1, Math.ceil(segment.length / PAGE_SIZE))
  const safePage = Math.min(page, totalPages)
  const visible = segment.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)
  const pageAllOn = visible.length > 0 && visible.every((l) => !excluded.has(l.id))

  const toggle = (ids: string[], on: boolean) =>
    setExcluded((prev) => {
      const next = new Set(prev)
      for (const id of ids) on ? next.delete(id) : next.add(id)
      return next
    })

  const perDay = Math.ceil(targets.length / Math.max(1, spread))
  const sample = targets[0] ?? segment[0]

  const launch = () => {
    if (!targets.length || !message.trim()) return
    const occasion = TEMPLATES[tplIdx].occasion
    const batch = scheduleReengageBatch(batchName.trim() || occasion, occasion, message, targets.map((l) => l.id), date, spread)
    setExcluded(new Set())
    setToast(
      spread > 1
        ? `Scheduled ${batch.count} message tasks over ${spread} days from ${date}.`
        : `Scheduled ${batch.count} message tasks for ${date}.`,
    )
  }

  const copyBroadcast = () => {
    const lines = targets.map((l) => `${l.name} (${l.phone}): ${fillTemplate(message, l)}`)
    navigator.clipboard.writeText(lines.join('\n\n')).then(
      () => setToast(`Copied personalised messages for ${targets.length} leads.`),
      () => setToast('Could not copy messages.'),
    )
  }

  const ago = (l: Lead) => {
    const t = lastTouch.get(l.id)
    if (!t) return '—'
    const d = Math.floor((Date.now() - t) / DAY)
    return d <= 0 ? 'Today' : d === 1 ? '1 day ago' : `${d} days ago`
  }

  return (
    <>
      <PageHead title="Re-engagement" sub="Pick an audience, write one message, and every lead's rep gets a personalised follow-up task" />

      <div role="group" aria-label="Audience" className="mb-4 flex flex-wrap gap-2">
        {PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            aria-pressed={preset === p.id}
            onClick={() => applyPreset(p.id)}
            className={`min-h-9 cursor-pointer rounded-full border px-3.5 text-[13px] font-semibold ${
              preset === p.id ? 'border-rail bg-rail text-white' : 'border-line bg-surface text-ink-soft'
            }`}
          >
            {p.label}
          </button>
        ))}
        {preset === 'custom' ? <Pill tone="self-center bg-chip text-ink-soft">Custom</Pill> : null}
      </div>

      <section className="grid gap-4 lg:grid-cols-[1.3fr_1fr]">
        <Card className="flex min-w-0 flex-col gap-3">
          <CardHead
            title="1. Audience"
            aside={
              <>
                <b className="text-ink">{targets.length}</b> of {LEADS.length} leads
                {excluded.size ? ` · ${excluded.size} unticked` : ''}
              </>
            }
          />
          <div className="grid gap-3 sm:grid-cols-3">
            <MultiSelect label="Stage" wide value={stages} options={[...STAGES]} onChange={edit(setStages)} />
            <MultiSelect label="Temperature" wide value={temps} options={['Hot', 'Warm', 'Cold']} onChange={edit(setTemps)} />
            <MultiSelect label="Collection" wide value={collections} options={[...COLLECTIONS]} onChange={edit(setCollections)} />
            <Select label="No contact for" wide value={quiet} options={Object.keys(QUIET)} onChange={edit((x: string) => setQuiet(x as QuietKey))} />
            <Select label="Salesperson" wide value={rep} options={reps} onChange={edit(setRep)} />
            <Select label="AI genuineness" wide value={aiFilter} options={['All', ...AI_LABELS]} onChange={edit(setAiFilter)} />
          </div>
          <div className="flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-ink-soft">
            <label className="flex cursor-pointer items-center gap-2">
              <input type="checkbox" checked={skipBusy} onChange={(e) => edit(setSkipBusy)(e.target.checked)} className="h-4 w-4 accent-rail" />
              Skip leads with an open task
            </label>
            <label className="flex cursor-pointer items-center gap-2">
              <input type="checkbox" checked={skipFake} onChange={(e) => edit(setSkipFake)(e.target.checked)} className="h-4 w-4 accent-rail" />
              Skip AI "Not genuine"
            </label>
          </div>

          <div className="overflow-x-auto rounded-xl border border-line-soft">
            <table className="w-full border-collapse text-[13px]">
              <thead>
                <tr className="bg-[#FAF8F7] text-left text-ink-mute">
                  <th className="w-8 px-3 py-2">
                    <input
                      type="checkbox"
                      aria-label="Include every lead on this page"
                      checked={pageAllOn}
                      onChange={(e) => toggle(visible.map((l) => l.id), e.target.checked)}
                      className="h-4 w-4 accent-rail"
                    />
                  </th>
                  <th className="px-3 py-2 font-medium">Lead</th>
                  <th className="px-3 py-2 font-medium">Stage</th>
                  <th className="px-3 py-2 font-medium">Last contact</th>
                  <th className="px-3 py-2 font-medium">Rep</th>
                  <th className="px-3 py-2 font-medium">Temp</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((l) => {
                  const on = !excluded.has(l.id)
                  return (
                    <tr key={l.id} className={`border-t border-line-soft ${on ? '' : 'opacity-50'}`}>
                      <td className="px-3 py-2">
                        <input type="checkbox" aria-label={`Include ${l.name}`} checked={on} onChange={(e) => toggle([l.id], e.target.checked)} className="h-4 w-4 accent-rail" />
                      </td>
                      <td className="px-3 py-2 font-medium text-ink">
                        {l.name}
                        <span className="block text-xs font-normal text-ink-mute">
                          {l.phone} · {l.collection}
                          <a href={waLink(l.phone, fillTemplate(message, l))} target="_blank" rel="noreferrer" className="ml-1.5 font-semibold text-plum">
                            WhatsApp
                          </a>
                        </span>
                      </td>
                      <td className="px-3 py-2 text-ink-soft">{l.stage}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-ink-soft">{ago(l)}</td>
                      <td className="px-3 py-2 text-ink-soft">{l.rep || 'Unassigned'}</td>
                      <td className="px-3 py-2">
                        <Pill tone={TEMP_PILL[l.status]}>{l.status}</Pill>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            {segment.length === 0 ? <p className="m-0 py-6 text-center text-xs text-ink-mute">No leads match this audience.</p> : null}
          </div>

          {totalPages > 1 ? (
            <div className="flex items-center justify-between text-xs text-ink-mute">
              <span>
                Page {safePage} of {totalPages}
              </span>
              <div className="flex gap-2">
                {[
                  ['Prev', safePage - 1, safePage <= 1],
                  ['Next', safePage + 1, safePage >= totalPages],
                ].map(([label, to, off]) => (
                  <button
                    key={label as string}
                    type="button"
                    disabled={off as boolean}
                    onClick={() => setPage(to as number)}
                    className="min-h-8 cursor-pointer rounded-lg border border-line bg-surface px-2.5 font-semibold text-ink-soft disabled:opacity-50"
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </Card>

        <div className="flex min-w-0 flex-col gap-4">
          <Card className="flex flex-col gap-3">
            <CardHead title="2. Message & schedule" />
            <Select
              label="Template"
              wide
              value={TEMPLATES[tplIdx].occasion}
              options={TEMPLATES.map((t) => t.occasion)}
              onChange={(occ) => {
                const i = TEMPLATES.findIndex((t) => t.occasion === occ)
                setTplIdx(i)
                setMessage(TEMPLATES[i].text)
                setBatchName(`${occ} Outreach`)
              }}
            />
            <label className="flex flex-col gap-1 text-xs font-medium text-ink-mute">
              Message · use {'{name}'}, {'{collection}'}, {'{rep}'}
              <textarea rows={5} value={message} onChange={(e) => setMessage(e.target.value)} className="resize-y rounded-[10px] border border-[#DCD5D1] bg-surface p-2.5 text-[13px] text-ink" />
            </label>
            {sample ? (
              <div className="rounded-[10px] bg-[#DDF3F1] p-3 text-[13px] text-[#0F5F58]">
                <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wide opacity-70">Preview · {sample.name}</span>
                {fillTemplate(message, sample)}
              </div>
            ) : null}
            <label className="flex flex-col gap-1 text-xs font-medium text-ink-mute">
              Batch name
              <input value={batchName} onChange={(e) => setBatchName(e.target.value)} className={input} />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1 text-xs font-medium text-ink-mute">
                Start on
                <input type="date" min={dayIso()} value={date} onChange={(e) => setDate(e.target.value || dayIso(1))} className={input} />
              </label>
              <label className="flex flex-col gap-1 text-xs font-medium text-ink-mute">
                Spread over (days)
                <input type="number" min={1} max={60} value={spread} onChange={(e) => setSpread(Math.min(60, Math.max(1, Number(e.target.value) || 1)))} className={input} />
              </label>
            </div>
            {targets.length ? (
              <p className="m-0 text-xs text-ink-mute">
                About {perDay} task{perDay === 1 ? '' : 's'} a day, given to each lead's own salesperson.
              </p>
            ) : null}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={!targets.length || !message.trim()}
                onClick={launch}
                className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-[10px] border-0 bg-rail px-4 text-[13px] font-semibold text-white disabled:opacity-50"
              >
                <CalendarPlus size={15} />
                Schedule {targets.length} tasks
              </button>
              <button
                type="button"
                disabled={!targets.length}
                onClick={copyBroadcast}
                className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-[10px] border border-line bg-surface px-3.5 text-[13px] font-semibold text-ink disabled:opacity-50"
              >
                <Copy size={15} />
                Copy messages
              </button>
            </div>
          </Card>

          <Card className="flex flex-col gap-2">
            <CardHead title="Past batches" aside={`${batches.length} total`} />
            {batches.length === 0 ? (
              <p className="m-0 text-xs text-ink-mute">No re-engagement batches yet.</p>
            ) : (
              batches.slice(0, 6).map((b) => (
                <div key={b.id} className="flex items-center justify-between gap-3 border-t border-line-soft py-2 text-xs">
                  <div className="min-w-0">
                    <span className="font-semibold text-ink">{b.name}</span>
                    <span className="block truncate text-ink-mute" title={b.template}>
                      {new Date(b.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} · {b.occasion}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setMessage(b.template)
                        setBatchName(`${b.name} (again)`)
                      }}
                      className="cursor-pointer border-0 bg-transparent p-0 text-xs font-semibold text-plum underline"
                    >
                      Reuse
                    </button>
                    <Pill tone="bg-chip text-ink-soft">{b.count} leads</Pill>
                  </div>
                </div>
              ))
            )}
          </Card>
        </div>
      </section>

      {toast ? <Toast text={toast} onDismiss={() => setToast(null)} /> : null}
    </>
  )
}
