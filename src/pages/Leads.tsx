import { memo, useCallback, useMemo, useReducer, useState } from 'react'
import { CalendarClock, Clock, Gem, MessageCircle, Phone, Trash2 } from 'lucide-react'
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
import { AssignDialog, moveLead, StageDialog } from '../components/CrmDialogs'
import { AddLeadDialog, ExportDialog, ImportDialog, Modal } from '../components/LeadIO'
import { AiBadge, Avatar, Card, Collapsible, DayInput, MultiSelect, PageHead, Pill, Select, Toast } from '../components/ui'
import { can, CATEGORIES, DELETED, DOC, previewSees, samePerson, save, useCrm } from '../data/db'
import { AI_LABELS, SCORES, checkAll, scoreBusy, useScores } from '../data/score'
import { LEADS, NO_FILTERS, OPEN_LEAD, SALESPEOPLE, scoreOf, leadValues, managerOf, managers, matchesFilters, reportsTo, waLink, leadNo, phoneKey, type LeadFilters } from '../data/store'
import { SESSION } from '../data/auth'
import {
  COLLECTIONS,
  SOURCES,
  avatar,
  STAGES,
  STAGE_COLOR,
  DECISION_COLOR,
  TEMP_PILL,
  type Lead,
  type Stage,
} from '../data/types'

const CAMPAIGN_NAMES = leadValues('campaign')
const AD_SETS = leadValues('adset')

type Filters = LeadFilters
const EMPTY = NO_FILTERS

const searchHit = (l: Lead, needle: string) =>
  needle === '' ||
  l.name.toLowerCase().includes(needle) ||
  l.metaName.toLowerCase().includes(needle) ||
  l.phone.toLowerCase().includes(needle) ||
  l.source.toLowerCase().includes(needle) ||
  // "sln-12", "SLN-0012" and "12" all find SLN-0012.
  (!!l.no && (leadNo(l.no).toLowerCase().includes(needle) || needle.replace(/^sln-?0*/, '') === String(l.no)))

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

/** Opens the leads list with only these filters set, e.g. from a campaign's "See leads" button. */
export function presetLeadFilters(f: Partial<Filters>) {
  sessionStorage.setItem('leads.filters', JSON.stringify({ ...EMPTY, ...f }))
  sessionStorage.setItem('leads.search', JSON.stringify({ q: '' }))
}

function useFilters() {
  const v = useCrm()
  // Bumped after an import or add, since LEADS changes outside React.
  const [rev, refresh] = useReducer((n: number) => n + 1, 0)
  const [f, setF] = useKept<Filters>('filters', EMPTY)
  const [{ q }, setSearch] = useKept('search', { q: '' })
  // Scores arrive in the background: their version re-runs the filter.
  const scored = useScores()
  const setQ = (q: string) => setSearch({ q })
  const set = (k: keyof Filters) => (v: string) => setF((p) => ({ ...p, [k]: v }))

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return LEADS.filter((l) => previewSees(l) && searchHit(l, needle) && matchesFilters(l, f))
  }, [f, q, v, rev, scored])

  const dirty = q !== '' || (Object.keys(f) as (keyof Filters)[]).some((k) => f[k] !== EMPTY[k])
  const reset = () => {
    setF(EMPTY)
    setQ('')
  }
  return { f, set, rows, q, setQ, dirty, reset, refresh, v }
}

type Bar = ReturnType<typeof useFilters>

const CELL_SELECT = 'max-w-[170px] cursor-pointer rounded-lg border border-line bg-surface px-2 py-1 text-[13px] text-ink'

function FilterBar({ bar }: { bar: Bar }) {
  const { f, set, q, setQ, dirty, reset } = bar
  return (
    <Collapsible
      id="leads.filters"
      title="Filters"
      aside={
        <>
          <span>
            <strong className="font-semibold text-ink">{bar.rows.length} leads</strong> match
            {scoreBusy() ? ' · AI checking…' : ''}
          </span>
          {dirty ? (
            <button type="button" onClick={reset} className="cursor-pointer border-0 bg-transparent p-0 text-[13px] font-semibold text-plum underline">
              Clear filters
            </button>
          ) : null}
        </>
      }
      className="grid grid-cols-2 items-end gap-x-3 gap-y-2.5 md:grid-cols-4 xl:grid-cols-8"
    >
      <label className="col-span-2 flex flex-col gap-1 text-xs font-medium text-ink-mute">
        Search
        <span className="relative">
          <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-mute">
            <IconSearch />
          </span>
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Name, phone or Instagram handle"
            className="min-h-10 w-full rounded-[10px] border border-[#DCD5D1] bg-surface py-0 pr-3 pl-9 text-[13px] text-ink placeholder:text-ink-mute"
          />
        </span>
      </label>
      <Select wide label="Stage" value={f.stage} options={['All', ...STAGES]} onChange={set('stage')} />
      <Select wide label="Status" value={f.status} options={['All', 'Hot', 'Warm', 'Cold']} onChange={set('status')} />
      {SESSION.user!.role === 'sales' ? null : (
        <Select wide label="Decision" value={f.decision ?? 'Active'} options={['Active', 'Not interested', 'Future contact', 'All']} onChange={set('decision')} />
      )}
      {SESSION.user!.role === 'owner' && managers().length ? (
        <Select wide label="Manager" value={f.manager} options={['All', ...managers()]} onChange={set('manager')} />
      ) : null}
      {SESSION.user!.role === 'sales' ? null : (
        <Select
          wide
          label="Salesperson"
          value={f.rep}
          options={['All', 'Unassigned', ...SALESPEOPLE.filter((r) => f.manager === 'All' || reportsTo(r, f.manager))]}
          onChange={set('rep')}
        />
      )}
      <Select wide label="Date" value={f.date} options={['All time', 'This month', 'This week', 'Today', 'Custom range']} onChange={set('date')} />
      <Select wide label="Collection" value={f.collection} options={['All', ...COLLECTIONS]} onChange={set('collection')} />
      <Select wide label="Campaign" value={f.campaign} options={['All', ...CAMPAIGN_NAMES]} onChange={set('campaign')} />
      <Select wide label="Ad set" value={f.adset} options={['All', ...AD_SETS]} onChange={set('adset')} />
      <Select wide label="Source" value={f.source} options={['All', ...SOURCES]} onChange={set('source')} />
      <Select wide label="Category" value={f.category} options={['All', ...CATEGORIES]} onChange={set('category')} />
      {DOC.events.length ? (
        <Select
          wide
          label="Event"
          value={DOC.events.find((x) => x.id === f.event)?.name ?? 'All'}
          options={['All', ...DOC.events.map((x) => x.name)]}
          onChange={(v) => set('event')(DOC.events.find((x) => x.name === v)?.id ?? 'All')}
        />
      ) : null}
      <MultiSelect wide label="AI genuineness" value={f.ai} options={AI_LABELS} onChange={set('ai')} />
      {f.date === 'Custom range' ? (
        <>
          <DayInput label="From" value={f.from} max={f.to} onChange={set('from')} />
          <DayInput label="To" value={f.to} min={f.from} onChange={set('to')} />
        </>
      ) : null}
    </Collapsible>
  )
}

/**
 * Import, Export and Add lead, shown beside the view switch in both views.
 * exportLeads opens the export dialog for any set of leads ("Export these" uses it too).
 */
function useLeadIO(go: (r: Route) => void, bar: Bar) {
  const [open, setOpen] = useState<'import' | 'add' | 'deleted' | { leads: Lead[]; what: string; init: Filters } | null>(null)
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
    const pool = LEADS.filter((l) => previewSees(l) && searchHit(l, needle))
    exportLeads(pool, needle ? `the ${pool.length} leads matching “${bar.q.trim()}”` : 'all leads', bar.f)
  }
  const btn =
    'flex min-h-11 cursor-pointer items-center gap-1.5 rounded-[10px] border border-[#DCD5D1] bg-surface px-3.5 text-sm font-semibold text-ink-soft'

  const actions = (
    <>
      {can('leads.import') ? (
        <button type="button" className={btn} onClick={() => setOpen('import')}>
          <IconImport />
          Import
        </button>
      ) : null}
      {can('leads.export') ? (
        <button type="button" className={btn} onClick={exportFiltered}>
          <IconExport />
          Export
        </button>
      ) : null}
      {SESSION.user!.role === 'owner' && DELETED.length ? (
        <button type="button" className={btn} onClick={() => setOpen('deleted')}>
          <Trash2 size={16} />
          Deleted ({DELETED.length})
        </button>
      ) : null}
      {can('leads.add') ? (
        <button
          type="button"
          onClick={() => setOpen('add')}
          className="flex min-h-11 cursor-pointer items-center gap-1.5 rounded-[10px] border-0 bg-rail px-4 text-sm font-semibold text-white"
        >
          <IconPlus />
          Add lead
        </button>
      ) : null}
    </>
  )

  const dialogs = (
    <>
      {open === 'import' ? <ImportDialog onClose={close} onDone={done} /> : null}
      {open === 'deleted' ? (
        <Modal title={`Deleted leads (${DELETED.length})`} onClose={close}>
          {DELETED.length ? (
            <ul className="m-0 flex max-h-[60vh] list-none flex-col divide-y divide-line-soft overflow-y-auto p-0">
              {DELETED.map((l) => {
                const d = DOC.leads[l.id]?.deleted
                return (
                  <li key={l.id} className="flex items-center gap-3 py-2.5">
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-[13px] font-semibold text-ink">
                        {l.no ? <span className="mr-1.5 font-mono font-normal text-ink-mute">{leadNo(l.no)}</span> : null}
                        {l.name}
                      </span>
                      <span className="text-xs text-ink-mute">
                        {l.stage} · {l.rep}
                        {d ? ` · deleted by ${d.by} on ${new Date(d.at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}` : ''}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const err = save([{ t: 'del', id: l.id, restore: true }])
                        bar.refresh()
                        setToast(err ?? `${l.name} restored.`)
                        if (!err && DELETED.length === 0) close()
                      }}
                      className="min-h-9 cursor-pointer rounded-lg border border-line bg-surface px-3 text-[13px] font-semibold text-ink"
                    >
                      Restore
                    </button>
                  </li>
                )
              })}
            </ul>
          ) : (
            <p className="m-0 text-[13px] text-ink-mute">No deleted leads.</p>
          )}
        </Modal>
      ) : null}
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
        <ExportDialog leads={open.leads} what={open.what} init={open.init} onClose={close} onDone={done} />
      ) : null}
      {toast ? <Toast text={toast} onDismiss={() => setToast(null)} /> : null}
    </>
  )
  return { actions, dialogs, exportLeads, setToast }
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
      {tab('kanban', 'kanban', 'Board', <IconKanban />)}
    </div>
  )
}

const PAGE_SIZE = 50
const KANBAN_BATCH = 25

type LeadRowProps = {
  l: Lead
  /** CRM version: leads change in place, so this re-renders the row. */
  v: number
  score?: (typeof SCORES)[string]
  checked: boolean
  onToggle: (id: string) => void
  onOpen: (id: string) => void
  onCampaigns: () => void
  /** Set when the user may assign: hands the lead to a manager or a salesperson. */
  onAssign?: (l: Lead, rep: string) => void
}

const LeadRow = memo(function LeadRow({ l, score, checked, onToggle, onOpen, onCampaigns, onAssign }: LeadRowProps) {
  const [initials, bg] = avatar(l.rep)
  // A lead handed to a manager has no salesperson yet; the manager passes it on.
  const bosses = managers()
  const mgr = managerOf(l.rep) || (bosses.includes(l.rep) ? l.rep : '')
  const sp = bosses.includes(l.rep) ? '' : l.rep
  return (
    <tr className="border-t border-line-soft align-top">
      <td className="px-5 py-3">
        <input
          type="checkbox"
          checked={checked}
          onChange={() => onToggle(l.id)}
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
              onOpen(l.id)
            }}
            className="inline-flex items-center gap-1.5 font-semibold text-ink no-underline"
          >
            <SourceLogo source={l.source} />
            {l.name}
            {l.no ? <span className="font-mono text-xs font-normal text-ink-soft">{leadNo(l.no)}</span> : null}
          </a>
          {l.metaName && l.metaName !== l.name ? (
            <span className="text-xs text-ink-soft">Meta: {l.metaName}</span>
          ) : null}
          <span className="text-xs text-ink-mute">
            {l.phone}
            {/\d{10}/.test(l.phone.replace(/\D/g, '')) ? (
              <a href={waLink(l.phone)} target="_blank" rel="noreferrer" className="ml-1.5 font-semibold text-plum">
                WhatsApp
              </a>
            ) : null}
          </span>
          <AiBadge s={score} />
          <RepeatBadge l={l} />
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
              onCampaigns()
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
        {l.flag ? (
          <span className="mt-1 block w-fit whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-semibold text-white" style={{ background: DECISION_COLOR[l.flag] }}>
            {l.flag}
            {l.flagDate ? ` · ${l.flagDate}` : ''}
          </span>
        ) : null}
      </td>
      <td className="px-3 py-3">
        <Pill tone={TEMP_PILL[l.status]}>{l.status}</Pill>
      </td>
      <td className="px-3 py-3 whitespace-nowrap text-ink-soft">
        {onAssign ? (
          <select aria-label={`Manager for ${l.name}`} value={mgr} onChange={(e) => e.target.value && onAssign(l, e.target.value)} className={CELL_SELECT}>
            {mgr ? null : <option value="">—</option>}
            {[...new Set([...bosses, mgr].filter(Boolean))].map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        ) : (
          mgr || '—'
        )}
      </td>
      <td
        className={`px-3 py-3 ${l.rep === 'Unassigned' ? 'font-semibold text-bad' : ''}`}
      >
        {onAssign ? (
          <select
            aria-label={`Salesperson for ${l.name}`}
            value={sp}
            onChange={(e) => e.target.value && onAssign(l, e.target.value)}
            className={`${CELL_SELECT} ${sp === 'Unassigned' ? 'font-semibold text-bad' : ''}`}
          >
            {sp ? null : <option value="">Pick a salesperson</option>}
            {[...new Set(['Unassigned', ...SALESPEOPLE, sp].filter(Boolean))].map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
        ) : l.rep === 'Unassigned' ? (
          'Unassigned'
        ) : (
          <span className="flex items-center gap-2 whitespace-nowrap">
            <Avatar initials={initials} bg={bg} />
            {l.rep}
          </span>
        )}
      </td>
      <td className="px-5 py-3 whitespace-nowrap text-ink-soft">{l.received}</td>
    </tr>
  )
})

/** Same phone or email as another lead: "Bought before" when one of them bought. */
export function RepeatBadge({ l }: { l: Lead }) {
  const others = samePerson(l)
  if (!others.length) return null
  const bought = others.some((o) => DOC.leads[o.id]?.purchase)
  return (
    <span
      title={`Also: ${others.map((o) => `${o.name} (${o.source}, ${o.received})`).join('; ')}`}
      className={`w-fit rounded-full px-2 py-0.5 text-[11px] font-semibold ${bought ? 'bg-[#DCFCE7] text-[#166534]' : 'bg-chip text-ink-soft'}`}
    >
      {bought ? 'Bought before' : `Repeat · ${others.length + 1} enquiries`}
    </span>
  )
}

/** The board card's left edge, by temperature. */
const TEMP_EDGE: Record<Lead['status'], string> = { Hot: '#D2453A', Warm: '#E0A21B', Cold: '#5B8BD0' }

const KanbanCard = memo(function KanbanCard({
  k,
  score,
  onOpen,
  onDragEnd,
}: {
  k: Lead
  v: number
  score?: (typeof SCORES)[string]
  onOpen: (id: string) => void
  onDragEnd: () => void
}) {
  const [initials, bg] = avatar(k.rep)
  const hni = k.category === 'HNI' || k.category === 'Ultra HNI'
  // Call and WhatsApp straight from the card, unless the number is masked or missing.
  const dial = !k.phone.includes('•') && phoneKey(k.phone).length === 10 ? phoneKey(k.phone) : ''
  const iconBtn =
    'flex h-7 w-7 items-center justify-center rounded-lg border border-line-soft bg-surface text-ink-soft no-underline transition-colors hover:border-line hover:text-plum'
  return (
    <article
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData('text/plain', k.id)
        e.dataTransfer.effectAllowed = 'move'
      }}
      onDragEnd={onDragEnd}
      className="group relative flex min-w-0 shrink-0 cursor-grab flex-col gap-2.5 overflow-hidden rounded-xl border border-[#E2DCD8] bg-surface py-3 pr-3 pl-4 shadow-[0_1px_2px_rgba(28,26,25,0.04)] transition-shadow [overflow-wrap:anywhere] hover:shadow-[0_6px_16px_rgba(28,26,25,0.09)] active:cursor-grabbing"
    >
      <span aria-hidden="true" className="absolute inset-y-0 left-0 w-[3px]" style={{ background: TEMP_EDGE[k.status] }} />

      <header className="flex items-start gap-2">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <a
            href="#/lead"
            draggable={false}
            onClick={(e) => {
              e.preventDefault()
              onOpen(k.id)
            }}
            title={k.name}
            className="line-clamp-2 text-[14px] leading-5 font-semibold text-ink no-underline hover:text-plum"
          >
            {k.name}
          </a>
          <span className="flex min-w-0 items-center gap-1.5 text-[11px] text-ink-mute">
            <span className="font-mono">{k.no ? leadNo(k.no) : 'New'}</span>
            <span aria-hidden="true">·</span>
            <SourceLogo source={k.source} />
            <span className="truncate">{k.source}</span>
          </span>
        </div>
        <Pill tone={TEMP_PILL[k.status]}>{k.status}</Pill>
      </header>

      <ul className="m-0 flex list-none flex-col gap-1 p-0 text-xs text-ink-soft">
        <li className="flex min-w-0 items-center gap-2" title={[k.collection, ...(k.collections ?? [])].join(', ')}>
          <Gem size={13} aria-hidden="true" className="shrink-0 text-ink-mute" />
          <span className="truncate font-medium text-ink">{k.collection}</span>
          {k.collections?.length ? <span className="shrink-0 rounded bg-chip px-1 text-[10px] font-semibold text-ink-soft">+{k.collections.length}</span> : null}
        </li>
        <li className="flex min-w-0 items-center gap-2">
          <Clock size={13} aria-hidden="true" className="shrink-0 text-ink-mute" />
          <span className="truncate">Received {k.received}</span>
        </li>
      </ul>

      {score || hni || k.flag ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {hni ? <span className="rounded-full bg-[#FFF4E5] px-2 py-0.5 text-[11px] font-semibold text-[#8A4B00]">{k.category}</span> : null}
          {k.flag ? (
            <span className="rounded-full px-2 py-0.5 text-[11px] font-semibold text-white" style={{ background: DECISION_COLOR[k.flag] }}>
              {k.flag}
            </span>
          ) : null}
          <AiBadge s={score} />
        </div>
      ) : null}

      <p
        className={`m-0 flex items-start gap-2 rounded-lg px-2.5 py-2 text-xs leading-4 ${
          k.late ? 'bg-[#FDECEA] text-bad' : k.next ? 'bg-ground text-ink-soft' : 'border border-dashed border-line text-ink-mute'
        }`}
      >
        <CalendarClock size={13} aria-hidden="true" className="mt-px shrink-0" />
        <span className="min-w-0">
          <span className="block text-[10px] font-semibold tracking-wide uppercase opacity-80">{k.late ? 'Overdue' : 'Next step'}</span>
          <span className={k.late ? 'font-semibold' : ''}>{k.next || 'No task set'}</span>
        </span>
      </p>

      <footer className="flex items-center gap-2 border-t border-line-soft pt-2.5">
        <Avatar initials={initials} bg={bg} />
        <span className={`min-w-0 flex-1 truncate text-xs font-medium ${k.rep === 'Unassigned' ? 'text-ink-mute italic' : 'text-[#3F3A36]'}`}>{k.rep}</span>
        {dial ? (
          <>
            <a href={`tel:+91${dial}`} draggable={false} aria-label={`Call ${k.name}`} title="Call" className={iconBtn}>
              <Phone size={13} />
            </a>
            <a href={waLink(k.phone)} target="_blank" rel="noreferrer" draggable={false} aria-label={`WhatsApp ${k.name}`} title="WhatsApp" className={iconBtn}>
              <MessageCircle size={13} />
            </a>
          </>
        ) : null}
      </footer>
    </article>
  )
})

export function LeadsList({ go }: { go: (r: Route) => void }) {
  const bar = useFilters()
  const { rows } = bar
  const io = useLeadIO(go, bar)
  const [bulk, setBulk] = useState<'assign' | 'delete' | null>(null)
  // Server allows delete for owner and manager only (server/crm.ts 'del').
  const mayDelete = SESSION.user?.role === 'owner' || SESSION.user?.role === 'manager'
  const [picked, setPicked] = useState<Record<string, true>>({})
  const [page, setPage] = useState(1)

  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE))
  const safePage = Math.min(page, totalPages)
  const start = (safePage - 1) * PAGE_SIZE
  const pageRows = useMemo(() => rows.slice(start, start + PAGE_SIZE), [rows, start])

  const shown = pageRows.map((l) => l.id)
  const pickedHere = rows.filter((l) => picked[l.id]).map((l) => l.id)
  const allOn = shown.length > 0 && shown.every((id) => picked[id])
  const toggleAll = () =>
    setPicked((p) => {
      if (allOn) {
        const next = { ...p }
        for (const id of shown) delete next[id]
        return next
      }
      const next = { ...p }
      for (const id of shown) next[id] = true
      return next
    })
  const toggle = useCallback(
    (id: string) =>
      setPicked((p) => {
        const { [id]: had, ...rest } = p
        return had ? rest : { ...rest, [id]: true }
      }),
    [],
  )
  const openLead = useCallback(
    (id: string) => {
      OPEN_LEAD.id = id
      go('lead')
    },
    [go],
  )
  const openCampaigns = useCallback(() => go('campaigns'), [go])
  const { setToast } = io
  const { refresh } = bar
  const assignTo = useCallback(
    (l: Lead, rep: string) => {
      if (rep === l.rep) return
      const err = save([{ t: 'lead', id: l.id, name: l.name, patch: { rep } }])
      setToast(err ?? `${l.name} is now with ${rep}.`)
      refresh()
    },
    [setToast, refresh],
  )
  const mayAssign = can('leads.assign') === true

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

      {bulk ? (() => {
        const sel = rows.filter((l) => picked[l.id])
        const done = (msg: string) => {
          setBulk(null)
          setPicked({})
          io.setToast(msg)
        }
        return bulk === 'assign' ? (
          <AssignDialog leads={sel} onClose={() => setBulk(null)} onDone={done} />
        ) : (
          <Modal title={`Delete ${sel.length} lead${sel.length === 1 ? '' : 's'}?`} onClose={() => setBulk(null)}>
            <div className="flex flex-col gap-4">
              <p className="m-0 text-[13px] text-ink-soft">
                They leave every list, board and report, and their open tasks are closed. Nothing is erased: the owner can restore them from Leads → Deleted leads.
              </p>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setBulk(null)} className="min-h-10 cursor-pointer rounded-[10px] border border-[#DCD5D1] bg-surface px-3.5 text-sm font-semibold text-ink-soft">
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const err = save(sel.map((l) => ({ t: 'del' as const, id: l.id })))
                    if (err) return io.setToast(err)
                    done(`${sel.length} lead${sel.length === 1 ? '' : 's'} deleted.`)
                  }}
                  className="min-h-10 cursor-pointer rounded-[10px] border-0 bg-bad px-4 text-sm font-semibold text-white"
                >
                  Delete
                </button>
              </div>
            </div>
          </Modal>
        )
      })() : null}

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
                <th scope="col" className="px-3 py-3 font-medium">Manager</th>
                <th scope="col" className="px-3 py-3 font-medium">Salesperson</th>
                <th scope="col" className="px-5 py-3 font-medium">Received</th>
              </tr>
            </thead>
            <tbody>
              {pageRows.map((l) => (
                <LeadRow
                  key={l.id}
                  l={l}
                  v={bar.v}
                  score={scoreOf(l)}
                  checked={!!picked[l.id]}
                  onToggle={toggle}
                  onOpen={openLead}
                  onCampaigns={openCampaigns}
                  onAssign={mayAssign ? assignTo : undefined}
                />
              ))}
            </tbody>
          </table>
        </div>
        {rows.length === 0 ? (
          <p className="m-0 px-5 py-8 text-center text-sm text-ink-mute">
            No leads match these filters.
          </p>
        ) : totalPages > 1 ? (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line-soft px-5 py-3 text-[13px] text-ink-mute">
            <span>
              Showing {start + 1}–{Math.min(start + PAGE_SIZE, rows.length)} of {rows.length}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => {
                  setPage(safePage - 1)
                  window.scrollTo({ top: 0 })
                }}
                className="min-h-9 cursor-pointer rounded-lg border border-[#DCD5D1] bg-surface px-3 text-[13px] font-semibold text-ink-soft disabled:cursor-not-allowed disabled:opacity-50"
              >
                Previous
              </button>
              <span className="px-1 font-medium text-ink">
                Page {safePage} of {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => {
                  setPage(safePage + 1)
                  window.scrollTo({ top: 0 })
                }}
                className="min-h-9 cursor-pointer rounded-lg border border-[#DCD5D1] bg-surface px-3 text-[13px] font-semibold text-ink-soft disabled:cursor-not-allowed disabled:opacity-50"
              >
                Next
              </button>
            </div>
          </div>
        ) : null}
      </Card>

      {/* Floating bulk bar: fixed at the bottom so ticking leads never shifts the table. */}
      {pickedHere.length && (can('leads.assign') || mayDelete || can('leads.export')) ? (
        <div role="region" aria-label="Bulk actions" className="fixed bottom-6 left-1/2 z-40 flex -translate-x-1/2 items-center gap-3 rounded-xl bg-rail px-4 py-2.5 text-white shadow-2xl">
          <span className="flex items-center gap-2 whitespace-nowrap text-sm font-semibold">
            <span className="flex size-6 items-center justify-center rounded-full bg-white text-xs font-bold text-ink">{pickedHere.length}</span>
            selected
          </span>
          {can('leads.assign') ? (
            <button type="button" onClick={() => setBulk('assign')} className="min-h-9 cursor-pointer rounded-lg border border-white/25 bg-white/10 px-3 text-[13px] font-semibold text-white hover:bg-white/20">
              Assign to…
            </button>
          ) : null}
          {mayDelete ? (
            <button type="button" onClick={() => setBulk('delete')} className="flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-white/25 bg-white/10 px-3 text-[13px] font-semibold text-white hover:bg-bad">
              <Trash2 size={14} />
              Delete
            </button>
          ) : null}
          {can('leads.export') ? (
            <button
              type="button"
              onClick={() => io.exportLeads(rows.filter((l) => picked[l.id]), `the ${pickedHere.length} leads you selected`)}
              className="min-h-9 cursor-pointer rounded-lg border border-white/25 bg-white/10 px-3 text-[13px] font-semibold text-white hover:bg-white/20"
            >
              Export
            </button>
          ) : null}
          <button type="button" onClick={() => setPicked({})} className="min-h-9 cursor-pointer rounded-lg border-0 bg-transparent px-2.5 text-xs text-white/70 hover:text-white">
            Clear selection
          </button>
        </div>
      ) : null}
    </>
  )
}

export function LeadsKanban({ go }: { go: (r: Route) => void }) {
  const [over, setOver] = useState<Stage | null>(null)
  const [limits, setLimits] = useState<Record<string, number>>({})
  // A move that needs a detail first (purchase, visit time, follow-up date).
  const [asking, setAsking] = useState<{ l: Lead; to: Stage } | null>(null)
  useScores()
  const bar = useFilters()
  const { rows } = bar
  const io = useLeadIO(go, bar)

  const byStage = useMemo(() => {
    const map = Object.fromEntries(STAGES.map((s) => [s, [] as Lead[]])) as Record<Stage, Lead[]>
    for (const l of rows) map[l.stage].push(l)
    return map
  }, [rows])

  const openLead = useCallback(
    (id: string) => {
      OPEN_LEAD.id = id
      go('lead')
    },
    [go],
  )
  const clearOver = useCallback(() => setOver(null), [])

  const drop = (stage: Stage) => (e: React.DragEvent) => {
    e.preventDefault()
    const id = e.dataTransfer.getData('text/plain')
    setOver(null)
    const l = LEADS.find((x) => x.id === id)
    if (!l) return
    const r = moveLead(l, stage)
    if (r === 'detail') setAsking({ l, to: stage })
    else if (r) io.setToast(r)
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
        {asking ? (
          <StageDialog
            leads={[asking.l]}
            to={asking.to}
            onClose={() => setAsking(null)}
            onDone={(msg) => {
              setAsking(null)
              io.setToast(msg)
            }}
          />
        ) : null}
      </PageHead>

      <FilterBar bar={bar} />

      {/* Board height is fixed to the screen and each column scrolls on its own, so the sideways
          scrollbar always sits in view instead of below the longest column. */}
      <div className="max-w-full min-w-0 overflow-x-auto pb-2">
        <div className="flex h-[calc(100vh-13rem)] min-h-[420px] w-max items-stretch gap-3">
          {STAGES.map((stage) => {
            const cards = byStage[stage]
            const limit = limits[stage] ?? KANBAN_BATCH
            const visible = cards.slice(0, limit)
            const remaining = cards.length - visible.length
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
                className={`box-border flex h-full w-[264px] shrink-0 flex-col gap-2.5 overflow-y-auto overscroll-contain rounded-[14px] bg-well p-3 ${
                  over === stage ? 'outline-2 outline-dashed outline-rail' : ''
                }`}
              >
                <div className="sticky -top-3 z-[1] -mx-3 -mt-3 flex shrink-0 items-center gap-2 bg-well px-4 pt-3.5 pb-1">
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

                {visible.map((k) => (
                  <KanbanCard
                    key={k.id}
                    k={k}
                    v={bar.v}
                    score={scoreOf(k)}
                    onOpen={openLead}
                    onDragEnd={clearOver}
                  />
                ))}

                {remaining > 0 ? (
                  <button
                    type="button"
                    onClick={() =>
                      setLimits((p) => ({ ...p, [stage]: (p[stage] ?? KANBAN_BATCH) + KANBAN_BATCH }))
                    }
                    className="min-h-9 shrink-0 cursor-pointer rounded-xl border border-[#DCD5D1] bg-surface px-3 text-xs font-semibold text-ink-soft hover:bg-[#FAF8F7]"
                  >
                    Show {Math.min(KANBAN_BATCH, remaining)} more ({remaining} left)
                  </button>
                ) : null}
              </section>
            )
          })}
        </div>
      </div>
    </>
  )
}
