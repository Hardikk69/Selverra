import { StrictMode, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import { fetchMe, listUsers, SESSION, setMembers } from './data/auth'
import { loadMeta } from './data/meta'
import { loadScores } from './data/score'
import { loadCrm } from './data/db'

const render = (node: ReactNode) =>
  createRoot(document.getElementById('root')!).render(<StrictMode>{node}</StrictMode>)

async function start() {
  // Lead data needs a session: sign in first, and swap a temporary password before anything loads.
  const user = await fetchMe()
  if (!user || user.mustChange) {
    SESSION.user = user
    const { Login, SetPassword } = await import('./pages/Login')
    return render(user ? <SetPassword /> : <Login />)
  }
  SESSION.user = user

  // Load Meta data first, then import App: some pages build lookups from the data at module load.
  const scores = loadScores()
  const staff = listUsers().then(setMembers, (e: Error) => console.error('Could not load staff:', e))
  const error = await loadMeta().then(
    () => null,
    (e: Error) => (console.error(e), e.message),
  )
  // The CRM doc (stages, owners, tasks, added leads) goes over the Meta leads, whether or not Meta loaded.
  await Promise.all([scores, staff, loadCrm().catch((e: Error) => console.error('Could not load the CRM:', e))])
  const { default: App } = await import('./App')
  render(
    <>
      <App />
      {error ? (
        <p
          role="alert"
          className="fixed bottom-3 left-1/2 z-50 m-0 max-w-[90vw] -translate-x-1/2 rounded-lg bg-[#FDE8E6] px-4 py-2 text-sm text-[#9A2A1C] shadow"
        >
          Meta sync failed: {error} · no data loaded
        </p>
      ) : null}
    </>,
  )
  // Saved scores show at once. No AI check on page load: it ran OpenAI on every visit. New leads are
  // checked when imported or added (pages/Leads.tsx), or one at a time from the lead page.
}

void start()
