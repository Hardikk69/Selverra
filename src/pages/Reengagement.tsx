import { useMemo, useState } from 'react'
import { CalendarPlus, Copy } from 'lucide-react'
import { Card, CardHead, PageHead, Pill, Select, Toast } from '../components/ui'
import { getBatches, scheduleReengageBatch, useCrmStore } from '../data/crm'
import { useCrm } from '../data/db'
import { AI_LABELS, SCORES, useScores } from '../data/score'
import { LEADS, dayIso, waLink } from '../data/store'
import { COLLECTIONS, STAGES, TEMP_PILL, type Lead } from '../data/types'

const TEMPLATES = [
  {
    id: 'akshaya',
    occasion: 'Akshaya Tritiya',
    text: 'Hi {name}, Akshaya Tritiya is around the corner! We have reserved early-access slots and special making-charge privileges on our {collection} collection. Would you like to book a private viewing?',
  },
  {
    id: 'diwali',
    occasion: 'Diwali & Dhanteras',
    text: 'Hi {name}, wishing you a luminous festive season! Explore our new {collection} arrivals at Selverra this week—happy to share a curated lookbook or reserve a showroom slot.',
  },
  {
    id: 'bridal',
    occasion: 'Bridal Season Preview',
    text: 'Hi {name}, our new Bridal & Polki showcase is now in-store. Since you explored {collection} earlier, would you like a private styling session with our senior consultant?',
  },
  {
    id: 'checkin',
    occasion: 'Gentle Check-in',
    text: 'Hi {name}, checking in from Selverra! Are you still exploring {collection} pieces? Happy to share fresh designs or updated gold-rate estimates.',
  },
]

const PAGE_SIZE = 30

export default function Reengagement() {
  useScores()
  useCrmStore()
  const v = useCrm()
  const batches = getBatches()

  const [stage, setStage] = useState<string>('No reply')
  const [collection, setCollection] = useState('All')
  const [aiFilter, setAiFilter] = useState('All')
  const [tplId, setTplId] = useState('akshaya')
  const [batchName, setBatchName] = useState('Akshaya Tritiya Outreach')
  const [date, setDate] = useState(() => dayIso(1))
  const [page, setPage] = useState(1)
  const [toast, setToast] = useState<string | null>(null)

  const activeTpl = TEMPLATES.find((t) => t.id === tplId) ?? TEMPLATES[0]
  const [message, setMessage] = useState(activeTpl.text)

  const matching = useMemo(() => {
    return LEADS.filter((l) => {
      const st = l.stage
      const sc = SCORES[l.id]
      return (
        (stage === 'All' || st === stage) &&
        (collection === 'All' || l.collection === collection) &&
        (aiFilter === 'All' || sc?.label === aiFilter)
      )
    })
  }, [v, stage, collection, aiFilter])

  const totalPages = Math.max(1, Math.ceil(matching.length / PAGE_SIZE))
  const safePage = Math.min(page, totalPages)
  const visible = useMemo(
    () => matching.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [matching, safePage],
  )

  const launch = () => {
    if (matching.length === 0) return
    const targetIds = matching.map((l) => l.id)
    const batch = scheduleReengageBatch(
      batchName.trim() || activeTpl.occasion,
      activeTpl.occasion,
      message,
      targetIds,
      date,
    )
    setToast(`Scheduled ${batch.count} follow-up tasks for ${date}.`)
  }

  const personal = (l: Lead) =>
    message.replace('{name}', l.name.split(/\s+/)[0] || 'there').replace('{collection}', l.collection === '—' ? 'signature' : l.collection)
  const copyBroadcast = () => {
    const lines = matching.map((l) => `${l.name} (${l.phone}): ${personal(l)}`)
    navigator.clipboard.writeText(lines.join('\n\n')).then(
      () => setToast(`Copied personalised messages for ${matching.length} leads.`),
      () => setToast('Could not copy messages.'),
    )
  }

  return (
    <>
      <PageHead
        title="Re-engagement"
        sub="Segment cold, no-reply, or past buyers for festive & seasonal outreach"
      />

      <section className="grid gap-4 lg:grid-cols-[1.2fr_1fr]">
        <Card className="flex flex-col gap-3">
          <CardHead title="1. Target segment" aside={`${matching.length} leads match`} />
          <div className="grid gap-3 sm:grid-cols-3">
            <Select
              label="Stage"
              wide
              value={stage}
              options={['All', ...STAGES]}
              onChange={(v) => {
                setStage(v)
                setPage(1)
              }}
            />
            <Select
              label="Collection"
              wide
              value={collection}
              options={['All', ...COLLECTIONS]}
              onChange={(v) => {
                setCollection(v)
                setPage(1)
              }}
            />
            <Select
              label="AI genuineness"
              wide
              value={aiFilter}
              options={['All', ...AI_LABELS]}
              onChange={(v) => {
                setAiFilter(v)
                setPage(1)
              }}
            />
          </div>

          <div className="overflow-x-auto rounded-xl border border-line-soft">
            <table className="w-full border-collapse text-[13px]">
              <thead>
                <tr className="bg-[#FAF8F7] text-left text-ink-mute">
                  <th className="px-3 py-2 font-medium">Lead</th>
                  <th className="px-3 py-2 font-medium">Stage</th>
                  <th className="px-3 py-2 font-medium">Collection</th>
                  <th className="px-3 py-2 font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((l) => (
                  <tr key={l.id} className="border-t border-line-soft">
                    <td className="px-3 py-2 font-medium text-ink">
                      {l.name}
                      <span className="block text-xs text-ink-mute">
                        {l.phone}
                        <a href={waLink(l.phone, personal(l))} target="_blank" rel="noreferrer" className="ml-1.5 font-semibold text-plum">
                          WhatsApp
                        </a>
                      </span>
                    </td>
                    <td className="px-3 py-2 text-ink-soft">{l.stage}</td>
                    <td className="px-3 py-2 text-ink-soft">{l.collection}</td>
                    <td className="px-3 py-2">
                      <Pill tone={TEMP_PILL[l.status]}>{l.status}</Pill>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {matching.length === 0 ? (
              <p className="m-0 py-6 text-center text-xs text-ink-mute">No leads match this segment.</p>
            ) : null}
          </div>

          {totalPages > 1 ? (
            <div className="flex items-center justify-between text-xs text-ink-mute">
              <span>
                Page {safePage} of {totalPages}
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage(safePage - 1)}
                  className="min-h-8 cursor-pointer rounded-lg border border-line bg-surface px-2.5 font-semibold text-ink-soft disabled:opacity-50"
                >
                  Prev
                </button>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage(safePage + 1)}
                  className="min-h-8 cursor-pointer rounded-lg border border-line bg-surface px-2.5 font-semibold text-ink-soft disabled:opacity-50"
                >
                  Next
                </button>
              </div>
            </div>
          ) : null}
        </Card>

        <div className="flex flex-col gap-4">
          <Card className="flex flex-col gap-3">
            <CardHead title="2. Festive campaign & message" />
            <Select
              label="Template"
              wide
              value={tplId}
              options={TEMPLATES.map((t) => t.id)}
              onChange={(id) => {
                setTplId(id)
                const found = TEMPLATES.find((t) => t.id === id)
                if (found) {
                  setMessage(found.text)
                  setBatchName(`${found.occasion} Outreach`)
                }
              }}
            />
            <label className="flex flex-col gap-1 text-xs font-medium text-ink-mute">
              Batch name
              <input
                value={batchName}
                onChange={(e) => setBatchName(e.target.value)}
                className="min-h-10 rounded-[10px] border border-[#DCD5D1] bg-surface px-3 text-[13px] text-ink"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium text-ink-mute">
              Schedule tasks for
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="min-h-10 rounded-[10px] border border-[#DCD5D1] bg-surface px-3 text-[13px] text-ink"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium text-ink-mute">
              Message template ({'{name}'}, {'{collection}'})
              <textarea
                rows={4}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                className="resize-y rounded-[10px] border border-[#DCD5D1] bg-surface p-2.5 text-[13px] text-ink"
              />
            </label>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={matching.length === 0}
                onClick={launch}
                className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-[10px] border-0 bg-rail px-4 text-[13px] font-semibold text-white disabled:opacity-50"
              >
                <CalendarPlus size={15} />
                Schedule tasks ({matching.length})
              </button>
              <button
                type="button"
                disabled={matching.length === 0}
                onClick={copyBroadcast}
                className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-[10px] border border-line bg-surface px-3.5 text-[13px] font-semibold text-ink disabled:opacity-50"
              >
                <Copy size={15} />
                Copy messages
              </button>
            </div>
          </Card>

          <Card className="flex flex-col gap-2">
            <CardHead title="Recent outreach batches" aside={`${batches.length} total`} />
            {batches.length === 0 ? (
              <p className="m-0 text-xs text-ink-mute">No re-engagement batches scheduled yet.</p>
            ) : (
              batches.slice(0, 5).map((b) => (
                <div key={b.id} className="flex items-center justify-between border-t border-line-soft py-2 text-xs">
                  <div>
                    <span className="font-semibold text-ink">{b.name}</span>
                    <span className="block text-ink-mute">{b.occasion}</span>
                  </div>
                  <Pill tone="bg-chip text-ink-soft">{b.count} leads</Pill>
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
