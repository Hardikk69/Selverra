export const STAGES = [
  'New lead',
  'Messaged',
  'Call 1',
  'Call 2',
  'Call 3',
  'Call 4',
  'Visit scheduled',
  'Purchased',
] as const
export type Stage = (typeof STAGES)[number]

export const STAGE_COLOR: Record<Stage, string> = {
  'New lead': '#4F46E5',
  Messaged: '#0B7FB5',
  'Call 1': '#C08A1E',
  'Call 2': '#B9711B',
  'Call 3': '#A85A17',
  'Call 4': '#8E4513',
  'Visit scheduled': '#7E3AF2',
  Purchased: '#15803D',
}

/** Decisions sit on top of the stage (server/crm.ts DECISIONS): the lead keeps its progress and leaves the active lists. */
export const DECISIONS = ['Not interested', 'Future contact'] as const
export type Decision = (typeof DECISIONS)[number]
export const DECISION_COLOR: Record<Decision, string> = { 'Not interested': '#78716C', 'Future contact': '#0F8A80' }

export type Temp = 'Hot' | 'Warm' | 'Cold'
export type Role = 'owner' | 'manager' | 'sales' | 'bdm'

export type TaskType = 'Call' | 'Message' | 'Follow-up' | 'Studio visit' | 'Future contact' | 'Other'

export interface Lead {
  id: string
  name: string
  /** Their Meta profile name, when known; can differ from the name typed in a form. */
  metaName: string
  phone: string
  email: string
  source: string
  campaign: string
  adset: string
  collection: string
  stage: Stage
  status: Temp
  rep: string
  received: string
  /** ISO time the lead arrived. */
  created: string
  /** Form questions and answers, as the lead filled them in. */
  answers: [string, string][]
  /** The whole DM conversation, or every comment they left, oldest first. Empty for form leads. */
  thread: { me: boolean; text: string; at: string }[]
  when: 'today' | 'week' | 'month' | 'older'
  next: string
  late: boolean
  /** Regular, HNI or Ultra HNI (CRM doc). Missing = Regular. */
  category?: string
  /** The event id this lead came through. */
  event?: string
  /** Who referred them, as typed. */
  refBy?: string
  /** Its number, shown as SLN-0001 (server/crm.ts numberLeads). Missing until the server has numbered it. */
  no?: number
  /** A decision on top of the stage: Not interested, or Future contact on flagDate. */
  flag?: Decision
  flagDate?: string
  /** Stages it has been at (server/crm.ts reachedOf). */
  reached?: string[]
  /** Collections added beside the original one. */
  collections?: string[]
}

export interface Task {
  id: string
  time: string
  type: TaskType
  title: string
  lead: string
  context: string
  rep: string
  due: 'overdue' | 'today' | 'upcoming'
  done: boolean
  /** YYYY-MM-DD, for tasks made in the CRM. due and time are worked out from it. */
  date?: string
  /** 24h HH:MM. */
  at?: string
  urgent?: boolean
  /** The lead it is for, when there is one. */
  leadId?: string
  /** The automatic rule that made it (AUTO_RULES id). */
  auto?: string
}

export interface Campaign {
  id: string
  name: string
  objective: 'Leads' | 'Messages' | 'Traffic' | 'Awareness' | 'Engagement' | 'Sales'
  status: 'Active' | 'Paused'
  desc: string
  adsets: number
  adsRunning: number
  adsTotal: number
  spend: number
  impressions: number
  clicks: number
  leads: number | null
  visits: number | null
  won: number | null
  value: number | null
}

export interface Ad {
  name: string
  format: 'Reel' | 'Carousel' | 'Image' | 'Video'
  headline: string
  cta: string
  status: 'Active' | 'Paused'
  spend: number
  impressions: number
  ctr: number
  leads: number
}

export interface AdSet {
  campaignId: string
  id: string
  name: string
  audience: string
  budget: string
  adsLine: string
  spend: number
  ctr: number
  leads: number
  visits: number
  won: number
  ads: Ad[]
}

export const TEMP_PILL: Record<Temp, string> = {
  Hot: 'bg-[#FDE8E6] text-[#9A2A1C]',
  Warm: 'bg-[#FEF3C7] text-[#7A4A06]',
  Cold: 'bg-[#E6EEF9] text-[#1E4E8C]',
}

export const TASK_CHIP: Record<TaskType, string> = {
  Call: 'bg-[#E6F3FA] text-[#0B5A80]',
  Message: 'bg-[#DDF3F1] text-[#0F5F58]',
  'Follow-up': 'bg-[#FDF2DC] text-[#7A4A06]',
  'Studio visit': 'bg-[#F3E8FF] text-[#6B21A8]',
  'Future contact': 'bg-[#FCE7F3] text-[#9D174D]',
  Other: 'bg-[#EFEEED] text-[#52504D]',
}

const AVATAR_BG = ['#7A3B4A', '#355E7A', '#5B6B2E', '#7A5A1F', '#0F5F58', '#6B21A8']

/** Initials and a stable colour for a person's avatar. */
export const avatar = (name: string): [string, string] =>
  name === 'Unassigned' || !name.trim()
    ? ['?', '#8A817C']
    : [
        name.trim().split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase(),
        AVATAR_BG[[...name].reduce((a, c) => a + c.charCodeAt(0), 0) % AVATAR_BG.length],
      ]

export const SOURCES = [
  'Instant Form · Instagram',
  'Instant Form · Facebook',
  'Facebook Messenger',
  'Instagram DM',
  'Instagram comment',
  'Facebook comment',
  'Website',
  'Walk-in & phone',
  'Reference',
  'Event guest',
  'Other platform',
  'Imported / added by hand',
]

export const COLLECTIONS = [
  'Imperial',
  'Regalia',
  'Sannjh',
  'Uphaar',
  'Moksha',
  'Sadaa',
  'Maheer',
  'Nrutya',
  'Varchas',
  'Zoeya',
  'Aangan',
  'Dawaat',
  'Moonlit',
]
