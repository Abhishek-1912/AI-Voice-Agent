export type LeadStage =
  | 'New'
  | 'Contacted'
  | 'Qualified'
  | 'Appointment Booked'
  | 'Visited'
  | 'Won'
  | 'Lost'
  | 'Do Not Contact'

export const leadStages: LeadStage[] = [
  'New',
  'Contacted',
  'Qualified',
  'Appointment Booked',
  'Visited',
  'Won',
  'Lost',
  'Do Not Contact',
]

export type CallRecord = {
  hasRecording?: boolean
  /** True while the voice service still has the call. */
  running?: boolean
  id: number
  contact: string
  phone: string
  direction: 'Inbound' | 'Outbound'
  agent: string
  agentVersion: string
  language: string
  durationSec: number
  status: 'Completed' | 'Transferred' | 'No answer' | 'Busy' | 'Failed'
  outcome: string
  campaign: string | null
  cost: number
  startedAt: string
  summary: string
  fields: { label: string; value: string; confidence?: number }[]
  transcript: { speaker: 'AI' | 'Caller'; text: string; t: string }[]
}


export type Campaign = {
  id: string
  name: string
  agent: string
  purpose: 'Service' | 'Transactional' | 'Promotional'
  status: 'Running' | 'Paused' | 'Scheduled' | 'Completed'
  contacts: number
  eligible: number
  dialled: number
  connected: number
  qualified: number
  booked: number
  window: string
  retry: string
  spend: number
  spendCap: number
}

export const campaigns: Campaign[] = [
  {
    id: 'CMP-118',
    name: 'Skyline Heights — Dec web leads',
    agent: 'Priya — Site Visit Booker v7',
    purpose: 'Service',
    status: 'Running',
    contacts: 1240,
    eligible: 1102,
    dialled: 684,
    connected: 412,
    qualified: 168,
    booked: 61,
    window: '10:00 – 19:00 IST',
    retry: '3 attempts · 4h gap',
    spend: 5820,
    spendCap: 12000,
  },
  {
    id: 'CMP-117',
    name: 'Riverfront Phase 2 — Expo leads',
    agent: 'Priya — Site Visit Booker v7',
    purpose: 'Service',
    status: 'Paused',
    contacts: 860,
    eligible: 731,
    dialled: 731,
    connected: 455,
    qualified: 142,
    booked: 48,
    window: '11:00 – 18:00 IST',
    retry: '2 attempts · 24h gap',
    spend: 6110,
    spendCap: 8000,
  },
  {
    id: 'CMP-119',
    name: 'Possession reminders — Tower A',
    agent: 'Meera — Customer Care v2',
    purpose: 'Transactional',
    status: 'Scheduled',
    contacts: 212,
    eligible: 212,
    dialled: 0,
    connected: 0,
    qualified: 0,
    booked: 0,
    window: '10:00 – 17:00 IST',
    retry: '2 attempts · 6h gap',
    spend: 0,
    spendCap: 2500,
  },
]

export type Lead = {
  id: number
  name: string
  phone: string
  source: string
  stage: LeadStage
  owner: string
  budget: string
  interest: string
  lastActivity: string
  consent: 'Verified' | 'Missing' | 'Revoked'
}


export const agents = [
  {
    id: 'AG-01',
    name: 'Priya — Site Visit Booker',
    direction: 'Outbound',
    languages: ['Hindi', 'Hinglish', 'English', 'Marathi', 'Telugu'],
    version: 'v7',
    status: 'Published',
    callsToday: 284,
    qaScore: 92,
  },
  {
    id: 'AG-02',
    name: 'Arjun — Inbound Desk',
    direction: 'Inbound',
    languages: ['English', 'Tamil', 'Punjabi', 'Hindi'],
    version: 'v3',
    status: 'Published',
    callsToday: 97,
    qaScore: 88,
  },
  {
    id: 'AG-03',
    name: 'Meera — Customer Care',
    direction: 'Both',
    languages: ['English', 'Hindi', 'Kannada'],
    version: 'v2 draft',
    status: 'Draft',
    callsToday: 0,
    qaScore: 81,
  },
]

export const funnel = [
  { label: 'Leads', value: 2100 },
  { label: 'Connected', value: 867 },
  { label: 'Qualified', value: 310 },
  { label: 'Visit booked', value: 109 },
  { label: 'Visited', value: 71 },
  { label: 'Won', value: 9 },
]

export const ledger = [
  { id: 'TX-7781', date: '11 Dec', type: 'Usage', detail: 'Voice — 412 connected min (tariff T-2026.4)', amount: -2884.0 },
  { id: 'TX-7780', date: '10 Dec', type: 'Usage', detail: 'Voice — 538 connected min (tariff T-2026.4)', amount: -3766.0 },
  { id: 'TX-7779', date: '10 Dec', type: 'Recharge', detail: 'UPI · Receipt RC-1192', amount: 25000.0 },
  { id: 'TX-7778', date: '09 Dec', type: 'Number', detail: 'Number rental · +91 80•••• 2200 · Dec', amount: -499.0 },
  { id: 'TX-7777', date: '08 Dec', type: 'Adjustment', detail: 'Audited credit — provider outage (by admin@ops)', amount: 312.0 },
]

export function formatDuration(sec: number) {
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return `${m}:${s.toString().padStart(2, '0')}`
}

export function formatINR(n: number) {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(n)
}
