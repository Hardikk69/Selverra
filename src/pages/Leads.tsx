import { useMemo, useReducer, useState } from 'react'
import type { Route } from '../components/Shell'
import {
  IconExport,
  IconImport,
  IconKanban,
  IconList,
  IconPlus,
  IconSearch,
  SourceLogo,
} from '../components/icons'
import { AddLeadDialog, ExportDialog, ImportDialog } from '../components/LeadIO'
import { AiBadge, Avatar, Card, MultiSelect, PageHead, Pill, Select, Toast } from '../components/ui'
import { AI_LABELS, SCORES, checkAll, scoreBusy, useScores } from '../data/score'
import { LEADS, NO_FILTERS, OPEN_LEAD, SALESPEOPLE, leadValues, matchesFilters, type LeadFilters } from '../data/store'
import {
  COLLECTIONS,
  SOURCES,
  avatar,
  STAGES,
  STAGE_COLOR,
  TEMP_PILL,
  type Lead,
  type Stage,
} from '../data/types'

const CAMPAIGN_NAMES = leadValues('campaign')
const AD_SETS = leadValues('adset')

/** The quick chips above the dropdowns. Each one is a saved slice of the filters. */
const QUICK: { id: string; label: string; set?: Partial<Filters> }[] = [
  { id: 'all', label: 'All leads' },
  { id: 'new', label: 'New leads', set: { stage: 'New lead' } },
  { id: 'unassigned', label: 'Unassigned', set: { rep: 'Unassigned' } },
  { id: 'hot', label: 'Hot leads', set: { status: 'Hot' } },
  { id: 'visits', label: 'Visits scheduled', set: { stage: 'Visit scheduled' } },
  { id: 'purchased', label: 'Purchased', set: { stage: 'Purchased' } },
  { id: 'future', label: 'Future contact', set: { stage: 'Future contact' } },
]

type Filters = LeadFilters
const EMPTY = NO_FILTERS

const searchHit = (l: Lead, needle: string) =>
  needle === '' ||
  l.name.toLowerCase().includes(needle) ||
  l.metaName.toLowerCase().includes(needle) ||
  l.phone.toLowerCase().includes(needle) ||
  l.source.toLowerCase().includes(needle)

/** A lead with the stage changes made in the CRM applied. */
const withMoves = (moved: Record<string, Stage>) => (l: Lead) => (moved[l.id] ? { ...l, stage: moved[l.id] } : l)

/** useState kept in sessionStorage, so filters survive opening a lead, switching views and reloading the tab. */
function useKept<T extends object>(key: string, init: T) {
  const [v, setV] = useState<T>(() => {
    try {
      const saved = sessionStorage.getItem(`leads.${key}`)
      return saved ? { ...init, ...JSON.parse(saved) } : init
    } catch {
      return init
    }
  })
  const set = (next: T | ((p: T) => T)) =>
    setV((p) => {
      const n = next instanceof Function ? next(p) : next
      sessionStorage.setItem(`leads.${key}`, JSON.stringify(n))
      return n
    })
  return [v, set] as const
}

function useFilters(moved: Record<string, Stage> = {}) {
  // Bumped after an import or add, since LEADS changes outside React.
  const [rev, refresh] = useReducer((n: number) => n + 1, 0)
  const [f, setF] = useKept<Filters>('filters', EMPTY)
  const [{ q, quick }, setSearch] = useKept('search', { q: '', quick: 'all' })
  // Scores arrive in the background: their version re-runs the filter.
  const scored = useScores()
  const setQ = (q: string) => setSearch((p) => ({ ...p, q }))
  const setQuick = (quick: string) => setSearch((p) => ({ ...p, quick }))
  const set = (k: keyof Filters) => (v: string) => setF((p) => ({ ...p, [k]: v }))

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase()
    const chip = QUICK.find((c) => c.id === quick)?.set
    return LEADS.map(withMoves(moved)).filter(
      (l) => searchHit(l, needle) && matchesFilters(l, f) && (!chip || matchesFilters(l, { ...NO_FILTERS, ...chip })),
    )
  }, [f, q, quick, moved, rev, scored])

  const dirty = q !== '' || quick !== 'all' || (Object.keys(f) as (keyof Filters)[]).some((k) => f[k] !== EMPTY[k])
  const reset = () => {
    setF(EMPTY)
    setQ('')
    setQuick('all')
  }
  return { f, set, rows, q, setQ, quick, setQuick, dirty, reset, refresh }
}

type Bar = ReturnType<typeof useFilters>

function FilterBar({ bar }: { bar: Bar }) {
  const { f, set, q, setQ, quick, setQuick, dirty, reset } = bar
  return (
    <Card className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative w-[300px] shrink-0">
          <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-mute">
            <IconSearch />
          </span>
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label="Search leads"
            placeholder="Search name, phone or Instagram handle"
            className="min-h-10 w-full rounded-[10px] border border-[#DCD5D1] bg-surface py-0 pr-3 pl-9 text-[13px] text-ink placeholder:text-ink-mute"
          />
        </div>

        <div role="group" aria-label="Quick filters" className="flex flex-wrap items-center gap-2">
          {QUICK.map((c) => {
            const on = c.id === quick
            return (
              <button
                key={c.id}
                type="button"
                aria-pressed={on}
                onClick={() => setQuick(c.id)}
                className={`min-h-10 cursor-pointer whitespace-nowrap rounded-full px-4 text-[13px] ${
                  on
                    ? 'border-0 bg-ink font-semibold text-white'
                    : 'border border-[#DCD5D1] bg-surface font-medium text-ink-soft'
                }`}
              >
                {c.label}
              </button>
            )
          })}
        </div>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <Select label="Collection" value={f.collection} options={['All', ...COLLECTIONS]} onChange={set('collection')} />
        <Select label="Campaign" value={f.campaign} options={['All', ...CAMPAIGN_NAMES]} onChange={set('campaign')} />
        <Select label="Ad set" value={f.adset} options={['All', ...AD_SETS]} onChange={set('adset')} />
        <Select label="Source" value={f.source} options={['All', ...SOURCES]} onChange={set('source')} />
        <Select label="Stage" value={f.stage} options={['All', ...STAGES]} onChange={set('stage')} />
        <Select label="Status" value={f.status} options={['All', 'Hot', 'Warm', 'Cold']} onChange={set('status')} />
        <Select label="Salesperson" value={f.rep} options={['All', 'Unassigned', ...SALESPEOPLE]} onChange={set('rep')} />
        <Select label="Date" value={f.date} options={['All time', 'This month', 'This week', 'Today']} onChange={set('date')} />
        <MultiSelect label="AI genuineness" value={f.ai} options={AI_LABELS} onChange={set('ai')} />
        {dirty ? (
          <button
            type="button"
            onClick={reset}
            className="min-h-10 cursor-pointer border-0 bg-transparent px-1 text-[13px] font-semibold text-plum underline"
          >
            Clear filters
          </button>
        ) : null}
      </div>
    </Card>
  )
}

/**
 * Import, Export and Add lead, shown beside the view switch in both views.
 * exportLeads opens the export dialog for any set of leads ("Export these" uses it too).
 */
function useLeadIO(go: (r: Route) => void, bar: Bar, moved: Record<string, Stage>) {
  const [open, setOpen] = useState<'import' | 'add' | { leads: Lead[]; what: string; init: Filters } | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const close = () => setOpen(null)
  const done = (message: string) => {
    close()
    bar.refresh()
    setToast(message)
    checkAll()
  }
  const exportLeads = (leads: Lead[], what: string, init = NO_FILTERS) => setOpen({ leads, what, init })
  // The header Export starts from every lead (narrowed by the search box) with the page's filters preset, to change in the dialog.
  const exportFiltered = () => {
    const needle = bar.q.trim().toLowerCase()
    const chip = QUICK.find((c) => c.id === bar.quick)?.set
    const pool = LEADS.map(withMoves(moved)).filter((l) => searchHit(l, needle))
    exportLeads(pool, needle ? `the ${pool.length} leads matching “${bar.q.trim()}”` : 'all leads', { ...bar.f, ...chip })
  }
  const btn =
    'flex min-h-11 cursor-pointer items-center gap-1.5 rounded-[10px] border border-[#DCD5D1] bg-surface px-3.5 text-sm font-semibold text-ink-soft'

  const actions = (
    <>
      <button type="button" className={btn} onClick={() => setOpen('import')}>
        <IconImport />
        Import
      </button>
      <button
        type="button"
        className={btn}
        onClick={exportFiltered}
      >
        <IconExport />
        Export
      </button>
      <button
        type="button"
        onClick={() => setOpen('add')}
        className="flex min-h-11 cursor-pointer items-center gap-1.5 rounded-[10px] border-0 bg-rail px-4 text-sm font-semibold text-white"
      >
        <IconPlus />
        Add lead
      </button>
    </>
  )

  const dialogs = (
    <>
      {open === 'import' ? <ImportDialog onClose={close} onDone={done} /> : null}
      {open === 'add' ? (
        <AddLeadDialog
          onClose={close}
          onAdded={(l) => {
            checkAll()
            OPEN_LEAD.id = l.id
            go('lead')
          }}
        />
      ) : null}
      {open && typeof open === 'object' ? (
        <ExportDialog leads={open.leads} what={open.what} init={open.init} moved={moved} onClose={close} onDone={done} />
      ) : null}
      {toast ? <Toast text={toast} onDismiss={() => setToast(null)} /> : null}
    </>
  )
  return { actions, dialogs, exportLeads }
}

function ViewSwitch({ view, go }: { view: 'list' | 'kanban'; go: (r: Route) => void }) {
  const tab = (id: 'list' | 'kanban', route: Route, label: string, icon: React.ReactNode) => {
    const on = id === view
    return (
      <a
        href={`#/${route}`}
        aria-current={on ? 'page' : undefined}
        onClick={(e) => {
          e.preventDefault()
          go(route)
        }}
        className={`flex min-h-10 items-center gap-1.5 rounded-[9px] px-3.5 text-[13px] no-underline ${
          on
            ? 'bg-surface font-semibold text-ink shadow-[0_1px_2px_rgba(0,0,0,0.08)]'
            : 'font-medium text-ink-soft'
        }`}
      >
        {icon}
        {label}
      </a>
    )
  }
  return (
    <div role="group" aria-label="View" className="flex gap-1 rounded-xl bg-chip p-1">
      {tab('list', 'leads', 'List', <IconList />)}
      {tab('kanban', 'kanban', 'Kanban', <IconKanban />)}
    </div>
  )
}

export function LeadsList({
  go,
  moved,
}: {
  go: (r: Route) => void
  moved: Record<string, Stage>
}) {
  const bar = useFilters(moved)
  const { rows } = bar
  const io = useLeadIO(go, bar, moved)
  const checking = scoreBusy()
  const [picked, setPicked] = useState<Record<string, true>>({})

  const shown = rows.map((l) => l.id)
  const pickedHere = shown.filter((id) => picked[id])
  const allOn = shown.length > 0 && pickedHere.length === shown.length
  const toggleAll = () =>
    setPicked(allOn ? {} : Object.fromEntries(shown.map((id) => [id, true as const])))
  const toggle = (id: string) =>
    setPicked((p) => {
      const { [id]: had, ...rest } = p
      return had ? rest : { ...rest, [id]: true }
    })

  return (
    <>
      <PageHead
        title="Leads"
        sub="Every enquiry from ads, DMs, comments, website, walk-ins and imports in one place"
      >
        <ViewSwitch view="list" go={go} />
        {io.actions}
        {io.dialogs}
      </PageHead>

      <FilterBar bar={bar} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="m-0 text-[13px] text-ink-mute">
          <strong className="font-semibold text-ink">{rows.length} leads</strong> match these filters
          {checking ? ' · AI is checking new leads…' : ''}
        </p>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={pickedHere.length === 0}
            className="min-h-10 cursor-pointer rounded-[10px] border border-[#DCD5D1] bg-surface px-3.5 text-[13px] font-semibold text-ink-soft disabled:cursor-not-allowed disabled:opacity-50"
          >
            Assign selected to…
          </button>
          <button
            type="button"
            disabled={pickedHere.length === 0}
            className="min-h-10 cursor-pointer rounded-[10px] border border-[#DCD5D1] bg-surface px-3.5 text-[13px] font-semibold text-ink-soft disabled:cursor-not-allowed disabled:opacity-50"
          >
            Change stage…
          </button>
          <button
            type="button"
            disabled={rows.length === 0}
            onClick={() =>
              pickedHere.length
                ? io.exportLeads(rows.filter((l) => picked[l.id]), `the ${pickedHere.length} leads you selected`)
                : io.exportLeads(rows, `the ${rows.length} leads matching your filters`)
            }
            className="min-h-10 cursor-pointer rounded-[10px] border border-[#DCD5D1] bg-surface px-3.5 text-[13px] font-semibold text-ink-soft disabled:cursor-not-allowed disabled:opacity-50"
          >
            {pickedHere.length ? `Export ${pickedHere.length} selected` : `Export these ${rows.length}`}
          </button>
        </div>
      </div>

      <Card className="p-0">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1100px] border-collapse text-[13px]">
            <thead>
              <tr className="bg-[#FAF8F7] text-left text-ink-mute">
                <th scope="col" className="w-10 px-5 py-3 font-medium">
                  <input
                    type="checkbox"
                    checked={allOn}
                    onChange={toggleAll}
                    aria-label="Select all shown leads"
                    className="h-4 w-4 cursor-pointer accent-rail"
                  />
                </th>
                <th scope="col" className="px-3 py-3 font-medium">Lead</th>
                <th scope="col" className="px-3 py-3 font-medium">Source</th>
                <th scope="col" className="px-3 py-3 font-medium">Campaign · Ad set</th>
                <th scope="col" className="px-3 py-3 font-medium">Collection</th>
                <th scope="col" className="px-3 py-3 font-medium">Stage</th>
                <th scope="col" className="px-3 py-3 font-medium">Status</th>
                <th scope="col" className="px-3 py-3 font-medium">Salesperson</th>
                <th scope="col" className="px-3 py-3 font-medium">Received</th>
                <th scope="col" className="px-5 py-3 font-medium">Next step</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((l) => {
                const [initials, bg] = avatar(l.rep)
                return (
                  <tr key={l.id} className="border-t border-line-soft align-top">
                    <td className="px-5 py-3">
                      <input
                        type="checkbox"
                        checked={!!picked[l.id]}
                        onChange={() => toggle(l.id)}
                        aria-label={`Select ${l.name}`}
                        className="h-4 w-4 cursor-pointer accent-rail"
                      />
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex flex-col gap-0.5">
                        <a
                          href="#/lead"
                          onClick={(e) => {
                            e.preventDefault()
                            OPEN_LEAD.id = l.id
                            go('lead')
                          }}
                          className="inline-flex items-center gap-1.5 font-semibold text-ink no-underline"
                        >
                          <SourceLogo source={l.source} />
                          {l.name}
                        </a>
                        {l.metaName && l.metaName !== l.name ? (
                          <span className="text-xs text-ink-soft">Meta: {l.metaName}</span>
                        ) : null}
                        <span className="text-xs text-ink-mute">{l.phone}</span>
                        <AiBadge s={SCORES[l.id]} />
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      <span className="inline-block rounded-md bg-chip px-2 py-1 text-xs text-ink-soft">
                        {l.source}
                      </span>
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex flex-col gap-0.5">
                        <a
                          href="#/campaigns"
                          onClick={(e) => {
                            e.preventDefault()
                            go('campaigns')
                          }}
                          className="font-medium text-plum no-underline"
                        >
                          {l.campaign}
                        </a>
                        <span className="text-xs text-plum/70">{l.adset}</span>
                      </div>
                    </td>
                    <td className="px-3 py-3 text-ink-soft">{l.collection}</td>
                    <td className="px-3 py-3">
                      <span
                        className="inline-block whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold"
                        style={{
                          background: `${STAGE_COLOR[l.stage]}1A`,
                          color: STAGE_COLOR[l.stage],
                        }}
                      >
                        {l.stage}
                      </span>
                    </td>
                    <td className="px-3 py-3">
                      <Pill tone={TEMP_PILL[l.status]}>{l.status}</Pill>
                    </td>
                    <td
                      className={`px-3 py-3 ${l.rep === 'Unassigned' ? 'font-semibold text-bad' : ''}`}
                    >
                      {l.rep === 'Unassigned' ? (
                        'Unassigned'
                      ) : (
                        <span className="flex items-center gap-2 whitespace-nowrap">
                          <Avatar initials={initials} bg={bg} />
                          {l.rep}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap text-ink-soft">{l.received}</td>
                    <td
                      className={`px-5 py-3 ${l.late ? 'font-semibold text-bad' : 'text-ink'}`}
                    >
                      {l.next}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        {rows.length === 0 ? (
          <p className="m-0 px-5 py-8 text-center text-sm text-ink-mute">
            No leads match these filters.
          </p>
        ) : null}
      </Card>
    </>
  )
}

export function LeadsKanban({
  go,
  moved,
  setMoved,
}: {
  go: (r: Route) => void
  moved: Record<string, Stage>
  setMoved: (f: (p: Record<string, Stage>) => Record<string, Stage>) => void
}) {
  const [over, setOver] = useState<Stage | null>(null)
  useScores()
  const bar = useFilters(moved)
  const { rows } = bar
  const io = useLeadIO(go, bar, moved)

  const drop = (stage: Stage) => (e: React.DragEvent) => {
    e.preventDefault()
    const id = e.dataTransfer.getData('text/plain')
    setOver(null)
    if (id) setMoved((p) => ({ ...p, [id]: stage }))
  }

  return (
    <>
      <PageHead
        title="Leads"
        sub="Drag a card to change its stage. Some moves ask for a quick detail."
      >
        <ViewSwitch view="kanban" go={go} />
        {io.actions}
        {io.dialogs}
      </PageHead>

      <FilterBar bar={bar} />

      <div className="overflow-x-auto pb-2">
        <div className="flex min-w-max items-start gap-3">
          {STAGES.map((stage) => {
            const cards = rows.filter((l) => l.stage === stage)
            return (
              <section
                key={stage}
                aria-label={stage}
                onDragOver={(e) => {
                  e.preventDefault()
                  e.dataTransfer.dropEffect = 'move'
                  if (over !== stage) setOver(stage)
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null)
                }}
                onDrop={drop(stage)}
                className={`box-border flex flex-[0_0_250px] flex-col gap-2.5 rounded-[14px] bg-well p-3 ${
                  over === stage ? 'outline-2 outline-dashed outline-rail' : ''
                }`}
              >
                <div className="flex items-center gap-2 px-1 pt-0.5 pb-1">
                  <span
                    aria-hidden="true"
                    className="h-2.5 w-2.5 rounded-[3px]"
                    style={{ background: STAGE_COLOR[stage] }}
                  />
                  <h2 className="m-0 text-sm font-semibold">{stage}</h2>
                  <span className="ml-auto rounded-full bg-surface px-2.5 py-0.5 text-xs font-semibold text-ink-soft">
                    {cards.length}
                  </span>
                </div>

                {cards.map((k) => {
                  const [initials, bg] = avatar(k.rep)
                  return (
                    <article
                      key={k.id}
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.setData('text/plain', k.id)
                        e.dataTransfer.effectAllowed = 'move'
                      }}
                      onDragEnd={() => setOver(null)}
                      className="flex cursor-grab flex-col gap-2 rounded-xl border border-[#E2DCD8] bg-surface p-3 active:cursor-grabbing"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <a
                          href="#/lead"
                          draggable={false}
                          onClick={(e) => {
                            e.preventDefault()
                            OPEN_LEAD.id = k.id
                            go('lead')
                          }}
                          className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink no-underline"
                        >
                          <SourceLogo source={k.source} />
                          {k.name}
                        </a>
                        <Pill tone={TEMP_PILL[k.status]}>{k.status}</Pill>
                      </div>
                      <span className="text-xs text-ink-mute">
                        {k.collection} · {k.source}
                      </span>
                      <AiBadge s={SCORES[k.id]} />
                      <span className={`text-xs ${k.late ? 'font-semibold text-bad' : 'text-ink'}`}>
                        {k.next}
                      </span>
                      <div className="flex items-center gap-2 border-t border-line-soft pt-2">
                        <Avatar initials={initials} bg={bg} />
                        <span className="text-xs text-[#3F3A36]">{k.rep}</span>
                        <span className="ml-auto text-xs text-ink-mute">{k.received}</span>
                      </div>
                    </article>
                  )
                })}
              </section>
            )
          })}
        </div>
      </div>
    </>
  )
}
