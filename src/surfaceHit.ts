import type Point from '@arcgis/core/geometry/Point.js'
import type { SceneViewGraphicHit, SceneViewHit } from '@arcgis/core/views/types.js'
import type Layer from '@arcgis/core/layers/Layer.js'
import { PLACE_NAMES_LAYER_ID } from './placeNames'
import { WEATHER_PLACES_LAYER, WEATHER_STATIONS_LAYER } from './weather'

export function surfaceExclusions(map: { findLayerById(id: string): Layer | null | undefined } | null | undefined): Layer[] {
  if (!map) return []
  return [PLACE_NAMES_LAYER_ID, WEATHER_PLACES_LAYER, WEATHER_STATIONS_LAYER]
    .map(id => map.findLayerById(id)).filter((layer): layer is Layer => !!layer)
}

type SurfaceHit = { mapPoint?: Point | null; distance: number }

export function nearestSurfacePoint(hits: readonly SurfaceHit[]): Point | null {
  let point: Point | null = null
  let distance = Infinity
  for (const hit of hits) {
    if (hit.mapPoint && hit.distance >= 0 && hit.distance < distance) {
      point = hit.mapPoint
      distance = hit.distance
    }
  }
  return point
}

export function nearestObjectHit(result: { ground: SurfaceHit; results: readonly SceneViewHit[] }): SceneViewGraphicHit | null {
  const point = nearestSurfacePoint([result.ground, ...result.results])
  if (!point) return null
  // Draped lines can share the terrain distance but have a distinct hit point.
  return result.results.find((hit): hit is SceneViewGraphicHit => hit.type === 'graphic' && !!hit.mapPoint &&
    (hit.mapPoint === point || (point === result.ground.mapPoint && hit.distance === result.ground.distance))) ?? null
}

export function selectableObjectHit(result: { ground: SurfaceHit; results: readonly SceneViewHit[] }): SceneViewGraphicHit | null {
  const weatherHit = result.results.find((item): item is SceneViewGraphicHit => item.type === 'graphic' &&
    (item.layer.id === WEATHER_PLACES_LAYER || item.layer.id === WEATHER_STATIONS_LAYER))
  if (!weatherHit) return nearestObjectHit(result)
  const nearerObject = result.results.find((item): item is SceneViewGraphicHit => item.type === 'graphic' &&
    item !== weatherHit && !!item.mapPoint && item.distance >= 0 &&
    item.distance < weatherHit.distance)
  if (nearerObject) return nearerObject
  return weatherHit
}
