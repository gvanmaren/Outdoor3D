import Graphic from '@arcgis/core/Graphic.js'
import FeatureLayer from '@arcgis/core/layers/FeatureLayer.js'
import LabelClass from '@arcgis/core/layers/support/LabelClass.js'
import names from './assets/swisstopo-names.json'
import { curatedNames } from './curatedNames'

export const PLACE_NAMES_LAYER_ID = 'outdoor3d-place-names'

type NamePoint = {
  kind: string
  name: string
  lat: number
  lon: number
  ele?: number | null
  tier: number
  hub?: boolean
}

// Level n labels are eligible at view scales of LEVEL_SCALES[n] or closer; level 0 is always eligible.
export const LEVEL_SCALES = [0, 150000, 40000, 15000] as const
const ICONIC_PEAKS: ReadonlySet<string> = new Set(['Eiger', 'Mönch', 'Jungfrau', 'Schilthorn', 'Schreckhorn', 'Wetterhorn', 'Finsteraarhorn', 'Faulhorn'])
const MAJOR_LAKES: ReadonlySet<string> = new Set(['Thunersee', 'Brienzersee'])
// Only these well-known glaciers are labelled; the many minor glacier and firn names are omitted.
const MAJOR_GLACIERS: ReadonlySet<string> = new Set(['Grosser Aletschgletscher', 'Konkordiaplatz', 'Ober Grindelwaldgletscher', 'Under Grindelwaldgletscher'])
const MAIN_GLACIERS: ReadonlySet<string> = new Set([...MAJOR_GLACIERS, 'Eigergletscher', 'Jungfraufirn', 'Grosser Aletschfirn',
  'Ewigschneefäld', 'Fieschergletscher', 'Rosenlouwigletscher', 'Blüemlisalpgletscher', 'Tschingelgletscher', 'Lauteraargletscher', 'Finsteraargletscher'])

export function placeLevel(point: NamePoint): number {
  if (point.kind === 'town' || (point.kind === 'peak' && ICONIC_PEAKS.has(point.name)) ||
      (point.kind === 'lake' && MAJOR_LAKES.has(point.name))) return 0
  if (point.hub || (point.kind === 'peak' && point.tier === 1 && (point.ele ?? 0) >= 3800) ||
      (point.kind === 'glacier' && MAJOR_GLACIERS.has(point.name))) return 1
  if (point.tier <= 2 || point.kind === 'valley') return 2
  return 3
}

export function localPlaceNames(): NamePoint[] {
  const towns = curatedNames.filter(place => place.kind === 'town')
  const townNames = new Set<string>(towns.map(place => place.name))
  const lineNames = new Set(names.lines.filter(line => line.kind === 'lake').map(line => line.name))
  const glacierNames = new Set<string>()
  const points: NamePoint[] = [
    ...towns.map(place => ({ ...place, tier: 1 })),
    ...names.points.filter(point =>
      !(point.kind === 'village' && townNames.has(point.name)) &&
      !(point.kind === 'lake' && lineNames.has(point.name)) &&
      (point.kind !== 'glacier' || (MAIN_GLACIERS.has(point.name) && !glacierNames.has(point.name) && !!glacierNames.add(point.name))))
      .map(point => ({ ...point })),
  ]
  for (const hub of curatedNames.filter(place => place.kind === 'hub')) {
    const existing = points.find(point => point.name === hub.name && Math.abs(point.lat - hub.lat) < 0.008 && Math.abs(point.lon - hub.lon) < 0.012)
    if (existing) existing.hub = true
    else points.push({ ...hub, tier: 2, hub: true })
  }
  const kept: NamePoint[] = []
  for (const point of points) {
    if (point.kind === 'valley' && kept.some(other => other.kind === 'valley' && other.name === point.name &&
        Math.hypot((other.lat - point.lat) * 111, (other.lon - point.lon) * 76) < 4)) continue
    kept.push(point)
  }
  for (const line of names.lines) {
    const midpoint = line.coords[Math.floor(line.coords.length / 2)]
    if (!midpoint) throw new Error(`Missing coordinates for ${line.name}.`)
    kept.push({ kind: line.kind, name: line.name, lon: midpoint[0], lat: midpoint[1], tier: 2 })
  }
  return kept
}

export function createPlaceNames(visible: boolean): FeatureLayer {
  const source = localPlaceNames().map((point, index) => new Graphic({
    geometry: { type: 'point', longitude: point.lon, latitude: point.lat },
    attributes: { OBJECTID: index + 1, NAME: point.name, KIND: point.kind, ELEVATION: point.ele ?? null, TIER: point.tier, LEVEL: placeLevel(point) },
  }))
  return new FeatureLayer({
    id: PLACE_NAMES_LAYER_ID,
    title: 'Local place names',
    visible,
    copyright: '© swisstopo',
    source,
    objectIdField: 'OBJECTID',
    geometryType: 'point',
    spatialReference: { wkid: 4326 },
    fields: [
      { name: 'OBJECTID', alias: 'OBJECTID', type: 'oid' },
      { name: 'NAME', alias: 'Name', type: 'string' },
      { name: 'KIND', alias: 'Kind', type: 'string' },
      { name: 'ELEVATION', alias: 'Elevation', type: 'double' },
      { name: 'TIER', alias: 'Tier', type: 'integer' },
      { name: 'LEVEL', alias: 'Label level', type: 'integer' },
    ],
    elevationInfo: { mode: 'relative-to-ground' },
    popupEnabled: false,
    renderer: {
      type: 'unique-value',
      field: 'KIND',
      defaultSymbol: pointSymbol(2, [0, 0, 0, 0]),
      uniqueValueInfos: [{ value: 'town', symbol: pointSymbol(7, '#f5f8fc', '#101923') }],
    },
    labelsVisible: true,
    labelingInfo: [
      ...LEVEL_SCALES.map((minScale, level) =>
        labelClass(`LEVEL = ${level} AND KIND <> 'town'`, minScale, level === 0 ? 13 : level === 1 ? 12 : 11, '#f5f8fc', '#101923')),
      // Towns use dark text on a light halo so they read differently from the white peak and terrain labels.
      labelClass("KIND = 'town'", 0, 13, '#101923', '#f5f8fc'),
    ],
  })
}

function pointSymbol(size: number, color: string | number[], outline?: string) {
  return {
    type: 'point-3d' as const,
    symbolLayers: [{
      type: 'icon' as const,
      resource: { primitive: 'circle' as const },
      size,
      material: { color },
      ...(outline ? { outline: { color: outline, size: 1.5 } } : {}),
    }],
  }
}

function labelClass(where: string, minScale: number, size: number, color: string, halo: string): LabelClass {
  return new LabelClass({
    where,
    minScale,
    labelPlacement: 'above-center',
    labelExpressionInfo: {
      expression: 'IIF(IsEmpty($feature.ELEVATION), $feature.NAME, $feature.NAME + TextFormatting.NewLine + Text(Round($feature.ELEVATION)) + " m")',
    },
    symbol: {
      type: 'label-3d',
      symbolLayers: [{
        type: 'text',
        occludedVisibility: { mode: 'hidden' },
        material: { color },
        halo: { color: halo, size: 1.5 },
        font: { family: 'sans-serif', weight: 'bold' },
        size,
      }],
    },
  })
}
