import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { routeOpen, SETTINGS_TAB, Shell, type Route } from './components/Shell'
import { SESSION } from './data/auth'
import { PREVIEW, SAVE_ERROR, useCrm } from './data/db'
import { MEMBERS } from './data/store'
import type { Role } from './data/types'
import BdmDashboard from './pages/BdmDashboard'
import Dashboard from './pages/Dashboard'
import LeadDetail from './pages/LeadDetail'
import { LeadsKanban, LeadsList } from './pages/Leads'
import ManagerDashboard from './pages/ManagerDashboard'
import SalesDashboard from './pages/SalesDashboard'
import Tasks from './pages/Tasks'

// Daily screens load with the app; the rest load the first time they are opened.
const Calendar = lazy(() => import('./pages/Calendar'))
const Collections = lazy(() => import('./pages/Collections'))
const CampaignDetail = lazy(() => import('./pages/CampaignDetail'))
const Campaigns = lazy(() => import('./pages/Campaigns'))
const EventDetail = lazy(() => import('./pages/Events').then((m) => ({ default: m.EventDetail })))
const EventsList = lazy(() => import('./pages/Events').then((m) => ({ default: m.EventsList })))
const Reports = lazy(() => import('./pages/Reports'))
const Reengagement = lazy(() => import('./pages/Reengagement'))
const Settings = lazy(() => import('./pages/Settings'))
const Visits = lazy(() => import('./pages/Visits'))

const ROUTES: Route[] = [
  'dashboard',
  'leads',
  'kanban',
  'lead',
  'reengage',
  'campaigns',
  'campaign',
  'tasks',
  'calendar',
  'settings',
  'visits',
  'reports',
  'events',
  'event',
  'collections',
]

const routeFromHash = (): Route => {
  const r = window.location.hash.replace(/^#\/?/, '') as Route
  // Sync Data and Team moved into Settings: old links open those tabs.
  if ((r as string) === 'sync' || (r as string) === 'teams') {
    SETTINGS_TAB.tab = r === ('sync' as Route) ? 'sync' : 'team'
    return 'settings'
  }
  return ROUTES.includes(r) ? r : 'dashboard'
}

export default function App() {
  const [route, setRoute] = useState<Route>(routeFromHash)
  // The signed-in role. Only the owner can change it, through the dashboards' "Preview as" switch.
  const [role, setRole] = useState<Role>(SESSION.user!.role)
  // Every CRM save or refresh re-renders the app: pages read the shared arrays in data/store.ts.
  useCrm()

  useEffect(() => {
    const onHash = () => setRoute(routeFromHash())
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  const go = useCallback((r: Route) => {
    const hash = `#/${r}`
    if (window.location.hash !== hash) window.location.hash = hash
    setRoute(r)
    window.scrollTo({ top: 0 })
  }, [])

  const current = routeOpen(role, route) ? route : 'dashboard'
  // Previewing a role shows one real person's view of it: the first active member with that role.
  const previewName = { manager: 'Manager', sales: 'Salesperson', bdm: 'BDM', owner: 'Owner' }[role]
  PREVIEW.role = role === SESSION.user!.role ? '' : role
  PREVIEW.name = PREVIEW.role ? (MEMBERS.find((m) => m.active && m.role === previewName)?.name ?? '') : ''

  const page = () => {
    switch (current) {
      case 'leads':
        return <LeadsList go={go} />
      case 'kanban':
        return <LeadsKanban go={go} />
      case 'lead':
        return <LeadDetail go={go} />
      case 'reengage':
        return <Reengagement />
      case 'campaigns':
        return <Campaigns go={go} />
      case 'campaign':
        return <CampaignDetail go={go} />
      case 'tasks':
        return <Tasks go={go} />
      case 'calendar':
        return <Calendar go={go} />
      case 'settings':
        return <Settings go={go} />
      case 'visits':
        return <Visits go={go} />
      case 'reports':
        return <Reports go={go} />
      case 'events':
        return <EventsList go={go} />
      case 'event':
        return <EventDetail go={go} />
      case 'collections':
        return <Collections go={go} />
      default:
        if (role === 'bdm') return <BdmDashboard role={role} setRole={setRole} go={go} />
        if (role === 'sales') return <SalesDashboard role={role} setRole={setRole} go={go} />
        if (role === 'manager') return <ManagerDashboard role={role} setRole={setRole} go={go} />
        return <Dashboard role={role} setRole={setRole} go={go} />
    }
  }

  return (
    <Shell role={role} route={current} go={go}>
      {SAVE_ERROR.text ? (
        <p role="alert" className="m-0 rounded-lg bg-[#FDE8E6] px-4 py-2 text-sm text-[#9A2A1C]">
          Not saved: {SAVE_ERROR.text}
        </p>
      ) : null}
      <Suspense fallback={<p className="m-0 text-sm text-ink-mute">Loading…</p>}>{page()}</Suspense>
    </Shell>
  )
}
