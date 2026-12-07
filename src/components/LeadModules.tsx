import { useState } from 'react'
import { Sparkles, Copy, Check, Gem, FileText, Gift } from 'lucide-react'
import { Card, CardHead, Pill, Select } from './ui'
import { analyzeLead, getCachedCopilot } from '../data/copilot'
import {
  ORDER_STAGES,
  addCustomOrder,
  addEstimate,
  getCatalogue,
  getEstimates,
  getOrders,
  getProfile,
  getRates,
  getServices,
  logActivity,
  saveRates,
  saveService,
  SERVICE_KINDS,
  type Estimate,
  type Service,
  scheduleOccasionTask,
  toggleWishlistItem,
  updateOrderStage,
  updateProfile,
  type OrderStage,
} from '../data/crm'
import type { Lead } from '../data/types'
import { inr } from '../lib/format'
import { waLink } from '../data/store'
import { SESSION } from '../data/auth'
import type { CopilotResult } from '../../server/copilot'

const OCCASIONS = ['—', 'Bridal', 'Engagement', 'Anniversary', 'Festive', 'Gifting', 'Daily wear']
const BUDGETS = ['—', 'Under ₹50K', '₹50K – ₹1.5L', '₹1.5L – ₹3L', '₹3L – ₹6L', '₹6L+']
const METALS = ['—', '22K Yellow Gold', '18K Rose Gold', '18K White Gold', 'Platinum']

const INPUT = 'min-h-9 w-full rounded-lg border border-[#DCD5D1] bg-surface px-2.5 text-[13px] text-ink'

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

export function WishlistCard({
  lead,
  onToast,
}: {
  lead: Lead
  onToast: (msg: string) => void
}) {
  const profile = getProfile(lead.id)
  const catalogue = getCatalogue()
  const [pickOpen, setPickOpen] = useState(false)

  const pickedItems = catalogue.filter((c) => profile.wishlist.includes(c.id))

  const first = lead.name.split(/\s+/)[0] || 'there'
  const lines = pickedItems.map(
    (c, i) => `${i + 1}. ${c.name} (${c.sku}) — ${c.metal}, ~${c.weight}, approx ${inr(c.approxPrice)}`,
  )
  const msg = `Hi ${first}, here is your curated Selverra lookbook:\n\n${lines.join('\n')}\n\nLet us know which pieces you'd like reserved for a private showroom viewing!`
  const copyLookbook = () => {
    navigator.clipboard.writeText(msg).then(
      () => onToast('WhatsApp lookbook message copied.'),
      () => onToast('Could not copy lookbook.'),
    )
  }

  return (
    <Card className="flex flex-col gap-3">
      <CardHead
        title="Product interest & wishlist"
        aside={
          <button
            type="button"
            onClick={() => setPickOpen((v) => !v)}
            className="inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-lg border border-line bg-surface px-2.5 text-xs font-semibold text-ink"
          >
            <Gem size={13} />
            {pickOpen ? 'Done' : '+ Tag designs'}
          </button>
        }
      />

      <div className="grid gap-3 sm:grid-cols-3">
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
        <Select
          label="Preferred metal"
          wide
          value={profile.metal || '—'}
          options={METALS}
          onChange={(v) => updateProfile(lead.id, lead.name, { metal: v === '—' ? '' : v }, lead.rep)}
        />
      </div>

      {pickOpen ? (
        <div className="grid gap-2 rounded-[10px] border border-line-soft bg-[#FAF8F7] p-3 sm:grid-cols-2">
          {catalogue.map((item) => {
            const on = profile.wishlist.includes(item.id)
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => toggleWishlistItem(lead.id, lead.name, item.id, lead.rep)}
                className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left text-xs ${
                  on ? 'border-plum bg-surface font-semibold text-ink' : 'border-line bg-surface/60 text-ink-soft'
                }`}
              >
                <span className="min-w-0 truncate">
                  {on ? '✓ ' : '+ '}
                  {item.name}
                </span>
                <span className="shrink-0 text-ink-mute">{inr(item.approxPrice)}</span>
              </button>
            )
          })}
        </div>
      ) : null}

      {pickedItems.length > 0 ? (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap gap-2">
            {pickedItems.map((item) => (
              <span
                key={item.id}
                className="inline-flex items-center gap-2 rounded-lg border border-line bg-well px-2.5 py-1.5 text-xs"
              >
                <span className="font-semibold text-ink">{item.name}</span>
                <span className="text-ink-mute">{item.sku}</span>
                <button
                  type="button"
                  onClick={() => toggleWishlistItem(lead.id, lead.name, item.id, lead.rep)}
                  aria-label={`Remove ${item.name}`}
                  className="cursor-pointer border-0 bg-transparent p-0 text-ink-mute hover:text-bad"
                >
                  ×
                </button>
              </span>
            ))}
          </div>
          <button
            type="button"
            onClick={copyLookbook}
            className="inline-flex min-h-9 w-fit cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-xs font-semibold text-plum"
          >
            <Copy size={13} />
            Copy WhatsApp lookbook ({pickedItems.length} {pickedItems.length === 1 ? 'piece' : 'pieces'})
          </button>
          <a
            href={waLink(lead.phone, msg)}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-9 w-fit items-center rounded-lg border border-line bg-surface px-3 text-xs font-semibold text-plum no-underline"
          >
            Send on WhatsApp
          </a>
        </div>
      ) : (
        <p className="m-0 text-xs text-ink-mute">No designs tagged yet. Tag pieces to build a shareable lookbook.</p>
      )}
    </Card>
  )
}

export function EstimatesOrdersCard({
  lead,
  onToast,
}: {
  lead: Lead
  onToast: (msg: string) => void
}) {
  const estimates = getEstimates(lead.id)
  const orders = getOrders(lead.id)
  const [mode, setMode] = useState<'none' | 'estimate' | 'order'>('none')

  const [item, setItem] = useState('')
  // The rate starts from today's saved rate for the metal, when an owner or manager has set one.
  const rateFor = (m: string) => String(getRates()?.perGram[m] ?? '')
  const [metal, setMetalState] = useState('22K Yellow Gold')
  const [weight, setWeight] = useState('25')
  const [rate, setRate] = useState(() => rateFor('22K Yellow Gold'))
  const setMetal = (m: string) => {
    setMetalState(m)
    setRate(rateFor(m) || rate)
  }
  const rates = getRates()
  const staff = SESSION.user!.role === 'owner' || SESSION.user!.role === 'manager'
  const [making, setMaking] = useState('22000')

  const [ordTitle, setOrdTitle] = useState('')
  const [ordDue, setOrdDue] = useState('')
  const [ordAdv, setOrdAdv] = useState('')
  const [ordTotal, setOrdTotal] = useState('')

  const previewTotal = Math.round(((Number(weight) || 0) * (Number(rate) || 0) + (Number(making) || 0)) * 1.03)

  const saveEst = () => {
    if (!item.trim()) return
    addEstimate(
      {
        leadId: lead.id,
        item: item.trim(),
        metal,
        weightGrams: Number(weight) || 0,
        ratePerGram: Number(rate) || 0,
        makingCharges: Number(making) || 0,
        gstPct: 3,
      },
      lead.name,
      lead.rep,
    )
    setItem('')
    setMode('none')
    onToast('Price estimate saved.')
  }

  const saveOrder = () => {
    if (!ordTitle.trim()) return
    addCustomOrder(
      {
        leadId: lead.id,
        title: ordTitle.trim(),
        stage: 'Advance Paid',
        dueDate: ordDue,
        advance: Number(ordAdv) || 0,
        total: Number(ordTotal) || 0,
        notes: '',
      },
      lead.name,
      lead.rep,
    )
    setOrdTitle('')
    setOrdDue('')
    setOrdAdv('')
    setOrdTotal('')
    setMode('none')
    onToast('Custom order created.')
  }

  return (
    <Card className="flex flex-col gap-3">
      <CardHead
        title="Estimates & custom orders"
        aside={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setMode(mode === 'estimate' ? 'none' : 'estimate')}
              className="inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-lg border border-line bg-surface px-2.5 text-xs font-semibold text-ink"
            >
              <FileText size={13} />
              + Estimate
            </button>
            <button
              type="button"
              onClick={() => setMode(mode === 'order' ? 'none' : 'order')}
              className="inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-lg border border-line bg-surface px-2.5 text-xs font-semibold text-plum"
            >
              + Custom order
            </button>
          </div>
        }
      />

      {mode === 'estimate' ? (
        <div className="grid gap-2.5 rounded-[10px] border border-line bg-[#FAF8F7] p-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-xs font-medium text-ink-mute sm:col-span-2">
            Item / design
            <input value={item} onChange={(e) => setItem(e.target.value)} placeholder="e.g. Polki Bridal Choker" className={INPUT} />
          </label>
          <Select label="Metal" wide value={metal} options={METALS.slice(1)} onChange={setMetal} />
          <label className="flex flex-col gap-1 text-xs font-medium text-ink-mute">
            Weight (g)
            <input type="number" value={weight} onChange={(e) => setWeight(e.target.value)} className={INPUT} />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-ink-mute">
            Rate / g (₹)
            <input type="number" value={rate} onChange={(e) => setRate(e.target.value)} className={INPUT} />
            <span className="font-normal">
              {rates?.perGram[metal] ? `Today's rate set ${rates.day} by ${rates.by}` : 'No saved rate for this metal'}
              {staff && Number(rate) > 0 && Number(rate) !== rates?.perGram[metal] ? (
                <button
                  type="button"
                  onClick={() => {
                    const err = saveRates({ [metal]: Number(rate) }, SESSION.user!.name)
                    onToast(err ?? `Today's ${metal} rate saved for everyone.`)
                  }}
                  className="ml-1.5 cursor-pointer border-0 bg-transparent p-0 font-semibold text-plum underline"
                >
                  Save as today's rate
                </button>
              ) : null}
            </span>
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-ink-mute">
            Making charges (₹)
            <input type="number" value={making} onChange={(e) => setMaking(e.target.value)} className={INPUT} />
          </label>
          <div className="flex items-center justify-between gap-2 sm:col-span-2">
            <span className="text-xs font-semibold text-ink">Total (incl. 3% GST): {inr(previewTotal)}</span>
            <button
              type="button"
              onClick={saveEst}
              className="min-h-9 cursor-pointer rounded-lg border-0 bg-rail px-3.5 text-xs font-semibold text-white"
            >
              Save estimate
            </button>
          </div>
        </div>
      ) : null}

      {mode === 'order' ? (
        <div className="grid gap-2.5 rounded-[10px] border border-line bg-[#FAF8F7] p-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-xs font-medium text-ink-mute sm:col-span-2">
            Custom order description
            <input value={ordTitle} onChange={(e) => setOrdTitle(e.target.value)} placeholder="e.g. Custom 18K Rose Gold Solitaire Ring (Size 13)" className={INPUT} />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-ink-mute">
            Delivery date
            <input type="date" value={ordDue} onChange={(e) => setOrdDue(e.target.value)} className={INPUT} />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-ink-mute">
            Advance paid (₹)
            <input type="number" value={ordAdv} onChange={(e) => setOrdAdv(e.target.value)} className={INPUT} />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-ink-mute">
            Total order value (₹)
            <input type="number" value={ordTotal} onChange={(e) => setOrdTotal(e.target.value)} className={INPUT} />
          </label>
          <div className="flex items-end justify-end">
            <button
              type="button"
              onClick={saveOrder}
              className="min-h-9 cursor-pointer rounded-lg border-0 bg-rail px-3.5 text-xs font-semibold text-white"
            >
              Create custom order
            </button>
          </div>
        </div>
      ) : null}

      {estimates.length > 0 ? (
        <div className="flex flex-col gap-2">
          <span className="text-xs font-semibold text-ink-mute">Saved estimates</span>
          {estimates.map((e) => (
            <div key={e.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-well px-3 py-2 text-[13px]">
              <div>
                <span className="font-semibold text-ink">{e.item}</span>
                <span className="block text-xs text-ink-mute">
                  {e.weightGrams}g {e.metal} · +{e.gstPct}% GST
                </span>
              </div>
              <span className="flex items-center gap-2.5">
                <span className="font-bold text-plum">{inr(e.total)}</span>
                <button
                  type="button"
                  onClick={() => printEstimate(e, lead)}
                  className="cursor-pointer border-0 bg-transparent p-0 text-xs font-semibold text-plum underline"
                >
                  Print / PDF
                </button>
                <a
                  href={waLink(
                    lead.phone,
                    `Hi ${lead.name.split(/\s+/)[0]}, here is your estimate from Selverra for ${e.item}: ${e.weightGrams} g ${e.metal} at ${inr(e.ratePerGram)}/g, making charges ${inr(e.makingCharges)}, plus ${e.gstPct}% GST. Total ${inr(e.total)}. The final price follows the gold rate on the day of purchase.`,
                  )}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs font-semibold text-plum underline"
                >
                  WhatsApp
                </a>
              </span>
            </div>
          ))}
        </div>
      ) : null}

      {orders.length > 0 ? (
        <div className="flex flex-col gap-2">
          <span className="text-xs font-semibold text-ink-mute">Made-to-order pipeline</span>
          {orders.map((o) => (
            <div key={o.id} className="flex flex-col gap-2 rounded-lg border border-line-soft bg-[#FAF8F7] p-3 text-[13px]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-ink">{o.title}</span>
                <span className="text-xs text-ink-mute">
                  {o.dueDate ? `Due ${o.dueDate}` : 'No due date'} · Adv {inr(o.advance)} / {inr(o.total)}
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {ORDER_STAGES.map((st: OrderStage) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => {
                      updateOrderStage(o.id, st, lead.name, lead.rep)
                      onToast(`Order moved to ${st}.`)
                    }}
                    className={`cursor-pointer rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                      o.stage === st
                        ? 'border-plum bg-plum text-white'
                        : 'border-line bg-surface text-ink-soft hover:border-plum'
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : null}

      {estimates.length === 0 && orders.length === 0 && mode === 'none' ? (
        <p className="m-0 text-xs text-ink-mute">No quotes or bespoke orders yet.</p>
      ) : null}
    </Card>
  )
}

export function LtvOccasionsCard({
  lead,
  onToast,
}: {
  lead: Lead
  onToast: (msg: string) => void
}) {
  const profile = getProfile(lead.id)
  const [editing, setEditing] = useState(false)
  const [spend, setSpend] = useState(String(profile.totalSpend || 0))
  const [refs, setRefs] = useState(String(profile.referrals || 0))

  const saveOccasion = (field: 'birthday' | 'anniversary' | 'weddingDate', label: string, val: string) => {
    updateProfile(lead.id, lead.name, { [field]: val }, lead.rep)
    if (val) {
      const rem = scheduleOccasionTask(lead.name, label, val, lead.rep)
      onToast(rem ? `${label} saved. Reminder task scheduled for ${rem}.` : `${label} saved.`)
    }
  }

  return (
    <Card className="flex flex-col gap-3">
      <CardHead
        title="Customer LTV & occasions"
        aside={
          <button
            type="button"
            onClick={() => {
              if (editing) {
                updateProfile(
                  lead.id,
                  lead.name,
                  { totalSpend: Number(spend) || 0, referrals: Number(refs) || 0 },
                  lead.rep,
                )
                onToast('LTV updated.')
              }
              setEditing(!editing)
            }}
            className="cursor-pointer border-0 bg-transparent p-0 text-xs font-semibold text-plum underline"
          >
            {editing ? 'Save' : 'Edit LTV'}
          </button>
        }
      />

      <div className="grid grid-cols-2 gap-2.5">
        <div className="rounded-[10px] bg-well p-2.5">
          <span className="block text-[11px] text-ink-mute">Lifetime spend</span>
          {editing ? (
            <input type="number" value={spend} onChange={(e) => setSpend(e.target.value)} className={`${INPUT} mt-1`} />
          ) : (
            <span className="text-base font-bold text-good">{inr(profile.totalSpend || 0)}</span>
          )}
        </div>
        <div className="rounded-[10px] bg-well p-2.5">
          <span className="block text-[11px] text-ink-mute">Referrals</span>
          {editing ? (
            <input type="number" value={refs} onChange={(e) => setRefs(e.target.value)} className={`${INPUT} mt-1`} />
          ) : (
            <span className="text-base font-bold text-ink">{profile.referrals || 0}</span>
          )}
        </div>
      </div>

      <div className="flex flex-col gap-2 border-t border-line-soft pt-2.5 text-xs">
        <span className="flex items-center gap-1.5 font-semibold text-ink-mute">
          <Gift size={13} />
          Key dates (auto-creates reminder 14 days prior)
        </span>
        {(
          [
            ['birthday', 'Birthday', profile.birthday ?? ''],
            ['anniversary', 'Anniversary', profile.anniversary ?? ''],
            ['weddingDate', 'Wedding date', profile.weddingDate ?? ''],
          ] as const
        ).map(([field, label, val]) => (
          <label key={field} className="flex items-center justify-between gap-2">
            <span className="text-ink-soft">{label}</span>
            <input
              type="date"
              value={val}
              onChange={(e) => saveOccasion(field, label, e.target.value)}
              className="min-h-8 rounded-lg border border-line bg-surface px-2 text-xs text-ink"
            />
          </label>
        ))}
      </div>
    </Card>
  )
}

const esc = (x: unknown) => String(x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

/** A one-page quote in a new window, ready to print or save as PDF from the browser's print dialog. */
function printEstimate(e: Estimate, lead: Lead) {
  const gold = e.weightGrams * e.ratePerGram
  const sub = gold + e.makingCharges
  const rows: [string, string][] = [
    [`${esc(e.metal)}: ${e.weightGrams} g × ${inr(e.ratePerGram)}/g`, inr(gold)],
    ['Making charges', inr(e.makingCharges)],
    [`GST ${e.gstPct}%`, inr(e.total - sub)],
  ]
  const w = window.open('', '_blank')
  if (!w) return
  w.document.write(`<!doctype html><title>Estimate · ${esc(lead.name)}</title>
<style>body{font:14px/1.5 system-ui,sans-serif;color:#2B2724;max-width:640px;margin:40px auto;padding:0 24px}
h1{font:600 28px Georgia,serif;margin:0}table{width:100%;border-collapse:collapse;margin:24px 0}
td{padding:10px 0;border-bottom:1px solid #E2DCD8}td:last-child{text-align:right}.t td{font-weight:700;font-size:16px;border:0}
.m{color:#6B6460;font-size:12px}</style>
<h1>Selverra</h1><p class="m">Price estimate · ${new Date(e.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}</p>
<p><strong>${esc(lead.name)}</strong><br>${esc(lead.phone === 'No phone' ? '' : lead.phone)}</p>
<p><strong>${esc(e.item)}</strong></p>
<table>${rows.map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join('')}<tr class="t"><td>Total</td><td>${inr(e.total)}</td></tr></table>
<p class="m">An estimate, not a bill. The final price follows the gold rate and the weight on the day of purchase.</p>`)
  w.document.close()
  w.focus()
  w.print()
}

const KIND_HINT: Record<Service['kind'], { amount: string; status: string[]; due: string }> = {
  'Repair / resizing': { amount: 'Charge (₹)', status: ['Received', 'In workshop', 'Ready', 'Handed back'], due: 'Ready by' },
  'Old gold exchange': { amount: 'Credit given (₹)', status: ['Credit open', 'Credit used'], due: 'Valid till' },
  'Savings scheme': { amount: 'Monthly instalment (₹)', status: Array.from({ length: 12 }, (_, i) => `${i} of 11 paid`), due: 'Matures on' },
}

/** Repairs, old-gold exchanges and savings schemes, so a repeat customer's history is on hand at the counter. */
export function ServicesCard({ lead, onToast }: { lead: Lead; onToast: (msg: string) => void }) {
  const list = getServices(lead.id)
  const blank = { kind: SERVICE_KINDS[0] as Service['kind'], title: '', amount: '', status: KIND_HINT[SERVICE_KINDS[0]].status[0], due: '' }
  const [f, setF] = useState<typeof blank | null>(null)
  const add = () => {
    if (!f || !f.title.trim()) return
    const err = saveService({ leadId: lead.id, kind: f.kind, title: f.title.trim(), amount: Number(f.amount) || 0, status: f.status, due: f.due }, lead.name, SESSION.user!.name)
    if (err) return onToast(err)
    setF(null)
    onToast(`${f.kind} saved.`)
  }
  const move = (x: Service, status: string) => {
    const err = saveService({ ...x, status }, lead.name, SESSION.user!.name)
    onToast(err ?? `${x.title}: ${status}.`)
  }
  return (
    <Card className="flex flex-col gap-3">
      <CardHead
        title="Repairs, exchange & schemes"
        aside={
          <button
            type="button"
            onClick={() => setF(f ? null : blank)}
            className="inline-flex min-h-8 cursor-pointer items-center rounded-lg border border-line bg-surface px-2.5 text-xs font-semibold text-ink"
          >
            {f ? 'Cancel' : '+ Add'}
          </button>
        }
      />
      {f ? (
        <div className="grid gap-2.5 rounded-[10px] border border-line bg-[#FAF8F7] p-3 sm:grid-cols-2">
          <Select
            label="Kind"
            wide
            value={f.kind}
            options={[...SERVICE_KINDS]}
            onChange={(k) => setF({ ...f, kind: k as Service['kind'], status: KIND_HINT[k as Service['kind']].status[0] })}
          />
          <label className="flex flex-col gap-1 text-xs font-medium text-ink-mute">
            What
            <input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="e.g. Resize ring to 14 · or 18 g old chain" className={INPUT} />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-ink-mute">
            {KIND_HINT[f.kind].amount}
            <input type="number" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} className={INPUT} />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-ink-mute">
            {KIND_HINT[f.kind].due}
            <input type="date" value={f.due} onChange={(e) => setF({ ...f, due: e.target.value })} className={INPUT} />
          </label>
          <button type="button" onClick={add} className="min-h-9 w-fit cursor-pointer rounded-lg border-0 bg-rail px-3.5 text-xs font-semibold text-white">
            Save
          </button>
        </div>
      ) : null}
      {list.length ? (
        list.map((x) => (
          <div key={x.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-well px-3 py-2 text-[13px]">
            <span>
              <span className="font-semibold text-ink">{x.title}</span>
              <span className="block text-xs text-ink-mute">
                {x.kind} · {inr(x.amount)}
                {x.due ? ` · ${KIND_HINT[x.kind].due.toLowerCase()} ${x.due}` : ''}
              </span>
            </span>
            <select
              aria-label={`${x.title} status`}
              value={x.status}
              onChange={(e) => move(x, e.target.value)}
              className="min-h-8 rounded-lg border border-line bg-surface px-2 text-xs"
            >
              {[...new Set([x.status, ...KIND_HINT[x.kind].status])].map((st) => (
                <option key={st}>{st}</option>
              ))}
            </select>
          </div>
        ))
      ) : !f ? (
        <p className="m-0 text-xs text-ink-mute">No repairs, exchanges or schemes yet.</p>
      ) : null}
    </Card>
  )
}
