import { useMemo, useState } from 'react'
import { Card, DayInput, PageHead, Pill, Select, Toast } from '../components/ui'
import { IconSync } from '../components/icons'
import { ImportLeads } from '../components/LeadIO'
import { EXPORT_COLUMNS, LEADS, SALESPEOPLE, inPeriod, leadRow, leadValues, type Period } from '../data/store'
import { COLLECTIONS, SOURCES, STAGES } from '../data/types'
import { BACKUP_PARTS, DOC, backupTabs, partOn, save, sheetBackup, useCrm } from '../data/db'
import { download } from '../lib/sheet'

const CAMPAIGN_NAMES = leadValues('campaign')
const AD_SETS = leadValues('adset')

const SHEET_LAYOUTS = [
  { id: 'all', label: 'One tab with all leads' },
  { id: 'campaign', label: 'One tab per campaign' },
  { id: 'rep', label: 'One tab per salesperson' },
]

const DATE: Record<string, Period> = { Today: 'today', 'This week': 'week', 'This month': 'month', Everything: 'all' }

/** Paste into the Google Sheet: Extensions → Apps Script, then Deploy → New deployment → Web app, access "Anyone". */
const SCRIPT = `function doPost(e) {
  var tabs = JSON.parse(e.postData.contents).tabs
  var book = SpreadsheetApp.getActiveSpreadsheet()
  for (var name in tabs) {
    var rows = tabs[name]
    var sheet = book.getSheetByName(name) || book.insertSheet(name)
    sheet.clearContents()
    if (!rows.length) continue
    var width = Math.max.apply(null, rows.map(function (r) { return r.length }))
    sheet.getRange(1, 1, rows.length, width).setValues(rows.map(function (r) {
      return r.concat(new Array(width - r.length).fill(''))
    }))
  }
  return ContentService.createTextOutput(JSON.stringify({ ok: true })).setMimeType(ContentService.MimeType.JSON)
}`

const when = (iso: string) =>
  iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : 'Never'

export default function SyncData() {
  useCrm()
  const sheet = DOC.settings.sheet
  const [busy, setBusy] = useState(false)
  const [toast, setToast] = useState<string | null>(null)
  const [url, setUrl] = useState(sheet.url)
  const [showScript, setShowScript] = useState(!sheet.url)
  const setSheet = (patch: Partial<typeof sheet>) => {
    const err = save([{ t: 'settings', patch: { sheet: { ...sheet, ...patch } } }])
    if (err) setToast(err)
  }
  const connected = /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(sheet.url)
  const backupNow = async () => {
    setBusy(true)
    const err = await sheetBackup(backupTabs())
    setBusy(false)
    setToast(err ?? 'Backup finished. The sheet is up to date.')
  }
  const [f, setF] = useState({
    campaign: 'All campaigns',
    adset: 'All ad sets',
    date: 'This month',
    source: 'All sources',
    stage: 'All stages',
    status: 'All',
    rep: 'Everyone',
    collection: 'All collections',
    from: '',
    to: '',
  })
  const [format, setFormat] = useState<'Excel (.xlsx)' | 'CSV'>('Excel (.xlsx)')

  const set = (k: keyof typeof f) => (v: string) => setF((p) => ({ ...p, [k]: v }))

  /** The leads the chosen export filters match. */
  const matching = useMemo(
    () =>
      LEADS.filter(
      (l) =>
        inPeriod(l, f.date === 'Custom range' ? `${f.from}~${f.to}` : (DATE[f.date] ?? 'all')) &&
        (f.campaign === 'All campaigns' || l.campaign === f.campaign) &&
        (f.adset === 'All ad sets' || l.adset === f.adset) &&
        (f.source === 'All sources' || l.source === f.source) &&
        (f.stage === 'All stages' || l.stage === f.stage) &&
        (f.status === 'All' || l.status === f.status) &&
        (f.rep === 'Everyone' || l.rep === f.rep) &&
        (f.collection === 'All collections' || l.collection === f.collection),
      ),
    [f, DOC],
  )
  const matched = matching.length
  const log = (what: string, detail: string, note: string) => {
    save([{ t: 'history', entry: { what, detail, ok: true } }])
    setToast(note)
  }
  const exportNow = () => {
    const csv = format === 'CSV'
    download([EXPORT_COLUMNS, ...matching.map((l) => leadRow(l))], `leads-${new Date().toISOString().slice(0, 10)}`, csv ? 'csv' : 'xlsx')
    log('Export', `${f.campaign} · ${f.date} · ${matched} leads · ${format}`, `Downloaded ${matched} leads as ${csv ? 'CSV' : 'Excel'}.`)
  }

  return (
    <>
      <PageHead
        title="Sync Data"
        sub="Automatic Google Sheets backup, plus export and import of leads by campaign or any filter"
      />

      <Card className="flex flex-col gap-4">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="m-0 flex flex-wrap items-center gap-2 text-[15px] font-bold">
              Google Sheets backup
              <Pill tone={connected ? 'bg-[#DCF5E3] text-good' : 'bg-[#EFEEED] text-[#52504D]'}>{connected ? 'Connected' : 'Not connected'}</Pill>
            </h2>
            <p className="mt-1.5 mb-0 text-[13px] text-ink-soft">
              {connected ? 'Each backup clears the tabs it writes and copies the CRM data in fresh.' : 'Connect a Google Sheet in two minutes: steps below.'}
            </p>
            <p className="mt-1 mb-0 text-xs text-ink-mute">Last backup: {when(sheet.last)}</p>
          </div>
          <button
            type="button"
            disabled={!connected || busy}
            onClick={backupNow}
            className="flex min-h-10 cursor-pointer items-center gap-2 rounded-[10px] border-0 bg-rail px-4 text-[13px] font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60"
          >
            <IconSync />
            {busy ? 'Backing up…' : 'Back up now'}
          </button>
        </header>

        <div className="flex flex-col gap-2 border-t border-line-soft pt-4">
          <label className="flex flex-col gap-1 text-xs font-medium text-ink-mute">
            Apps Script web app URL
            <span className="flex flex-wrap gap-2">
              <input
                value={url}
                onChange={(e) => setUrl(e.target.value.trim())}
                placeholder="https://script.google.com/macros/s/…/exec"
                className="min-h-10 min-w-0 flex-1 rounded-[10px] border border-[#DCD5D1] bg-surface px-2.5 text-[13px] text-ink"
              />
              <button
                type="button"
                disabled={url === sheet.url}
                onClick={() => {
                  if (url && !/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url)) return setToast('That is not an Apps Script web app URL. It ends in /exec.')
                  setSheet({ url })
                  setToast(url ? 'Sheet connected. Run a backup to check it.' : 'Sheet disconnected.')
                }}
                className="min-h-10 cursor-pointer rounded-[10px] border border-line bg-surface px-3.5 text-[13px] font-semibold text-ink disabled:opacity-50"
              >
                Save
              </button>
            </span>
          </label>
          <button type="button" onClick={() => setShowScript(!showScript)} className="w-fit cursor-pointer border-0 bg-transparent p-0 text-[13px] font-semibold text-plum underline">
            {showScript ? 'Hide setup steps' : 'How to connect a sheet'}
          </button>
          {showScript ? (
            <div className="flex flex-col gap-2 rounded-[10px] bg-well p-3 text-[13px] text-ink-soft">
              <ol className="m-0 flex flex-col gap-1 pl-5">
                <li>Open (or create) the Google Sheet for backups.</li>
                <li>Extensions → Apps Script. Replace the code with the script below and save.</li>
                <li>Deploy → New deployment → type “Web app”. Execute as “Me”, access “Anyone”. Deploy and allow access.</li>
                <li>Copy the web app URL (ends in /exec), paste it above and press Save.</li>
              </ol>
              <pre className="m-0 max-h-56 overflow-auto rounded-lg bg-surface p-3 text-[11px] leading-4 text-ink">{SCRIPT}</pre>
              <button
                type="button"
                onClick={() => navigator.clipboard.writeText(SCRIPT).then(() => setToast('Script copied.'), () => setToast('Could not copy.'))}
                className="min-h-9 w-fit cursor-pointer rounded-lg border border-line bg-surface px-3 text-[13px] font-semibold text-ink"
              >
                Copy script
              </button>
            </div>
          ) : null}
        </div>

        <div className="grid gap-x-8 gap-y-5 border-t border-line-soft pt-4 [grid-template-columns:repeat(auto-fit,minmax(230px,1fr))]">
          <label className="flex cursor-pointer items-start gap-2">
            <input type="checkbox" checked={sheet.auto} onChange={(e) => setSheet({ auto: e.target.checked })} className="mt-0.5 h-4 w-4 cursor-pointer accent-plum" />
            <span>
              <span className="block text-[13px] font-semibold text-ink">Automatic backup, every hour</span>
              <span className="block text-xs text-ink-mute">Runs while you have the CRM open in a browser, and every night at 10 pm even with nobody signed in.</span>
            </span>
          </label>

          <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
            <legend className="mb-1 p-0 text-[13px] font-semibold text-ink">What to back up</legend>
            {BACKUP_PARTS.map((p) => (
              <label key={p.id} className="flex cursor-pointer items-start gap-2 text-[13px]">
                <input
                  type="checkbox"
                  checked={partOn(p.id)}
                  onChange={(e) => setSheet({ parts: { ...sheet.parts, [p.id]: e.target.checked } })}
                  className="mt-0.5 h-4 w-4 cursor-pointer accent-plum"
                />
                {p.label}
              </label>
            ))}
          </fieldset>

          <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
            <legend className="mb-1 p-0 text-[13px] font-semibold text-ink">How the leads are arranged</legend>
            {SHEET_LAYOUTS.map((l) => (
              <label key={l.id} className="flex cursor-pointer items-center gap-2 text-[13px]">
                <input type="radio" name="sheet-layout" checked={sheet.layout === l.id} onChange={() => setSheet({ layout: l.id })} className="h-4 w-4 cursor-pointer accent-plum" />
                {l.label}
              </label>
            ))}
          </fieldset>
        </div>
      </Card>

      <div className="grid items-stretch gap-4 [grid-template-columns:repeat(auto-fit,minmax(320px,1fr))]">
        <Card className="flex flex-col gap-3.5">
          <header>
            <h2 className="m-0 text-[15px] font-bold">Export leads</h2>
            <p className="mt-1 mb-0 text-xs text-ink-mute">
              Pick a campaign or any mix of filters, then download.
            </p>
          </header>

          <div className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(150px,1fr))]">
            <Select label="Campaign" value={f.campaign} options={['All campaigns', ...CAMPAIGN_NAMES]} wide onChange={set('campaign')} />
            <Select label="Ad set" value={f.adset} options={['All ad sets', ...AD_SETS]} wide onChange={set('adset')} />
            <Select label="Date" value={f.date} options={['This month', 'Today', 'This week', 'Everything', 'Custom range']} wide onChange={set('date')} />
            <Select label="Source" value={f.source} options={['All sources', ...SOURCES]} wide onChange={set('source')} />
            <Select label="Stage" value={f.stage} options={['All stages', ...STAGES]} wide onChange={set('stage')} />
            <Select label="Status" value={f.status} options={['All', 'Hot', 'Warm', 'Cold']} wide onChange={set('status')} />
            <Select label="Salesperson" value={f.rep} options={['Everyone', ...SALESPEOPLE]} wide onChange={set('rep')} />
            <Select label="Collection" value={f.collection} options={['All collections', ...COLLECTIONS]} wide onChange={set('collection')} />
            {f.date === 'Custom range' ? (
              <>
                <DayInput label="From" value={f.from} max={f.to} onChange={set('from')} />
                <DayInput label="To" value={f.to} min={f.from} onChange={set('to')} />
              </>
            ) : null}
          </div>

          <div role="group" aria-label="File format" className="flex flex-wrap gap-2">
            {(['Excel (.xlsx)', 'CSV'] as const).map((o) => {
              const on = o === format
              return (
                <button
                  key={o}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setFormat(o)}
                  className={`min-h-9 cursor-pointer rounded-[10px] border px-3 text-[13px] font-semibold ${
                    on ? 'border-plum bg-surface text-plum' : 'border-line bg-well/60 text-ink-soft'
                  }`}
                >
                  {o}
                </button>
              )
            })}
          </div>

          <div className="mt-auto flex flex-wrap items-center justify-between gap-3 pt-1">
            <p className="m-0 text-xs text-ink-mute">
              <strong className="font-semibold text-ink">{matched} leads</strong> match ·{' '}
              {f.campaign === 'All campaigns' ? 'all campaigns' : f.campaign}
            </p>
            <button
              type="button"
              disabled={!matched}
              onClick={exportNow}
              className="min-h-10 cursor-pointer rounded-[10px] border-0 bg-rail px-4 text-[13px] font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
            >
              Export {matched} leads
            </button>
          </div>
        </Card>

        <Card className="flex flex-col gap-3.5">
          <header>
            <h2 className="m-0 text-[15px] font-bold">Import leads</h2>
            <p className="mt-1 mb-0 text-xs text-ink-mute">
              Upload an Excel or CSV file, match the columns, choose where the leads go.
            </p>
          </header>

          <ImportLeads onDone={(note) => log('Import', note, note)} />
        </Card>
      </div>

      <Card className="p-0">
        <h2 className="m-0 px-5 pt-5 text-[15px] font-bold">History</h2>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[720px] border-collapse text-[13px]">
            <thead>
              <tr className="bg-well text-left text-ink-mute">
                <th scope="col" className="px-5 py-2.5 font-medium">When</th>
                <th scope="col" className="px-3 py-2.5 font-medium">What</th>
                <th scope="col" className="px-3 py-2.5 font-medium">Details</th>
                <th scope="col" className="px-3 py-2.5 font-medium">By</th>
                <th scope="col" className="px-5 py-2.5 font-medium">Result</th>
              </tr>
            </thead>
            <tbody>
              {DOC.history.length === 0 ? (
                <tr className="border-t border-line-soft">
                  <td colSpan={5} className="px-5 py-4 text-center text-ink-mute">
                    No backups, exports or imports yet.
                  </td>
                </tr>
              ) : null}
              {DOC.history.map((h, i) => (
                <tr key={i} className="border-t border-line-soft">
                  <td className="px-5 py-3 whitespace-nowrap font-medium text-plum">{when(h.at)}</td>
                  <td className="px-3 py-3 whitespace-nowrap font-semibold">{h.what}</td>
                  <td className="px-3 py-3 text-ink-soft">{h.detail}</td>
                  <td className="px-3 py-3 whitespace-nowrap text-ink-soft">{h.by}</td>
                  <td className="px-5 py-3">
                    <Pill tone={h.ok ? 'bg-[#DCF5E3] text-good' : 'bg-[#FDE8E6] text-[#9A2A1C]'}>
                      {h.ok ? 'Done' : 'Failed'}
                    </Pill>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {toast ? <Toast text={toast} onDismiss={() => setToast(null)} /> : null}
    </>
  )
}
