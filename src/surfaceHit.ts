import type Point from '@arcgis/core/geometry/Point.js'
import type { SceneViewGraphicHit, SceneViewHit } from '@arcgis/core/views/types.js'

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
