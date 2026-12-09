import { useState } from 'react'
import { Sparkles, Copy, Check } from 'lucide-react'
import { Card, CardHead, Pill, Select } from './ui'
import { analyzeLead, getCachedCopilot } from '../data/copilot'
import { getProfile, logActivity, scheduleOccasionTask, updateProfile } from '../data/crm'
import type { Lead } from '../data/types'
import { waLink } from '../data/store'
import type { CopilotResult } from '../../server/copilot'

const OCCASIONS = ['—', 'Bridal', 'Engagement', 'Anniversary', 'Festive', 'Gifting', 'Daily wear']
const BUDGETS = ['—', 'Under ₹50K', '₹50K – ₹1.5L', '₹1.5L – ₹3L', '₹3L – ₹6L', '₹6L+']


export function CopilotCard({
  lead,
  onApplyCollection,
  onToast,
}: {
  lead: Lead
  onApplyCollection: (col: string) => void
  onToast: (msg: string) => void
}) {
  const [data, setData] = useState<CopilotResult | null>(() => getCachedCopilot(lead))
  const [busy, setBusy] = useState(false)
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null)

  const run = async () => {
    setBusy(true)
    try {
      const res = await analyzeLead(lead)
      setData(res)
      logActivity({
        leadId: lead.id,
        leadName: lead.name,
        actor: lead.rep,
        type: 'copilot',
        summary: 'Generated AI chat summary & reply drafts',
      })
    } catch (e) {
      onToast((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const applyExtracted = () => {
    if (!data) return
    const { collection, occasion, budget } = data.extracted
    if (collection) onApplyCollection(collection)
    updateProfile(
      lead.id,
      lead.name,
      {
        ...(occasion ? { occasion } : {}),
        ...(budget ? { budget } : {}),
      },
      lead.rep,
    )
    onToast('Applied extracted details to this lead.')
  }

  const copyReply = (idx: number, text: string) => {
    navigator.clipboard.writeText(text).then(
      () => {
        setCopiedIdx(idx)
        setTimeout(() => setCopiedIdx((c) => (c === idx ? null : c)), 1500)
        onToast('Reply copied to clipboard.')
      },
      () => onToast('Could not copy reply.'),
    )
  }

  return (
    <Card className="flex flex-col gap-3">
      <CardHead
        title="AI Co-Pilot"
        aside={
          <button
            type="button"
            onClick={run}
            disabled={busy}
            className="inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 text-xs font-semibold text-plum disabled:opacity-50"
          >
            <Sparkles size={13} />
            {busy ? 'Analyzing…' : data ? 'Refresh' : 'Summarize & draft replies'}
          </button>
        }
      />

      {!data ? (
        <p className="m-0 text-[13px] text-ink-mute">
          Summarize this lead&apos;s messages, extract occasion/budget/visit intent, and generate ready-to-send replies.
        </p>
      ) : (
        <>
          <ul className="m-0 flex flex-col gap-1 pl-4 text-[13px] text-ink">
            {data.summary.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>

          <div className="flex flex-wrap items-center gap-2 rounded-[10px] bg-well px-3 py-2 text-xs">
            {data.extracted.occasion ? <Pill tone="bg-surface text-ink">Occasion: {data.extracted.occasion}</Pill> : null}
            {data.extracted.budget ? <Pill tone="bg-surface text-ink">Budget: {data.extracted.budget}</Pill> : null}
            {data.extracted.visitIntent ? <Pill tone="bg-surface text-plum">{data.extracted.visitIntent}</Pill> : null}
            {(data.extracted.occasion || data.extracted.budget || data.extracted.collection) ? (
              <button
                type="button"
                onClick={applyExtracted}
                className="ml-auto cursor-pointer border-0 bg-transparent p-0 text-xs font-semibold text-plum underline"
              >
                Apply to lead
              </button>
            ) : null}
          </div>

          <div className="flex flex-col gap-2">
            <span className="text-xs font-semibold text-ink-mute">Suggested replies</span>
            {data.replies.map((r, i) => (
              <div key={r.tone} className="flex flex-col gap-1.5 rounded-[10px] border border-line-soft bg-[#FAF8F7] p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-plum">{r.tone}</span>
                  <span className="flex gap-1.5">
                    <a
                      href={waLink(lead.phone, r.text)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center rounded-md border border-line bg-surface px-2 py-0.5 text-[11px] font-semibold text-plum no-underline"
                    >
                      WhatsApp
                    </a>
                    <button
                      type="button"
                      onClick={() => copyReply(i, r.text)}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-line bg-surface px-2 py-0.5 text-[11px] font-semibold text-ink-soft"
                    >
                      {copiedIdx === i ? <Check size={12} /> : <Copy size={12} />}
                      {copiedIdx === i ? 'Copied' : 'Copy'}
                    </button>
                  </span>
                </div>
                <p className="m-0 text-[13px] leading-snug text-ink">{r.text}</p>
              </div>
            ))}
          </div>
        </>
      )}
    </Card>
  )
}

/** What the lead is buying for and how much they mean to spend. */
export function WishlistCard({ lead }: { lead: Lead }) {
  const profile = getProfile(lead.id)
  return (
    <Card className="flex flex-col gap-3">
      <CardHead title="Occasion & budget" />
      <div className="grid gap-3 sm:grid-cols-2">
        <Select
          label="Occasion"
          wide
          value={profile.occasion || '—'}
          options={OCCASIONS}
          onChange={(v) => updateProfile(lead.id, lead.name, { occasion: v === '—' ? '' : v }, lead.rep)}
        />
        <Select
          label="Budget range"
          wide
          value={profile.budget || '—'}
          options={BUDGETS}
          onChange={(v) => updateProfile(lead.id, lead.name, { budget: v === '—' ? '' : v }, lead.rep)}
        />
      </div>
    </Card>
  )
}

/** Birthday and anniversary as rows of the contact card; each saved date books a reminder 14 days before and shows on the Calendar every year. */
export function KeyDateRows({ lead, onToast, editable }: { lead: Lead; onToast: (msg: string) => void; editable: boolean }) {
  const profile = getProfile(lead.id)
  const saveOccasion = (field: 'birthday' | 'anniversary', label: string, val: string) => {
    // The anniversary replaces the old wedding-date field: saving it clears that.
    updateProfile(lead.id, lead.name, field === 'anniversary' ? { anniversary: val, weddingDate: '' } : { [field]: val }, lead.rep)
    if (val) {
      const rem = scheduleOccasionTask(lead.name, label, val, lead.rep)
      onToast(rem ? `${label} saved. Reminder task scheduled for ${rem}.` : `${label} saved.`)
    } else onToast(`${label} cleared.`)
  }
  return (
    <>
      {(
        [
          ['birthday', 'Birthday', profile.birthday ?? ''],
          ['anniversary', 'Anniversary', profile.anniversary || profile.weddingDate || ''],
        ] as const
      ).map(([field, label, val]) => (
        <div key={field} className="grid items-center gap-3 border-t border-line-soft py-2.5 [grid-template-columns:minmax(110px,150px)_1fr_auto]">
          <dt className={`text-[13px] ${val ? 'text-ink-mute' : 'text-plum'}`}>{label}</dt>
          <dd className="m-0 min-w-0 text-[13px] font-medium text-ink">
            <input
              type="date"
              aria-label={label}
              value={val}
              disabled={!editable}
              onChange={(e) => saveOccasion(field, label, e.target.value)}
              className="min-h-8 rounded-lg border border-line bg-surface px-2 text-[13px] text-ink disabled:border-transparent disabled:bg-transparent"
            />
          </dd>
          <span className="whitespace-nowrap rounded-md bg-chip px-2 py-0.5 text-[11px] font-medium text-ink-soft">{val ? 'Reminder 14 days before' : 'Not shared yet'}</span>
        </div>
      ))}
    </>
  )
}
