import { Card } from '../components/ui'
import People from './People'

/** The roles in plain words. What each one may open and change is set in Settings → Access & permissions. */
const ROLES: [string, string][] = [
  ['Owner', 'Sees everything and reviews the work, adds people, sets access. Does not assign leads.'],
  ['Manager', 'Adds and runs their salespeople, assigns new leads to them, reads reports.'],
  ['Salesperson', 'Works only their own leads, tasks and studio visits.'],
  ['BDM', 'Works every HNI and Ultra HNI lead plus their own, and runs events.'],
]

/** Settings → Team: everyone who signs in to the CRM. */
export default function Teams() {
  return (
    <>
      <Card className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {ROLES.map(([role, text]) => (
          <div key={role} className="flex flex-col gap-0.5">
            <span className="text-sm font-semibold text-ink">{role}</span>
            <span className="text-xs text-ink-mute">{text}</span>
          </div>
        ))}
      </Card>

      <People />
    </>
  )
}
