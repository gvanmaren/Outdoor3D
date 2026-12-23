export type TreePoint = { id: number; samplingId?: number; longitude: number; latitude: number }
export type TreeCenter = { longitude: number; latitude: number }

export const TREE_RADIUS = 3000

export function treeDistance(a: TreeCenter, b: TreeCenter): number {
  const x = (a.longitude - b.longitude) * 111320 * Math.cos(b.latitude * Math.PI / 180)
  const y = (a.latitude - b.latitude) * 111132
  return Math.hypot(x, y)
}

export function treeVisibilityRadius(id: number): number {
  const cohort = (id / 2) % 8
  const mixed = Math.imul(id ^ (id >>> 16), 0x45d9f3b)
  const fraction = (mixed >>> 0) / 0x100000000
  if (cohort === 0) return 2100 + 900 * fraction
  if (cohort < 3) return 900 + 1200 * fraction
  return 400 + 700 * fraction
}

export function treeRevealFraction(id: number): number {
  return (Math.imul(id ^ (id >>> 13), 0x9e3779b1) >>> 0) / 0x100000000
}

export function visibleTreeIds(points: TreePoint[], center: TreeCenter, reveal = 1): number[] {
  return points
    .filter(point => {
      const samplingId = point.samplingId ?? point.id
      return treeDistance(point, center) <= treeVisibilityRadius(samplingId) &&
        (reveal === 1 || treeRevealFraction(samplingId) < reveal)
    })
    .map(point => point.id)
}
