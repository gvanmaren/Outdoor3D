import type { LiftSection } from './lifts'

export type LiftOperatingStatus = 'open' | 'closed' | 'unknown'

export type LiftStatusSnapshot = {
  statuses: Map<string, LiftOperatingStatus>
  openingHours: Map<string, string>
  updatedAt: Date | null
  error: string
}

type LiveLift = { name?: unknown; status?: unknown; info?: unknown }
type LiveDetails = { lifts?: unknown; source?: unknown; updated_at?: unknown }
type OfficialLiveLift = { name?: unknown; status?: unknown; info?: unknown }
type OfficialResort = { resort?: { id?: unknown }; lifts?: unknown }
type OfficialDetails = { lastUpdated?: unknown; resorts?: unknown }

const POLL_INTERVAL_MS = 15 * 60 * 1000
const LIVE_RESORTS = [
  'grindelwald-wengen',
  'grindelwald-first',
  'muerren-schilthorn',
] as const

const aliasStatuses: Record<string, string[]> = {
  'Arven': ['Arven'],
  'Gummi': ['Gummi'],
  'Lauberhorn': ['Lauberhorn'],
  'Männlichen': ['Männlichen', 'Grindelwald Grund – Männlichen', 'Holenstein – Männlichen'],
  'Innerwengen': ['Innerwengen'],
  'Läger': ['Läger'],
  'Wixi': ['Wixi'],
  'Bumps': ['Bumps'],
  'Honegg': ['Honegg'],
  'Eigernordwand': ['Eigernordwand'],
  'Tschuggen': ['Tschuggen'],
  'Wengen-Männlichen': ['Wengen – Männlichen'],
  'Grindelwald-Männlichen': ['Grindelwald Grund – Männlichen'],
  'Holenstein-Männlichen': ['Holenstein – Männlichen'],
  'Bärgelegg': ['Bärgelegg'],
  'Oberjoch': ['Oberjoch'],
  'Grindel': ['Grindel'],
  'Schilt': ['Schilt'],
  'Hohwald': ['Hohwald'],
  'Bodmi 1': ['bodmiLIFT'],
  'Schreckfeld-First': ['Schreckfeld - First'],
  'Firstbahn Grindelwald-Bort': ['Schreckfeld - First'],
  'Firstbahn Grindel-First': ['Schreckfeld - First'],
  'Firstbahn Bort-Grindel': ['Schreckfeld - First'],
  'Männlichen chairlift': ['Männlichen'],
  'Männlichen drag lift': ['Männlichen'],
  'Kandahar': ['Kandahar'],
  'Maulerhubel': ['Maulerhubel'],
  'Muttleren': ['Muttleren'],
  'Riggli': ['Riggli'],
  'Allmendhubel': ['Allmendhubel'],
  'Winteregg': ['Winteregg'],
  'Gimmeln-Schiltgrat': ['Gimmeln'],
  'Schiltgrat': ['Schiltgrat'],
  'Allmiboden': ['Allmiboden'],
  'Birg-Schilthorn': ['Birg – Schilthorn'],
  'Gimmelwald-Mürren': ['Gimmelwald – Mürren'],
  'Stechelberg-Gimmelwald': ['Stechelberg – Gimmelwald'],
  'Stechelberg-Mürren': ['Stechelberg - Mürren', 'Stechelberg – Mürren'],
  'Mürren – Allmendhubel': ['Mürren – Allmendhubel'],
  'Lauterbrunnen-Grütschalp': ['Lauterbrunnen – Grütschalp'],
  'Lauterbrunnen-Mürren': ['Lauterbrunnen – Mürren'],
  'Mürren-Birg': ['Mürren – Birg'],
  'Wengiboden': ['Wengiboden'],
  'Figeler': ['Figeler'],
  'Eiger Express': ['Eiger Express'],
  '3S-Bahn Eiger Express': ['Eiger Express'],
}

const idAliases: Record<string, string[]> = {
  'tlm-24991': ['Gimmelwald – Mürren'],
  'tlm-24992': ['Mürren – Birg'],
}

const idDisplayNames: Record<string, string> = {
  'tlm-24991': 'Gimmelwald–Mürren',
  'tlm-24992': 'Mürren–Birg',
}

const muerrenAreaOpeningHours: Record<string, string> = {
  'Birg – Schilthorn': 'Täglich, according to timetable',
  'Gimmelwald – Mürren': '08:21–18:21 (current route timetable)',
  'Stechelberg – Gimmelwald': '08:21–18:21 (current route timetable)',
  'Stechelberg - Mürren': '08:21–17:51 (current route timetable)',
  'Stechelberg – Mürren': '08:21–17:51 (current route timetable)',
  'Mürren – Allmendhubel': '09:00–17:00 · last uphill/downhill 17:00',
  'Mürren – Birg': 'Last uphill 15:00 to Schilthorn / 15:10 to Birg',
  'Lauterbrunnen – Grütschalp': '09:00–16:30 area schedule',
  'Lauterbrunnen – Mürren': '09:00–16:30 area schedule',
  'Kandahar': '09:00–16:30 area schedule',
  'Maulerhubel': '09:00–16:30 area schedule',
  'Muttleren': '09:00–16:30 area schedule',
  'Riggli': '09:00–16:30 area schedule',
  'Gimmeln': '09:00–16:30 area schedule',
  'Winteregg': '09:00–16:30 area schedule',
  'Allmendhubel': '09:00–17:00 · last uphill/downhill 17:00',
  'Allmiboden': '09:00–16:30 area schedule',
  'Schiltgrat': '09:00–16:30 area schedule',
}

let snapshot: LiftStatusSnapshot = { statuses: new Map(), openingHours: new Map(), updatedAt: null, error: '' }
const listeners = new Set<(snapshot: LiftStatusSnapshot) => void>()

export function normalizeLiftName(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/ä/g, 'a')
    .replace(/ö/g, 'o')
    .replace(/ü/g, 'u')
    .replace(/[–—-]/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

export function normalizeLiftStatus(value: unknown): LiftOperatingStatus {
  if (typeof value !== 'string') return 'unknown'
  const status = value.trim().toLowerCase()
  if (status === 'open') return 'open'
  if (status === 'closed') return 'closed'
  if (status === 'in_preparation') return 'unknown'
  return 'unknown'
}

export function extractLiftOpeningHours(info: unknown): string {
  if (typeof info !== 'string') return ''
  const match = info.match(/\*{0,2}Betriebszeiten\*{0,2}\s*:?[ \t]*\n?([\s\S]*?)(?=\n\s*\n|\n\s*\*{2}[^\n]+\*{2}|$)/i)
  if (!match) return ''
  return match[1]
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\*{1,2}/g, '')
    .replace(/\r/g, '')
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean)
    .join(' · ')
    .trim()
}

export function liftStatusLabel(status: LiftOperatingStatus): string {
  if (status === 'open') return 'Open'
  if (status === 'closed') return 'Closed'
  return 'Status unknown'
}

export function getLiftOperatingStatus(section: LiftSection): LiftOperatingStatus {
  const liveNames = getLiveNames(section)
  if (!liveNames) return 'unknown'
  for (const liveName of liveNames) {
    const status = snapshot.statuses.get(normalizeLiftName(liveName))
    if (status) return status
  }
  return 'unknown'
}

function getLiveNames(section: LiftSection): string[] | undefined {
  return idAliases[section.id] ?? aliasStatuses[section.name ?? '']
}

export function getLiftDisplayName(section: LiftSection): string {
  return idDisplayNames[section.id] ?? section.name ?? 'Unnamed lift'
}

export function getLiftOpeningHours(section: LiftSection): string {
  const liveNames = getLiveNames(section)
  if (!liveNames) return ''
  for (const liveName of liveNames) {
    const openingHours = snapshot.openingHours.get(normalizeLiftName(liveName))
    if (openingHours) return openingHours
    const timetable = muerrenAreaOpeningHours[liveName]
    if (timetable) return timetable
  }
  return ''
}

export function getLiftStatusSnapshot(): LiftStatusSnapshot {
  return snapshot
}

function publish(next: LiftStatusSnapshot) {
  snapshot = next
  for (const listener of listeners) listener(snapshot)
}

export async function refreshLiftStatuses(): Promise<LiftStatusSnapshot> {
  const statuses = new Map<string, LiftOperatingStatus>()
  const openingHours = new Map<string, string>()
  const errors: string[] = []
  let updatedAt: Date | null = null

  try {
    const response = await fetch('https://www.jungfrau.ch/api/live-data/resort', {
      headers: { Accept: 'application/json' },
    })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const details = await response.json() as OfficialDetails
    if (!Array.isArray(details.resorts)) throw new Error('Official resort list unavailable')
    for (const resort of details.resorts as OfficialResort[]) {
      if (!Array.isArray(resort.lifts)) continue
      for (const lift of resort.lifts as OfficialLiveLift[]) {
        if (typeof lift.name !== 'string') continue
        const name = normalizeLiftName(lift.name)
        statuses.set(name, normalizeLiftStatus(lift.status))
        const hours = extractLiftOpeningHours(lift.info)
        if (hours) openingHours.set(name, hours)
      }
    }
    const date = typeof details.lastUpdated === 'string' ? new Date(details.lastUpdated) : null
    if (date && Number.isFinite(date.getTime())) updatedAt = date
  } catch (error) {
    errors.push(`Jungfrau official API: ${error instanceof Error ? error.message : String(error)}`)
  }

  if (statuses.size === 0) await Promise.all(LIVE_RESORTS.map(async resort => {
    try {
      const response = await fetch(`https://liftradar.eu/json/ch/${resort}.details.json`, {
        headers: { Accept: 'application/json' },
      })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const details = await response.json() as LiveDetails
      if (!Array.isArray(details.lifts)) throw new Error('Lift list unavailable')
      for (const lift of details.lifts as LiveLift[]) {
        if (typeof lift.name !== 'string') continue
        statuses.set(normalizeLiftName(lift.name), normalizeLiftStatus(lift.status))
      }
      const date = typeof details.updated_at === 'string' ? new Date(details.updated_at) : null
      if (date && Number.isFinite(date.getTime()) && (!updatedAt || date > updatedAt)) updatedAt = date
    } catch (error) {
      errors.push(`${resort}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }))

  const next = {
    statuses,
    openingHours,
    updatedAt,
    error: errors.length ? `Live lift status unavailable for ${errors.join('; ')}` : '',
  }
  publish(next)
  return next
}

export function subscribeLiftStatuses(listener: (snapshot: LiftStatusSnapshot) => void): () => void {
  listeners.add(listener)
  listener(snapshot)
  return () => listeners.delete(listener)
}

export function startLiftStatusPolling(listener: (snapshot: LiftStatusSnapshot) => void): () => void {
  const unsubscribe = subscribeLiftStatuses(listener)
  void refreshLiftStatuses()
  const interval = window.setInterval(() => void refreshLiftStatuses(), POLL_INTERVAL_MS)
  return () => {
    window.clearInterval(interval)
    unsubscribe()
  }
}
