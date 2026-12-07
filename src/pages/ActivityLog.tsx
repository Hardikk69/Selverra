import { useMemo, useState } from 'react'
import { Search } from 'lucide-react'
import type { Route } from '../components/Shell'
import { Card, DayInput, PageHead, Pill, Select } from '../components/ui'
import { getActivity, useCrmStore, type ActivityEntry, type ActivityType } from '../data/crm'
import { DOC, useCrm } from '../data/db'
import { LEADS, MEMBERS, OPEN_LEAD, dayIso } from '../data/store'

/** The kind of work an entry is, in the words the team uses. */
const KIND: Partial<Record<string, string>> = {
  call: 'Call',
  message: 'Message',
  visit: 'Site visit',
  stage: 'Stage change',
  purchase: 'Sale',
  estimate: 'Sale',
  order: 'Sale',
  assign: 'Assignment',
}
const kindOf = (type: string) => KIND[type] ?? 'Notes & edits'
const KINDS = ['All', 'Call', 'Message', 'Site visit', 'Stage change', 'Sale', 'Assignment', 'Notes & edits']
const ROLES = ['All', 'Owner', 'Manager', 'Salesperson', 'BDM']
const DATES = ['All time', 'Today', 'Last 7 days', 'Last 30 days', 'Custom range']
const DAYS: Record<string, number> = { Today: 0, 'Last 7 days': 6, 'Last 30 days': 29 }

/** The role of whoever did it. The owner's account is not in the staff list, so an unknown name is the owner. */
const roleOf = (actor: string) =>
  ROLES.includes(actor) ? actor : (MEMBERS.find((m) => m.name === actor)?.role ?? 'Owner')

const PAGE_SIZE = 50

export default function ActivityLog({ go }: { go: (r: Route) => void }) {
  useCrmStore()
  const v = useCrm()
  const local = getActivity()
  // Team-wide lead history (stage, assign, notes, calls, visits) saved on the server, plus the local module log.
  const all = useMemo(() => {
    const names = new Map(LEADS.map((l) => [l.id, l.name]))
    const team: ActivityEntry[] = Object.entries(DOC.leads).flatMap(([id, e]) =>
      (e.log ?? []).map((x, i) => ({
        id: `${id}-${i}`, leadId: id, leadName: names.get(id) ?? 'Lead', at: x.at, actor: x.who,
        type: x.kind as ActivityType, summary: x.text,
      })),
    )
    return [...team, ...local].sort((a, b) => b.at.localeCompare(a.at))
  }, [v, local])
  const [f, setF] = useState({ role: 'All', kind: 'All', who: 'All', date: 'All time', from: '', to: '' })
  const set = (k: keyof typeof f) => (v: string) => (setF({ ...f, [k]: v }), setPage(1))
  const [q, setQ] = useState('')
  const [page, setPage] = useState(1)

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase()
    const custom = f.date === 'Custom range'
    const since = f.date in DAYS ? dayIso(-DAYS[f.date]) : custom ? f.from : ''
    const until = custom ? f.to : ''
    return all.filter(
      (a) =>
        (f.role === 'All' || roleOf(a.actor) === f.role) &&
        (f.kind === 'All' || kindOf(a.type) === f.kind) &&
        (f.who === 'All' || a.actor === f.who) &&
        (!since || new Date(a.at).toLocaleDateString('en-CA') >= since) &&
        (!until || new Date(a.at).toLocaleDateString('en-CA') <= until) &&
        (!needle ||
          a.leadName.toLowerCase().includes(needle) ||
          a.summary.toLowerCase().includes(needle) ||
          a.actor.toLowerCase().includes(needle)),
    )
  }, [all, f, q])
  const actors = useMemo(() => [...new Set(all.map((a) => a.actor))].sort(), [all])

  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE))
  const safePage = Math.min(page, totalPages)
  const visible = useMemo(
    () => rows.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [rows, safePage],
  )

  return (
    <>
      <PageHead
        title="Activity & Audit Log"
        sub="Who did what on every lead: calls, messages, visits, stage moves and sales"
      >
        <span className="text-[13px] text-ink-mute">
          <strong className="font-semibold text-ink">{rows.length}</strong> entries
        </span>
      </PageHead>

      <Card className="grid grid-cols-2 items-end gap-3 lg:grid-cols-6">
        <label className="col-span-2 flex flex-col gap-1 text-xs font-medium text-ink-mute">
          Search lead or action
          <span className="relative">
            <Search size={15} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-mute" />
            <input
              type="search"
              value={q}
              onChange={(e) => {
                setQ(e.target.value)
                setPage(1)
              }}
              placeholder="Search activity…"
              className="min-h-10 w-full rounded-[10px] border border-[#DCD5D1] bg-surface py-0 pr-3 pl-9 text-[13px] text-ink"
            />
          </span>
        </label>
        <Select wide label="Role" value={f.role} options={ROLES} onChange={set('role')} />
        <Select wide label="Task type" value={f.kind} options={KINDS} onChange={set('kind')} />
        <Select wide label="Person" value={f.who} options={['All', ...actors]} onChange={set('who')} />
        <Select wide label="Date" value={f.date} options={DATES} onChange={set('date')} />
        {f.date === 'Custom range' ? (
          <>
            <DayInput label="From" value={f.from} max={f.to} onChange={set('from')} />
            <DayInput label="To" value={f.to} min={f.from} onChange={set('to')} />
          </>
        ) : null}
      </Card>

      <Card className="p-0">
        {visible.length === 0 ? (
          <p className="m-0 px-5 py-8 text-center text-sm text-ink-mute">
            No activity recorded yet. Changes on leads, estimates, orders, and outreach will appear here.
          </p>
        ) : (
          <div className="divide-y divide-line-soft">
            {visible.map((a) => (
              <div key={a.id} className="flex flex-wrap items-start justify-between gap-3 px-5 py-3 text-[13px]">
                <div className="flex min-w-0 flex-col gap-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Pill tone="bg-chip text-ink-soft">{kindOf(a.type)}</Pill>
                    <a
                      href="#/lead"
                      onClick={(e) => {
                        e.preventDefault()
                        OPEN_LEAD.id = a.leadId
                        go('lead')
                      }}
                      className="font-semibold text-plum no-underline hover:underline"
                    >
                      {a.leadName}
                    </a>
                    <span className="text-ink">{a.summary}</span>
                  </div>
                  {a.detail ? <span className="text-xs text-ink-mute">{a.detail}</span> : null}
                </div>
                <div className="shrink-0 text-right text-xs text-ink-mute">
                  <span className="block font-medium text-ink-soft">{a.actor}</span>
                  {new Date(a.at).toLocaleString('en-IN', {
                    day: 'numeric',
                    month: 'short',
                    hour: 'numeric',
                    minute: '2-digit',
                  })}
                </div>
              </div>
            ))}
          </div>
        )}

        {totalPages > 1 ? (
          <div className="flex items-center justify-between border-t border-line-soft px-5 py-3 text-xs text-ink-mute">
            <span>
              Page {safePage} of {totalPages} ({rows.length} entries)
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage(safePage - 1)}
                className="min-h-8 cursor-pointer rounded-lg border border-line bg-surface px-3 font-semibold text-ink-soft disabled:opacity-50"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage(safePage + 1)}
                className="min-h-8 cursor-pointer rounded-lg border border-line bg-surface px-3 font-semibold text-ink-soft disabled:opacity-50"
              >
                Next
              </button>
            </div>
          </div>
        ) : null}
      </Card>
    </>
  )
}
