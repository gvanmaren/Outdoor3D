import BaseTileLayer from '@arcgis/core/layers/BaseTileLayer.js'

const REGION = { west: 7.78, east: 8.13, south: 46.5, north: 46.72 }
const REACH = 0.45
const LAT0 = (REGION.south + REGION.north) / 2
const LON0 = (REGION.west + REGION.east) / 2
const M_LON = 111320 * Math.cos(LAT0 * Math.PI / 180)
const M_LAT = 110574
const HALF_W = (REGION.east - REGION.west) * M_LON / 2
const HALF_H = (REGION.north - REGION.south) * M_LAT / 2
const CORNER = 3000
const SIZE = 256

const n = 2 ** 17
const tileX = (lon: number) => (lon + 180) / 360 * n
const tileY = (lat: number) => (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * n
const worldHalf = 20037508.342789244
export const RELIEF_EXTENT = {
  xmin: (Math.floor(tileX(REGION.west)) / n * 2 - 1) * worldHalf,
  xmax: (Math.ceil(tileX(REGION.east)) / n * 2 - 1) * worldHalf,
  ymin: (1 - Math.ceil(tileY(REGION.south)) / n * 2) * worldHalf,
  ymax: (1 - Math.floor(tileY(REGION.north)) / n * 2) * worldHalf,
  spatialReference: { wkid: 3857 },
}

export function surroundOpacity(lat: number, lon: number): number {
  if (lat < REGION.south - REACH || lat > REGION.north + REACH ||
      lon < REGION.west - REACH || lon > REGION.east + REACH) return 1
  const qx = Math.abs((lon - LON0) * M_LON) - (HALF_W - CORNER)
  const qy = Math.abs((lat - LAT0) * M_LAT) - (HALF_H - CORNER)
  const distance = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - CORNER
  const t = Math.min(1, Math.max(0, distance / (REACH * M_LAT * 0.9)))
  const veil = 0.52 + 0.46 * t * t * (3 - 2 * t)
  // Combine Firn's hillshade brightness and navy veil in one overlay.
  return 1 - 0.62 * (1 - veil)
}

export class SurroundVeil extends BaseTileLayer {
  override async fetchTile(level: number, row: number, col: number): Promise<HTMLCanvasElement> {
    const canvas = document.createElement('canvas')
    canvas.width = SIZE
    canvas.height = SIZE
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Unable to create the surrounding relief overlay.')
    const image = ctx.createImageData(SIZE, SIZE)
    const n = 2 ** level
    for (let y = 0; y < SIZE; y++) {
      const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (row + (y + 0.5) / SIZE) / n))) * 180 / Math.PI
      for (let x = 0; x < SIZE; x++) {
        const lon = (col + (x + 0.5) / SIZE) / n * 360 - 180
        const index = (y * SIZE + x) * 4
        image.data[index] = 10
        image.data[index + 1] = 16
        image.data[index + 2] = 27
        image.data[index + 3] = Math.round(surroundOpacity(lat, lon) * 255)
      }
    }
    ctx.putImageData(image, 0, 0)
    return canvas
  }
}
