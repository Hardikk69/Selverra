import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { routeOpen, SETTINGS_TAB, Shell, type Route } from './components/Shell'
import { SESSION } from './data/auth'
import { PREVIEW, SAVE_ERROR, useCrm } from './data/db'
import { LEADS, MEMBERS, OPEN_LEAD, leadNo } from './data/store'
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
const Settings = lazy(() => import('./pages/Settings'))
const Visits = lazy(() => import('./pages/Visits'))
const Tickets = lazy(() => import('./pages/Tickets'))

const ROUTES: Route[] = [
  'dashboard',
  'leads',
  'kanban',
  'lead',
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
  'tickets',
]

const routeFromHash = (): Route => {
  const [r, arg] = window.location.hash.replace(/^#\/?/, '').split('/') as [Route, string?]
  // #/lead/SLN-0007 (or #/lead/<id>): open that lead.
  if (r === 'lead' && arg) {
    const ref = decodeURIComponent(arg)
    const isNo = /^SLN-\d+$/i.test(ref)
    OPEN_LEAD.id = isNo ? '' : ref
    OPEN_LEAD.no = isNo ? ref.toUpperCase() : ''
  }
  // Sync Data and Team moved into Settings: old links open those tabs.
  if ((r as string) === 'sync' || (r as string) === 'teams') {
    SETTINGS_TAB.tab = r === ('sync' as Route) ? 'sync' : 'team'
    return 'settings'
  }
  return ROUTES.includes(r) ? r : 'dashboard'
}

export default function App() {
  const [route, setRoute] = useState<Route>(routeFromHash)
  // The signed-in role.
  const role: Role = SESSION.user!.role
  // Every CRM save or refresh re-renders the app: pages read the shared arrays in data/store.ts.
  useCrm()

  useEffect(() => {
    const onHash = () => setRoute(routeFromHash())
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  const go = useCallback((r: Route) => {
    const open = r === 'lead' ? LEADS.find((l) => l.id === OPEN_LEAD.id) : undefined
    const hash = open ? `#/lead/${open.no ? leadNo(open.no) : open.id}` : `#/${r}`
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
      case 'tickets':
        return <Tickets go={go} />
      default:
        if (role === 'bdm') return <BdmDashboard go={go} />
        if (role === 'sales') return <SalesDashboard role={role} go={go} />
        if (role === 'manager') return <ManagerDashboard go={go} />
        return <Dashboard role={role} go={go} />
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
