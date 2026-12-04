import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import { loadMeta } from './data/meta'
import { checkAll, loadScores } from './data/score'
import { restoreAddedLeads } from './data/store'

// Load Meta data first, then import App: some pages build lookups from the data at module load.
const scores = loadScores()
loadMeta()
  .then(
    () => null,
    (e: Error) => (console.error(e), e.message),
  )
  .then(async (error) => {
    // Leads added by hand or imported come back whether or not Meta loaded.
    restoreAddedLeads()
    await scores
    const { default: App } = await import('./App')
    createRoot(document.getElementById('root')!).render(
      <StrictMode>
        <App />
        {error ? (
          <p
            role="alert"
            className="fixed bottom-3 left-1/2 z-50 m-0 max-w-[90vw] -translate-x-1/2 rounded-lg bg-[#FDE8E6] px-4 py-2 text-sm text-[#9A2A1C] shadow"
          >
            Meta sync failed: {error} · no data loaded
          </p>
        ) : null}
      </StrictMode>,
    )
    // Saved scores show at once; new or changed leads are checked in the background.
    checkAll()
  })
