import snapshot from './assets/lifts.json'
import type Graphic from '@arcgis/core/Graphic.js'
import SimpleLineSymbol from '@arcgis/core/symbols/SimpleLineSymbol.js'
import type { LiftOperatingStatus } from './liftStatus'
import { surfaceDistance } from './geography'

const lineEmphasis = new WeakMap<Graphic, { symbol: SimpleLineSymbol; users: number }>()

export function emphasizeLiftLine(graphic: Graphic): { remove(): void } {
  let state = lineEmphasis.get(graphic)
  if (!state) {
    const symbol = graphic.symbol
    if (!(symbol instanceof SimpleLineSymbol)) throw new Error('The lift line has no supported line symbol.')
    state = { symbol, users: 0 }
    lineEmphasis.set(graphic, state)
    const emphasized = symbol.clone()
    emphasized.width += 2
    graphic.symbol = emphasized
  }
  state.users++
  const current = state
  let removed = false
  return {
    remove() {
      if (removed) return
      removed = true
      if (--current.users === 0) {
        graphic.symbol = current.symbol
        lineEmphasis.delete(graphic)
      }
    },
  }
}

export type LiftKind = 'cable_car' | 'gondola' | 'chair_lift' | 'drag_lift' | 'funicular' | 'rack_railway'

export type LiftSection = {
  id: string
  kind: LiftKind
  name: string | null
  tunnel: boolean
  coords: [number, number][]
}

export type LiftFilter = 'cable_car' | 'gondola' | 'chair_lift' | 'drag_lift' | 'railway'

export const LIFT_SECTIONS: LiftSection[] = snapshot.lifts.map(section => ({
  ...section,
  kind: section.kind as LiftKind,
  coords: section.coords.map(coord => [coord[0], coord[1]]),
}))

export type LiftStatistics = { bottom: number; top: number; vertical: number; length: number; gradient: number }

export function liftStatistics(coords: [number, number][], heights: number[]): LiftStatistics {
  if (coords.length < 2 || heights.length !== coords.length ||
      !heights.every(Number.isFinite) || !coords.every(coord => coord.every(Number.isFinite))) {
    throw new Error('Lift statistics require a valid route and terrain elevations.')
  }
  let length = 0
  for (let i = 1; i < coords.length; i++) {
    const [lon, lat] = coords[i - 1]
    const [nextLon, nextLat] = coords[i]
    length += surfaceDistance({ latitude: lat, longitude: lon }, { latitude: nextLat, longitude: nextLon })
  }
  if (length <= 0) throw new Error('Lift statistics require a nonzero route length.')
  const bottom = Math.min(...heights)
  const top = Math.max(...heights)
  const vertical = top - bottom
  return { bottom, top, vertical, length, gradient: vertical / length * 100 }
}

export const LIFT_FILTERS: { id: LiftFilter; label: string; color: string; kinds: LiftKind[] }[] = [
  { id: 'cable_car', label: 'Cable cars', color: '#ff5a4e', kinds: ['cable_car'] },
  { id: 'gondola', label: 'Gondolas', color: '#ff9b3d', kinds: ['gondola'] },
  { id: 'chair_lift', label: 'Chairlifts', color: '#ffd166', kinds: ['chair_lift'] },
  { id: 'drag_lift', label: 'Drag lifts', color: '#c9a8ff', kinds: ['drag_lift'] },
  { id: 'railway', label: 'Railways', color: '#4fd8b0', kinds: ['funicular', 'rack_railway'] },
]

export function liftStatusColor(status: LiftOperatingStatus): string {
  if (status === 'open') return '#32d583'
  if (status === 'closed') return '#f04438'
  return '#9aa4ae'
}

export function liftVisibility(distance: number, detailReady = false): { overview: boolean; detail: boolean } {
  return { overview: distance >= 400 || !detailReady, detail: distance < 750 }
}

type Cartesian = [number, number, number]

export function earthCentered([lon, lat, height]: Cartesian): Cartesian {
  const longitude = lon * Math.PI / 180
  const latitude = lat * Math.PI / 180
  const sin = Math.sin(latitude)
  const cos = Math.cos(latitude)
  const eccentricitySquared = 0.00669437999014
  const radius = 6378137 / Math.sqrt(1 - eccentricitySquared * sin * sin)
  return [
    (radius + height) * cos * Math.cos(longitude),
    (radius + height) * cos * Math.sin(longitude),
    (radius * (1 - eccentricitySquared) + height) * sin,
  ]
}

export function distanceToCable(path: Cartesian[], camera: Cartesian): number {
  let distance = Infinity
  for (let i = 1; i < path.length; i++) {
    const [x, y, z] = path[i - 1]
    const dx = path[i][0] - x
    const dy = path[i][1] - y
    const dz = path[i][2] - z
    const length2 = dx * dx + dy * dy + dz * dz
    const t = length2 ? Math.max(0, Math.min(1,
      ((camera[0] - x) * dx + (camera[1] - y) * dy + (camera[2] - z) * dz) / length2)) : 0
    distance = Math.min(distance, Math.hypot(camera[0] - x - t * dx, camera[1] - y - t * dy, camera[2] - z - t * dz))
  }
  return distance
}
