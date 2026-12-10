import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { ChevronDown, ShieldCheck, TriangleAlert } from 'lucide-react'
import type { Score } from '../data/score'
import { dayIso, type Period } from '../data/store'

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div className={`rounded-[14px] border border-line bg-surface p-5 ${className}`}>{children}</div>
  )
}

/**
 * A card that folds away behind its header's arrow; open or closed is kept per browser under `id`.
 * Used for filter panels and long settings sections, so nobody has to scroll past what they do not need.
 */
export function Collapsible({
  id,
  title,
  aside,
  children,
  className = '',
  defaultOpen = true,
}: {
  id: string
  title: ReactNode
  /** Shown beside the title whether open or closed, e.g. a match count or a summary. */
  aside?: ReactNode
  children: ReactNode
  className?: string
  defaultOpen?: boolean
}) {
  const key = `fold.${id}`
  const [open, setOpen] = useState(() => {
    const v = localStorage.getItem(key)
    return v === null ? defaultOpen : v === '1'
  })
  const toggle = () => {
    localStorage.setItem(key, open ? '0' : '1')
    setOpen(!open)
  }
  return (
    <div className="rounded-[14px] border border-line bg-surface">
      <div className="flex min-h-12 items-center gap-3 px-5 py-2.5">
        <button
          type="button"
          onClick={toggle}
          aria-expanded={open}
          className="flex min-w-0 cursor-pointer items-center gap-2 border-0 bg-transparent p-0 text-left text-[14px] font-semibold text-ink"
        >
          <ChevronDown size={16} aria-hidden="true" className={`shrink-0 text-ink-mute transition-transform ${open ? '' : '-rotate-90'}`} />
          {title}
        </button>
        {aside ? <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-x-3 text-[13px] text-ink-mute">{aside}</div> : null}
      </div>
      {open ? <div className={`border-t border-line-soft px-5 py-4 ${className}`}>{children}</div> : null}
    </div>
  )
}

export function CardHead({ title, aside }: { title: string; aside?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 pb-1">
      <h2 className="m-0 text-base font-semibold">{title}</h2>
      {aside ? <span className="text-[13px] text-ink-mute">{aside}</span> : null}
    </div>
  )
}

export function Stat({
  label,
  value,
  note,
  noteTone = 'mute',
  onOpen,
}: {
  label: string
  value: ReactNode
  note?: ReactNode
  noteTone?: 'mute' | 'good' | 'bad' | 'soft'
  /** Makes the whole card a link to the page behind the number. */
  onOpen?: () => void
}) {
  const tone = {
    mute: 'text-ink-mute',
    soft: 'text-ink-soft',
    good: 'text-good',
    bad: 'text-bad',
  }[noteTone]
  const body = (
    <Card className={`flex h-full flex-col gap-2 ${onOpen ? 'transition-colors group-hover:border-plum' : ''}`}>
      <span className="text-[13px] font-medium text-ink-mute">{label}</span>
      <span className="text-4xl font-bold tracking-[-0.02em] text-ink">{value}</span>
      {note ? <span className={`text-[13px] ${tone}`}>{note}</span> : null}
    </Card>
  )
  return onOpen ? (
    <a
      href="#"
      onClick={(e) => {
        e.preventDefault()
        onOpen()
      }}
      className="group block rounded-[14px] no-underline focus-visible:outline-2 focus-visible:outline-plum"
    >
      {body}
    </a>
  ) : (
    body
  )
}

export function Pill({ tone, children }: { tone: string; children: ReactNode }) {
  return (
    <span className={`whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold ${tone}`}>
      {children}
    </span>
  )
}

const AI_TONE = {
  Genuine: 'bg-[#DCF5E3] text-good',
  Doubtful: 'bg-[#FEF3C7] text-[#7A4A06]',
  'Not genuine': 'bg-[#FDE8E6] text-[#9A2A1C]',
}

/** The AI genuineness score as a pill: a warning for doubtful or not-genuine leads. Nothing until scored. */
export function AiBadge({ s }: { s?: Score }) {
  if (!s) return null
  const Icon = s.label === 'Genuine' ? ShieldCheck : TriangleAlert
  return (
    <span title={s.reasons.join('\n')} className="inline-flex w-fit">
      <Pill tone={`inline-flex items-center gap-1 ${AI_TONE[s.label]}`}>
        <Icon size={12} aria-hidden />
        {s.label} · {s.score}
        <span className="sr-only"> out of 100, AI genuineness score</span>
      </Pill>
    </span>
  )
}

export function StatusPill({ active }: { active: boolean }) {
  return (
    <Pill tone={active ? 'bg-[#DCF5E3] text-good' : 'bg-[#EFEEED] text-[#52504D]'}>
      {active ? 'Active' : 'Paused'}
    </Pill>
  )
}

/** Segmented control. One button per option, the chosen one raised. */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: T
  options: { id: T; label: string }[]
  onChange: (id: T) => void
}) {
  return (
    <div role="group" aria-label={label} className="flex gap-1 rounded-xl bg-chip p-1">
      {options.map((o) => {
        const on = o.id === value
        return (
          <button
            key={o.id}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(o.id)}
            className={`min-h-10 cursor-pointer rounded-[9px] border-0 px-4 text-[13px] ${
              on
                ? 'bg-surface font-semibold text-ink shadow-[0_1px_2px_rgba(0,0,0,0.08)]'
                : 'bg-transparent font-medium text-ink-soft'
            }`}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}

export function Select({
  label,
  value,
  options,
  onChange,
  wide = false,
}: {
  label: string
  value: string
  options: string[]
  onChange: (v: string) => void
  /** Fill the parent instead of the fixed 172px filter-row width. For selects
   *  laid out in a grid, where a clipped value would hide the choice. */
  wide?: boolean
}) {
  return (
    <label
      className={`flex flex-col gap-1 text-xs font-medium text-ink-mute ${
        wide ? 'w-full min-w-0' : 'w-[172px] shrink-0'
      }`}
    >
      {label}
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="min-h-10 w-full rounded-[10px] border border-[#DCD5D1] bg-surface px-2.5 text-[13px] text-ink"
      >
        {options.map((o) => (
          <option key={o}>{o}</option>
        ))}
      </select>
    </label>
  )
}

/** A date box that lines up with Select in a filter row, for the start and end of a custom range. */
export function DayInput({ label, value, onChange, min, max }: { label: string; value: string; onChange: (v: string) => void; min?: string; max?: string }) {
  return (
    <label className="flex w-full min-w-0 flex-col gap-1 text-xs font-medium text-ink-mute">
      {label}
      <input
        type="date"
        value={value}
        min={min || undefined}
        max={max || undefined}
        onChange={(e) => onChange(e.target.value)}
        className="min-h-10 w-full rounded-[10px] border border-[#DCD5D1] bg-surface px-2.5 text-[13px] text-ink"
      />
    </label>
  )
}

/**
 * A filter that looks like Select but takes several values: a dropdown of checkboxes.
 * value is the ticked options joined by commas; '' means none ticked, shown as "All".
 */
export function MultiSelect({
  label,
  value,
  options,
  onChange,
  wide = false,
}: {
  label: string
  value: string
  options: string[]
  onChange: (v: string) => void
  wide?: boolean
}) {
  const ref = useRef<HTMLDetailsElement>(null)
  const on = value ? value.split(',') : []
  // Close on a click outside or Escape, like a native select.
  useEffect(() => {
    const close = (e: Event) => {
      const d = ref.current
      if (d?.open && (e instanceof KeyboardEvent ? e.key === 'Escape' : !d.contains(e.target as Node))) d.open = false
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', close)
    }
  }, [])
  const toggle = (o: string) =>
    onChange(options.filter((x) => (x === o ? !on.includes(o) : on.includes(x))).join(','))
  return (
    <div className={`flex flex-col gap-1 text-xs font-medium text-ink-mute ${wide ? 'w-full min-w-0' : 'w-[172px] shrink-0'}`}>
      <span aria-hidden="true">{label}</span>
      <details ref={ref} className="relative">
        <summary
          aria-label={`${label}: ${on.length ? on.join(', ') : 'All'}`}
          className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-2 rounded-[10px] border border-[#DCD5D1] bg-surface px-2.5 text-[13px] font-normal text-ink [&::-webkit-details-marker]:hidden"
        >
          <span className="truncate">{on.length ? on.join(', ') : 'All'}</span>
          <svg width="10" height="6" viewBox="0 0 10 6" aria-hidden="true" className="shrink-0">
            <path d="M1 1l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.6" />
          </svg>
        </summary>
        <fieldset className="absolute top-[calc(100%+4px)] left-0 z-20 m-0 flex min-w-full flex-col gap-0.5 rounded-[10px] border border-[#DCD5D1] bg-surface p-1.5 shadow-[0_6px_20px_rgba(0,0,0,0.12)]">
          <legend className="sr-only">{label}</legend>
          {options.map((o) => (
            <label key={o} className="flex min-h-9 cursor-pointer items-center gap-2 whitespace-nowrap rounded-md px-2 text-[13px] font-normal text-ink hover:bg-well">
              <input type="checkbox" checked={on.includes(o)} onChange={() => toggle(o)} className="h-4 w-4 cursor-pointer accent-rail" />
              {o}
            </label>
          ))}
          {on.length ? (
            <button type="button" onClick={() => onChange('')} className="mt-0.5 min-h-8 cursor-pointer rounded-md border-0 bg-transparent px-2 text-left text-xs font-semibold text-plum underline">
              Show all
            </button>
          ) : null}
        </fieldset>
      </details>
    </div>
  )
}

export function Bar({ width, color = 'var(--color-plum)' }: { width: string; color?: string }) {
  return (
    <span className="block h-2 overflow-hidden rounded-[4px] bg-line-soft">
      <span className="block h-2 rounded-[4px]" style={{ width, background: color }} />
    </span>
  )
}

export function Avatar({ initials, bg }: { initials: string; bg: string }) {
  return (
    <span
      aria-hidden="true"
      className="flex h-6 w-6 items-center justify-center rounded-full text-[10px] font-bold text-white"
      style={{ background: bg }}
    >
      {initials}
    </span>
  )
}

export function Toast({
  text,
  onDismiss,
  action,
}: {
  text: string
  onDismiss: () => void
  /** An optional button before Dismiss, such as Undo. */
  action?: { label: string; run: () => void }
}) {
  return (
    <div
      role="status"
      className="fixed bottom-6 left-1/2 z-20 flex -translate-x-1/2 items-center gap-3 rounded-xl bg-ink px-4 py-3 text-sm text-white shadow-lg"
    >
      {text}
      {action ? (
        <button
          type="button"
          onClick={action.run}
          className="min-h-8 cursor-pointer rounded-md border-0 bg-white/15 px-2.5 text-[13px] font-semibold text-white"
        >
          {action.label}
        </button>
      ) : null}
      <button
        type="button"
        onClick={onDismiss}
        className="min-h-8 cursor-pointer border-0 bg-transparent text-[13px] font-semibold text-[#E5D7DA]"
      >
        Dismiss
      </button>
    </div>
  )
}

export function PageHead({
  title,
  sub,
  children,
}: {
  title: string
  sub?: ReactNode
  children?: ReactNode
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="m-0 text-[26px] font-bold tracking-[-0.01em]">{title}</h1>
        {sub ? <p className="mt-1.5 mb-0 text-sm text-ink-mute">{sub}</p> : null}
      </div>
      {/* Bottom-aligned: a labelled select (label above its box) lines up with buttons beside it. */}
      {children ? <div className="flex flex-wrap items-end gap-2.5">{children}</div> : null}
    </header>
  )
}

export type { Period }

/** Close an open popover on a click outside `ref` or on Escape. */
export function useDismiss(ref: RefObject<HTMLElement | null>, open: boolean, close: () => void, also?: RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!open) return
    // `also`: a part rendered elsewhere (a portal) that counts as inside.
    const down = (e: MouseEvent) =>
      ref.current && !ref.current.contains(e.target as Node) && !also?.current?.contains(e.target as Node) && close()
    const key = (e: KeyboardEvent) => e.key === 'Escape' && close()
    document.addEventListener('mousedown', down)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('mousedown', down)
      document.removeEventListener('keydown', key)
    }
  }, [open, close, ref, also])
}

/**
 * Today / This week / This month / All time / Custom chip group, shared by the dashboards and reports.
 * Sits at the right edge of the page head; Custom opens a small pop-up with the start and end date,
 * so the chips never move.
 */
export function PeriodChips({
  value,
  onChange,
}: {
  value: Period
  onChange: (p: Period) => void
}) {
  const custom = value.includes('~')
  const [from, to] = custom ? value.split('~') : ['', '']
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState({ from: '', to: '' })
  const box = useRef<HTMLDivElement>(null)
  const close = useCallback(() => setOpen(false), [])
  useDismiss(box, open, close)
  const chip = (on: boolean) =>
    `min-h-10 cursor-pointer whitespace-nowrap rounded-[9px] border-0 px-4 text-[13px] ${
      on ? 'bg-surface font-semibold text-ink shadow-[0_1px_2px_rgba(0,0,0,0.08)]' : 'bg-transparent font-medium text-ink-soft'
    }`
  const day = 'min-h-10 w-full rounded-[10px] border border-[#DCD5D1] bg-surface px-2.5 text-[13px] text-ink'
  const short = (d: string) => (d ? new Date(d + 'T00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '…')
  const openCustom = () => {
    setDraft(custom ? { from, to } : { from: dayIso(-6), to: dayIso() })
    setOpen(true)
  }
  return (
    <div ref={box} className="relative ml-auto">
      <div role="group" aria-label="Time period" className="flex gap-1 rounded-xl bg-chip p-1">
        {(
          [
            ['today', 'Today'],
            ['week', 'This week'],
            ['month', 'This month'],
            ['all', 'All time'],
          ] as [Period, string][]
        ).map(([id, label]) => (
          <button key={id} type="button" aria-pressed={id === value} onClick={() => onChange(id)} className={chip(id === value)}>
            {label}
          </button>
        ))}
        <button type="button" aria-pressed={custom} aria-expanded={open} aria-haspopup="dialog" onClick={openCustom} className={chip(custom)}>
          {custom ? `${short(from)} – ${short(to)}` : 'Custom'}
        </button>
      </div>
      {open ? (
        <form
          role="dialog"
          aria-label="Custom date range"
          onSubmit={(e) => {
            e.preventDefault()
            if (draft.from && draft.to && draft.from > draft.to) return
            onChange(`${draft.from}~${draft.to}`)
            setOpen(false)
          }}
          className="absolute top-full right-0 z-30 mt-2 flex w-[280px] flex-col gap-3 rounded-xl border border-line bg-surface p-4 shadow-xl"
        >
          <span className="text-[13px] font-semibold text-ink">Custom range</span>
          <label className="flex flex-col gap-1 text-xs font-medium text-ink-mute">
            From
            <input type="date" required autoFocus value={draft.from} max={draft.to || undefined} onChange={(e) => setDraft({ ...draft, from: e.target.value })} className={day} />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-ink-mute">
            To
            <input type="date" required value={draft.to} min={draft.from || undefined} onChange={(e) => setDraft({ ...draft, to: e.target.value })} className={day} />
          </label>
          {draft.from && draft.to && draft.from > draft.to ? <p role="alert" className="m-0 text-xs text-bad">The start date must be on or before the end date.</p> : null}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={close} className="min-h-9 cursor-pointer rounded-lg border border-[#DCD5D1] bg-surface px-3 text-[13px] font-semibold text-ink-soft">
              Cancel
            </button>
            <button type="submit" className="min-h-9 cursor-pointer rounded-lg border-0 bg-rail px-3.5 text-[13px] font-semibold text-white">
              Apply
            </button>
          </div>
        </form>
      ) : null}
    </div>
  )
}
