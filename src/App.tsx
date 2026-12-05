import { useCallback, useEffect, useState } from 'react'
import { routeOpen, Shell, type Route } from './components/Shell'
import { SESSION } from './data/auth'
import { SAVE_ERROR, useCrm } from './data/db'
import type { Role } from './data/types'
import ActivityLog from './pages/ActivityLog'
import Calendar from './pages/Calendar'
import CampaignDetail from './pages/CampaignDetail'
import Campaigns from './pages/Campaigns'
import Catalogue from './pages/Catalogue'
import Dashboard from './pages/Dashboard'
import LeadDetail from './pages/LeadDetail'
import { LeadsKanban, LeadsList } from './pages/Leads'
import ManagerDashboard from './pages/ManagerDashboard'
import Reports from './pages/Reports'
import Reengagement from './pages/Reengagement'
import SalesDashboard from './pages/SalesDashboard'
import Settings from './pages/Settings'
import SyncData from './pages/SyncData'
import Tasks from './pages/Tasks'
import Teams from './pages/Teams'
import Visits from './pages/Visits'

const ROUTES: Route[] = [
  'dashboard',
  'leads',
  'kanban',
  'lead',
  'catalogue',
  'reengage',
  'activity',
  'campaigns',
  'campaign',
  'tasks',
  'calendar',
  'sync',
  'settings',
  'teams',
  'visits',
  'reports',
]

const routeFromHash = (): Route => {
  const r = window.location.hash.replace(/^#\/?/, '') as Route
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

  const page = () => {
    switch (current) {
      case 'leads':
        return <LeadsList go={go} />
      case 'kanban':
        return <LeadsKanban go={go} />
      case 'lead':
        return <LeadDetail go={go} />
      case 'catalogue':
        return <Catalogue />
      case 'reengage':
        return <Reengagement />
      case 'activity':
        return <ActivityLog go={go} />
      case 'campaigns':
        return <Campaigns go={go} />
      case 'campaign':
        return <CampaignDetail go={go} />
      case 'tasks':
        return <Tasks go={go} />
      case 'calendar':
        return <Calendar go={go} />
      case 'sync':
        return <SyncData />
      case 'settings':
        return <Settings go={go} />
      case 'teams':
        return <Teams go={go} />
      case 'visits':
        return <Visits go={go} />
      case 'reports':
        return <Reports go={go} />
      default:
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
      {page()}
    </Shell>
  )
}
