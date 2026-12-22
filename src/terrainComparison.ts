import Multipoint from '@arcgis/core/geometry/Multipoint.js'
import type ElevationLayer from '@arcgis/core/layers/ElevationLayer.js'
import { Cartographic, CesiumTerrainProvider, sampleTerrain, sampleTerrainMostDetailed } from 'cesium'
import { compareProfiles, densify, makePointMeasurements, makeProfile, pointStencil, stencil, type LonLat } from './comparison'

const CESIUM_TERRAIN = 'https://3d.geo.admin.ch/ch.swisstopo.terrain.3d/v1/'
const SAMPLES: LonLat[] = [[7.86445, 46.68687], [8.05374, 46.65955], [8.00529, 46.57761], [7.96257, 46.53678]]
const SAMPLE_NAMES = ['Interlaken', 'First', 'Eiger', 'Jungfrau']

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function routeLine(value: unknown): { name: string; points: LonLat[] } {
  if (typeof value !== 'object' || value === null || !('routes' in value) || !Array.isArray(value.routes)) {
    throw new Error('The SAC routes file does not contain routes.')
  }
  for (const route of value.routes) {
    if (typeof route !== 'object' || route === null || !('lines' in route) || !Array.isArray(route.lines)) continue
    for (const line of route.lines) {
      if (!Array.isArray(line) || line.length < 2) continue
      const points: LonLat[] = []
      for (const pair of line) {
        if (!Array.isArray(pair) || pair.length < 2 || !Number.isFinite(pair[0]) || !Number.isFinite(pair[1])) {
          throw new Error('The selected SAC route contains invalid coordinates.')
        }
        points.push([pair[0], pair[1]])
      }
      return { name: 'name' in route && typeof route.name === 'string' ? route.name : 'SAC route', points: points.slice(0, 2) }
    }
  }
  throw new Error('No SAC route with at least two points was found.')
}

async function baseline(provider: CesiumTerrainProvider, coordinates: LonLat[], mostDetailed: boolean): Promise<number[]> {
  const cartographic = coordinates.map(([lon, lat]) => Cartographic.fromDegrees(lon, lat))
  const sampled = mostDetailed
    ? await sampleTerrainMostDetailed(provider, cartographic, true)
    : await sampleTerrain(provider, 16, cartographic, true)
  return sampled.map((point) => point.height ?? NaN)
}

async function arcgisHeights(layer: ElevationLayer, coordinates: LonLat[], demResolution: number | 'finest-contiguous') {
  const sampled = await layer.queryElevation(new Multipoint({ points: coordinates, spatialReference: { wkid: 4326 } }), {
    demResolution,
    returnSampleInfo: true,
  })
  if (!sampled.sampleInfo || sampled.sampleInfo.some((info) => info.demResolution < 0)) {
    throw new Error('ArcGIS did not return valid resolution metadata for every sample.')
  }
  return {
    heights: sampled.geometry.points.map((point) => point[2] === sampled.noDataValue ? NaN : point[2]),
    resolutions: [...new Set(sampled.sampleInfo.map((info) => info.demResolution))],
  }
}

export async function runTerrainComparison(getTerrain: () => { elevation: ElevationLayer | null; state: 'pending' | 'ready' | 'failed' }): Promise<string> {
  const response = await fetch('/data/sac-routes.json')
  if (!response.ok) throw new Error(`SAC route data request failed: HTTP ${response.status}.`)
  const route = routeLine(await response.json())
  const routePoints = densify(route.points)
  const provider = await CesiumTerrainProvider.fromUrl(CESIUM_TERRAIN, { requestVertexNormals: true })
  const [pointHeights, routeHeights] = await Promise.all([
    baseline(provider, pointStencil(SAMPLES), true),
    baseline(provider, stencil(routePoints), false),
  ])
  const cesiumPoints = makePointMeasurements(SAMPLES, pointHeights)
  const cesiumRoute = makeProfile(routePoints, routeHeights)
  const lines = [
    'Baseline: Cesium terrain; points use the finest available level and a 10 m nine-point Horn stencil.',
    'Route profile uses level 16 (approximately 3 m mesh detail) and a 10 m five-point stencil.',
    `Route: ${route.name}; first segment, ${routePoints.length} samples.`,
    ...SAMPLES.map((_, i) => `${SAMPLE_NAMES[i]}: ${cesiumPoints[i].h.toFixed(1)} m; slope ${cesiumPoints[i].slope.toFixed(1)}°; aspect ${cesiumPoints[i].aspect.toFixed(1)}°.`),
    'Cesium route profile:',
    ...cesiumRoute.map((point) => `${point.d.toFixed(1)} m: ${point.lon.toFixed(6)}, ${point.lat.toFixed(6)}; height ${point.h.toFixed(1)} m; slope ${point.slope.toFixed(1)}°; aspect ${point.aspect.toFixed(1)}°.`),
  ]
  const { elevation, state } = getTerrain()
  if (!elevation) {
    lines.push(state === 'pending'
      ? 'ArcGIS comparison PENDING: Esri World Elevation is still loading. Retry after it completes.'
      : 'ArcGIS comparison BLOCKED: Esri World Elevation is unavailable.')
  } else {
    try {
      const [pointSamples, routeSamples] = await Promise.all([
        arcgisHeights(elevation, pointStencil(SAMPLES), 'finest-contiguous'),
        arcgisHeights(elevation, stencil(routePoints), 3),
      ])
      const arcgisPoints = makePointMeasurements(SAMPLES, pointSamples.heights)
      const arcgisRoute = makeProfile(routePoints, routeSamples.heights)
      const compared = compareProfiles([...cesiumPoints, ...cesiumRoute], [...arcgisPoints, ...arcgisRoute])
      lines.push(
        `Esri World Elevation point resolution(s): ${pointSamples.resolutions.join(', ')} m; route resolution(s): ${routeSamples.resolutions.join(', ')} m. These are different datasets; vertical references have not been reconciled.`,
        `Samples: ${compared.count}; elevation absolute mean/max ${compared.height.mean.toFixed(2)}/${compared.height.max.toFixed(2)} m.`,
        `Slope absolute mean/max ${compared.slope.mean.toFixed(2)}/${compared.slope.max.toFixed(2)}°; aspect ${compared.aspect.mean.toFixed(2)}/${compared.aspect.max.toFixed(2)}°.`,
        `Samples changing the 30° slope classification: ${compared.classChanges}.`,
        ...compared.rows.map((row) => `${row.lon.toFixed(6)}, ${row.lat.toFixed(6)}: Δheight ${row.height.toFixed(2)} m; Δslope ${row.slope.toFixed(2)}°; Δaspect ${row.aspect.toFixed(2)}°.`),
      )
    } catch (error) {
      lines.push(`ArcGIS comparison BLOCKED: ${message(error)}`)
    }
  }
  return lines.join('\n')
}
