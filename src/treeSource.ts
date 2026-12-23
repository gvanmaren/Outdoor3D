import { TREE_RADIUS, treeDistance } from './treeSampling'
import type { TreeCenter } from './treeSampling'

const CELL_SIZE = 0.01
const CELL_MARGIN = 800

export type TreeCell = { id: string; xmin: number; ymin: number; xmax: number; ymax: number }
type Bounds = { xmin: number; ymin: number; xmax: number; ymax: number }

export function treeCells(center: TreeCenter, bounds: Bounds): TreeCell[] {
  const radius = TREE_RADIUS + CELL_MARGIN
  const latitudeRadius = radius / 111132
  const maxLatitude = Math.min(89.9, Math.abs(center.latitude) + latitudeRadius)
  const longitudeRadius = radius / (111320 * Math.cos(maxLatitude * Math.PI / 180))
  const xmin = Math.max(bounds.xmin, center.longitude - longitudeRadius)
  const xmax = Math.min(bounds.xmax, center.longitude + longitudeRadius)
  const ymin = Math.max(bounds.ymin, center.latitude - latitudeRadius)
  const ymax = Math.min(bounds.ymax, center.latitude + latitudeRadius)
  if (xmin > xmax || ymin > ymax) return []

  const cells: TreeCell[] = []
  for (let x = Math.floor(xmin / CELL_SIZE); x <= Math.floor(xmax / CELL_SIZE); x++) {
    for (let y = Math.floor(ymin / CELL_SIZE); y <= Math.floor(ymax / CELL_SIZE); y++) {
      const west = x * CELL_SIZE
      const south = y * CELL_SIZE
      if (treeDistance({ longitude: west + CELL_SIZE / 2, latitude: south + CELL_SIZE / 2 }, center) <= radius) {
        cells.push({ id: `${x}:${y}`, xmin: west, ymin: south, xmax: (x + 1) * CELL_SIZE, ymax: (y + 1) * CELL_SIZE })
      }
    }
  }
  return cells.sort((a, b) => treeDistance({ longitude: a.xmin + CELL_SIZE / 2, latitude: a.ymin + CELL_SIZE / 2 }, center) -
    treeDistance({ longitude: b.xmin + CELL_SIZE / 2, latitude: b.ymin + CELL_SIZE / 2 }, center))
}

export function pointInTreeCell(cell: TreeCell, longitude: number, latitude: number): boolean {
  return longitude >= cell.xmin && longitude < cell.xmax && latitude >= cell.ymin && latitude < cell.ymax
}

export async function collectTreePages<T>(
  fetchPage: (start: number) => Promise<{ features: T[]; exceededTransferLimit?: boolean }>,
): Promise<T[]> {
  const features: T[] = []
  let more: boolean
  do {
    const page = await fetchPage(features.length)
    if (page.exceededTransferLimit && !page.features.length) {
      throw new Error('Tree service returned an empty page before all results were retrieved.')
    }
    features.push(...page.features)
    more = page.exceededTransferLimit === true
  } while (more)
  return features
}
