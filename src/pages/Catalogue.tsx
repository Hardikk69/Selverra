import { useMemo, useState } from 'react'
import { Copy, Gem, Plus, Search } from 'lucide-react'
import { Card, PageHead, Pill, Select, Toast } from '../components/ui'
import { addCatalogueItem, getCatalogue, useCrmStore, type CatalogueItem } from '../data/crm'
import { COLLECTIONS } from '../data/types'
import { inr } from '../lib/format'

const CATEGORIES: CatalogueItem['category'][] = ['Bridal Set', 'Necklace', 'Bangles', 'Earrings', 'Ring', 'Pendant']
const METALS: CatalogueItem['metal'][] = ['22K Yellow Gold', '18K Rose Gold', '18K White Gold', 'Platinum']

export default function Catalogue() {
  useCrmStore()
  const items = getCatalogue()
  const [q, setQ] = useState('')
  const [collection, setCollection] = useState('All')
  const [category, setCategory] = useState('All')
  const [metal, setMetal] = useState('All')
  const [picked, setPicked] = useState<Record<string, true>>({})
  const [adding, setAdding] = useState(false)
  const [toast, setToast] = useState<string | null>(null)

  const [form, setForm] = useState({
    sku: '',
    name: '',
    collection: COLLECTIONS[0] ?? 'Bridal',
    category: 'Necklace' as CatalogueItem['category'],
    metal: '22K Yellow Gold' as CatalogueItem['metal'],
    weight: '',
    approxPrice: '',
    tagline: '',
  })

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return items.filter(
      (c) =>
        (collection === 'All' || c.collection === collection) &&
        (category === 'All' || c.category === category) &&
        (metal === 'All' || c.metal === metal) &&
        (!needle || c.name.toLowerCase().includes(needle) || c.sku.toLowerCase().includes(needle)),
    )
  }, [items, q, collection, category, metal])

  const selected = items.filter((c) => picked[c.id])

  const toggle = (id: string) =>
    setPicked((p) => {
      const { [id]: had, ...rest } = p
      return had ? rest : { ...rest, [id]: true }
    })

  const copyLookbook = () => {
    const lines = selected.map(
      (c, i) => `${i + 1}. ${c.name} (${c.sku}) — ${c.metal}, ~${c.weight}, approx ${inr(c.approxPrice)}`,
    )
    const msg = `Selverra Curated Lookbook:\n\n${lines.join('\n')}\n\nReply with your favourite piece to book a private showroom viewing!`
    navigator.clipboard.writeText(msg).then(
      () => setToast(`Copied lookbook with ${selected.length} pieces.`),
      () => setToast('Could not copy lookbook.'),
    )
  }

  const saveNew = () => {
    if (!form.name.trim() || !form.sku.trim()) return
    addCatalogueItem({
      sku: form.sku.trim().toUpperCase(),
      name: form.name.trim(),
      collection: form.collection,
      category: form.category,
      metal: form.metal,
      weight: form.weight.trim() || '—',
      approxPrice: Number(form.approxPrice) || 0,
      tagline: form.tagline.trim() || 'Handcrafted Selverra piece',
      accent: '#5A2A35',
    })
    setForm({
      sku: '',
      name: '',
      collection: COLLECTIONS[0] ?? 'Bridal',
      category: 'Necklace',
      metal: '22K Yellow Gold',
      weight: '',
      approxPrice: '',
      tagline: '',
    })
    setAdding(false)
    setToast('Added piece to catalogue.')
  }

  const INPUT = 'min-h-10 w-full rounded-[10px] border border-[#DCD5D1] bg-surface px-3 text-[13px] text-ink'

  return (
    <>
      <PageHead
        title="Catalogue & Lookbook"
        sub="Browse pieces, tag lead wishlists, and copy curated WhatsApp lookbooks"
      >
        {selected.length > 0 ? (
          <button
            type="button"
            onClick={copyLookbook}
            className="flex min-h-10 cursor-pointer items-center gap-2 rounded-[10px] border border-plum bg-surface px-3.5 text-[13px] font-semibold text-plum"
          >
            <Copy size={15} />
            Copy lookbook ({selected.length})
          </button>
        ) : null}
        <button
          type="button"
          onClick={() => setAdding((v) => !v)}
          className="flex min-h-10 cursor-pointer items-center gap-1.5 rounded-[10px] border-0 bg-rail px-4 text-[13px] font-semibold text-white"
        >
          <Plus size={15} />
          {adding ? 'Close' : 'Add piece'}
        </button>
      </PageHead>

      {adding ? (
        <Card className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="flex flex-col gap-1 text-xs font-medium text-ink-mute">
            SKU
            <input value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} placeholder="SLV-NCK-701" className={INPUT} />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-ink-mute sm:col-span-2">
            Design name
            <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Kundan Heritage Necklace" className={INPUT} />
          </label>
          <Select label="Collection" wide value={form.collection} options={COLLECTIONS} onChange={(v) => setForm({ ...form, collection: v })} />
          <Select label="Category" wide value={form.category} options={CATEGORIES} onChange={(v) => setForm({ ...form, category: v as CatalogueItem['category'] })} />
          <Select label="Metal" wide value={form.metal} options={METALS} onChange={(v) => setForm({ ...form, metal: v as CatalogueItem['metal'] })} />
          <label className="flex flex-col gap-1 text-xs font-medium text-ink-mute">
            Weight
            <input value={form.weight} onChange={(e) => setForm({ ...form, weight: e.target.value })} placeholder="32.0 g" className={INPUT} />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-ink-mute">
            Approx price (₹)
            <input type="number" value={form.approxPrice} onChange={(e) => setForm({ ...form, approxPrice: e.target.value })} placeholder="280000" className={INPUT} />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-ink-mute sm:col-span-3">
            Description
            <input value={form.tagline} onChange={(e) => setForm({ ...form, tagline: e.target.value })} placeholder="Short craft note" className={INPUT} />
          </label>
          <div className="flex items-end justify-end">
            <button type="button" onClick={saveNew} className="min-h-10 cursor-pointer rounded-[10px] border-0 bg-rail px-4 text-[13px] font-semibold text-white">
              Save piece
            </button>
          </div>
        </Card>
      ) : null}

      <Card className="grid grid-cols-2 items-end gap-3 lg:grid-cols-5">
        <label className="col-span-2 flex flex-col gap-1 text-xs font-medium text-ink-mute">
          Search SKU or name
          <span className="relative">
            <Search size={15} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-mute" />
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search designs…"
              className="min-h-10 w-full rounded-[10px] border border-[#DCD5D1] bg-surface py-0 pr-3 pl-9 text-[13px] text-ink"
            />
          </span>
        </label>
        <Select label="Collection" wide value={collection} options={['All', ...COLLECTIONS]} onChange={setCollection} />
        <Select label="Category" wide value={category} options={['All', ...CATEGORIES]} onChange={setCategory} />
        <Select label="Metal" wide value={metal} options={['All', ...METALS]} onChange={setMetal} />
      </Card>

      <div className="grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(280px,1fr))]">
        {filtered.map((item) => {
          const on = !!picked[item.id]
          return (
            <Card key={item.id} className={`flex flex-col gap-3 ${on ? 'border-plum ring-1 ring-plum' : ''}`}>
              <div
                className="flex h-24 items-end justify-between rounded-xl p-3 text-white"
                style={{ background: item.accent }}
              >
                <span className="rounded bg-black/25 px-2 py-0.5 text-[11px] font-semibold">{item.sku}</span>
                <Gem size={20} className="opacity-80" />
              </div>
              <div className="flex flex-col gap-1">
                <div className="flex items-start justify-between gap-2">
                  <h2 className="m-0 text-[15px] font-semibold text-ink">{item.name}</h2>
                  <Pill tone="bg-chip text-ink-soft">{item.collection}</Pill>
                </div>
                <p className="m-0 text-xs text-ink-mute">{item.tagline}</p>
              </div>
              <div className="mt-auto flex items-center justify-between border-t border-line-soft pt-3 text-xs">
                <div>
                  <span className="block font-bold text-ink">{inr(item.approxPrice)}</span>
                  <span className="text-ink-mute">{item.metal} · {item.weight}</span>
                </div>
                <button
                  type="button"
                  onClick={() => toggle(item.id)}
                  className={`min-h-9 cursor-pointer rounded-lg border px-3 text-xs font-semibold ${
                    on ? 'border-plum bg-plum text-white' : 'border-line bg-surface text-ink'
                  }`}
                >
                  {on ? 'In lookbook ✓' : '+ Lookbook'}
                </button>
              </div>
            </Card>
          )
        })}
      </div>

      {toast ? <Toast text={toast} onDismiss={() => setToast(null)} /> : null}
    </>
  )
}
