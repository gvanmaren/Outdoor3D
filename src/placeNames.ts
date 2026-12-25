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
}

export function localPlaceNames(): NamePoint[] {
  const towns = curatedNames.filter(place => place.kind === 'town')
  const townNames = new Set<string>(towns.map(place => place.name))
  const lineNames = new Set(names.lines.filter(line => line.kind === 'lake').map(line => line.name))
  const points: NamePoint[] = [
    ...towns.map(place => ({ ...place, tier: 1 })),
    ...names.points.filter(point =>
      !(point.kind === 'village' && townNames.has(point.name)) &&
      !(point.kind === 'lake' && lineNames.has(point.name))),
  ]
  for (const hub of curatedNames.filter(place => place.kind === 'hub')) {
    if (!points.some(point => point.name === hub.name && Math.abs(point.lat - hub.lat) < 0.008 && Math.abs(point.lon - hub.lon) < 0.012)) {
      points.push({ ...hub, tier: 2 })
    }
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
    attributes: { OBJECTID: index + 1, NAME: point.name, KIND: point.kind, ELEVATION: point.ele ?? null, TIER: point.tier },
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
    ],
    elevationInfo: { mode: 'relative-to-ground' },
    popupEnabled: false,
    renderer: {
      type: 'simple',
      symbol: {
        type: 'point-3d',
        symbolLayers: [{
          type: 'icon',
          resource: { primitive: 'circle' },
          size: 2,
          material: { color: [0, 0, 0, 0] },
        }],
      },
    },
    labelsVisible: true,
    labelingInfo: [
      { tier: 1, minScale: 0 },
      { tier: 2, minScale: 100000 },
      { tier: 3, minScale: 40000 },
    ].map(({ tier, minScale }) => new LabelClass({
      where: `TIER = ${tier}`,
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
          material: { color: '#f5f8fc' },
          halo: { color: '#101923', size: 1.5 },
          font: { family: 'sans-serif', weight: 'bold' },
          size: 11,
        }],
      },
    })),
  })
}
