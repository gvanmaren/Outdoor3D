import { Cartographic, EllipsoidGeodesic } from 'cesium'

export type LonLat = [number, number]
export interface ProfilePoint {
  lon: number
  lat: number
  h: number
  d: number
  slope: number
  aspect: number
}

const SPACING = 10
const MAX_POINTS = 2500
const STENCIL = 10

function distance(a: LonLat, b: LonLat): number {
  const geodesic = new EllipsoidGeodesic(Cartographic.fromDegrees(...a), Cartographic.fromDegrees(...b))
  return geodesic.surfaceDistance
}

export function densify(points: LonLat[]): LonLat[] {
  if (points.length < 2) return points.slice()
  const length = points.slice(1).reduce((sum, point, index) => sum + distance(points[index], point), 0)
  const spacing = Math.max(SPACING, length / MAX_POINTS)
  const result: LonLat[] = [points[0]]
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]]
    const n = Math.max(1, Math.round(distance(a, b) / spacing))
    for (let k = 1; k <= n; k++) result.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n])
  }
  return result
}

export function stencil(points: LonLat[]): LonLat[] {
  return points.flatMap(([lon, lat]) => {
    const dLat = STENCIL / 111_320
    const dLon = STENCIL / (111_320 * Math.cos(lat * Math.PI / 180))
    return [[lon, lat], [lon, lat + dLat], [lon, lat - dLat], [lon + dLon, lat], [lon - dLon, lat]] as LonLat[]
  })
}

export function pointStencil(points: LonLat[]): LonLat[] {
  return points.flatMap(([lon, lat]) => {
    const dLat = STENCIL / 111_320
    const dLon = STENCIL / (111_320 * Math.cos(lat * Math.PI / 180))
    return [1, 0, -1].flatMap((row) => [-1, 0, 1].map((col): LonLat => [lon + col * dLon, lat + row * dLat]))
  })
}

export function makePointMeasurements(points: LonLat[], heights: number[]): ProfilePoint[] {
  if (heights.length !== points.length * 9 || heights.some((h) => !Number.isFinite(h))) {
    throw new Error('Point elevation samples are incomplete or invalid; comparison cannot continue.')
  }
  return points.map(([lon, lat], index) => {
    const [a, b, c, d, h, f, g, i, j] = heights.slice(index * 9, index * 9 + 9)
    const dx = (c + 2 * f + j - (a + 2 * d + g)) / (8 * STENCIL)
    const dy = (a + 2 * b + c - (g + 2 * i + j)) / (8 * STENCIL)
    return { lon, lat, h, d: 0, slope: Math.atan(Math.hypot(dx, dy)) * 180 / Math.PI, aspect: (Math.atan2(-dx, -dy) * 180 / Math.PI + 360) % 360 }
  })
}

export function makeProfile(points: LonLat[], heights: number[]): ProfilePoint[] {
  if (heights.length !== points.length * 5 || heights.some((h) => !Number.isFinite(h))) {
    throw new Error('Elevation samples are incomplete or invalid; comparison cannot continue.')
  }
  let d = 0
  return points.map(([lon, lat], i) => {
    const [h, n, s, e, w] = heights.slice(i * 5, i * 5 + 5)
    const dx = (e - w) / (2 * STENCIL)
    const dy = (n - s) / (2 * STENCIL)
    if (i > 0) d += distance(points[i - 1], points[i])
    return { lon, lat, h, d, slope: Math.atan(Math.hypot(dx, dy)) * 180 / Math.PI, aspect: (Math.atan2(-dx, -dy) * 180 / Math.PI + 360) % 360 }
  })
}

export function compareProfiles(baseline: ProfilePoint[], candidate: ProfilePoint[]) {
  if (!baseline.length || baseline.length !== candidate.length) throw new Error('Profiles must contain the same nonzero number of samples.')
  let heightSum = 0
  let slopeSum = 0
  let aspectSum = 0
  let maxHeight = 0
  let maxSlope = 0
  let maxAspect = 0
  let classChanges = 0
  const rows = baseline.map((a, i) => {
    const b = candidate[i]
    if (a.lon !== b.lon || a.lat !== b.lat) throw new Error('Profile sample coordinates do not match.')
    const height = Math.abs(b.h - a.h)
    const slope = Math.abs(b.slope - a.slope)
    const aspect = Math.abs(((b.aspect - a.aspect + 540) % 360) - 180)
    if (![height, slope, aspect].every(Number.isFinite)) throw new Error('Profile contains invalid measurements.')
    heightSum += height
    slopeSum += slope
    aspectSum += aspect
    maxHeight = Math.max(maxHeight, height)
    maxSlope = Math.max(maxSlope, slope)
    maxAspect = Math.max(maxAspect, aspect)
    if ((a.slope >= 30) !== (b.slope >= 30)) classChanges++
    return { lon: a.lon, lat: a.lat, distance: a.d, height, slope, aspect }
  })
  return {
    count: rows.length, rows,
    height: { mean: heightSum / rows.length, max: maxHeight },
    slope: { mean: slopeSum / rows.length, max: maxSlope },
    aspect: { mean: aspectSum / rows.length, max: maxAspect },
    classChanges,
  }
}
