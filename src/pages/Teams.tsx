import { Settings as SettingsIcon } from 'lucide-react'
import type { Route } from '../components/Shell'
import { Card, PageHead } from '../components/ui'
import People from './People'

/** The three roles in plain words. What each one may open and change is set in Settings → Access. */
const ROLES: [string, string][] = [
  ['Owner', 'Sees and changes everything, adds people, sets access.'],
  ['Manager', 'Adds and runs their salespeople, assigns leads, campaigns and tasks, reads reports.'],
  ['Salesperson', 'Works only their own leads, tasks and store visits.'],
  ['BDM', 'Works every HNI and Ultra HNI lead plus their own, and runs events.'],
]

export default function Teams({ go }: { go: (r: Route) => void }) {
  return (
    <>
      <PageHead title="Team" sub="Everyone who signs in to the CRM, and what their role lets them do">
        <button
          type="button"
          onClick={() => go('settings')}
          className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-[10px] border border-[#DCD5D1] bg-surface px-3.5 text-[13px] font-semibold text-ink-soft"
        >
          <SettingsIcon size={15} />
          Access settings
        </button>
      </PageHead>

      <Card className="grid gap-4 sm:grid-cols-3">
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
