import WebTileLayer from '@arcgis/core/layers/WebTileLayer.js'
import TileInfo from '@arcgis/core/layers/support/TileInfo.js'
import type { AbortOptions } from '@arcgis/core/core/promiseUtils.js'

const COVERAGE = { west: 5.140242, south: 45.398181, east: 11.47757, north: 48.230651 }
const SIZE = 256
const tileX = (longitude: number, n: number) => (longitude + 180) / 360 * n
const tileY = (latitude: number, n: number) => (1 - Math.asinh(Math.tan(latitude * Math.PI / 180)) / Math.PI) / 2 * n

export function slopeTileInCoverage(level: number, row: number, col: number): boolean {
  if (!Number.isInteger(level) || level < 0 || level > 17 || !Number.isInteger(row) || !Number.isInteger(col)) return false
  const n = 2 ** level
  return col >= Math.floor(tileX(COVERAGE.west, n)) && col <= Math.floor(tileX(COVERAGE.east, n)) &&
    row >= Math.floor(tileY(COVERAGE.north, n)) && row <= Math.floor(tileY(COVERAGE.south, n))
}

export class SlopeOverlay extends WebTileLayer {
  private readonly reportError: (message: string) => void

  constructor(reportError: (message: string) => void) {
    super()
    this.title = 'Slope steepness'
    this.visible = false
    this.opacity = 0.65
    this.copyright = '© swisstopo'
    this.tileInfo = TileInfo.create({ numLODs: 18 })
    this.urlTemplate = 'https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.hangneigung-ueber_30/default/current/3857/{level}/{col}/{row}.png'
    this.reportError = reportError
  }

  override async fetchTile(level: number, row: number, col: number, options?: AbortOptions): Promise<HTMLImageElement> {
    if (!slopeTileInCoverage(level, row, col)) {
      const canvas = document.createElement('canvas')
      canvas.width = SIZE
      canvas.height = SIZE
      const image = new Image()
      image.src = canvas.toDataURL()
      await image.decode()
      return image
    }
    try {
      const response = await fetch(this.getTileUrl(level, row, col), { signal: options?.signal })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const url = URL.createObjectURL(await response.blob())
      try {
        const image = new Image()
        image.src = url
        await image.decode()
        return image
      } finally {
        URL.revokeObjectURL(url)
      }
    } catch (error) {
      if (!options?.signal?.aborted) {
        this.reportError(`Slope tiles unavailable: ${error instanceof Error ? error.message : String(error)}`)
      }
      throw error
    }
  }
}
