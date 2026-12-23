import TileLayer from '@arcgis/core/layers/TileLayer.js'
import WebTileLayer from '@arcgis/core/layers/WebTileLayer.js'
import TileInfo from '@arcgis/core/layers/support/TileInfo.js'
import type { ImageryConfig } from './layerConfig'
import { RELIEF_EXTENT } from './surround'

export function createImageryLayer(config: ImageryConfig, origin: string): TileLayer | WebTileLayer {
  if (config.active === 'hosted') return new TileLayer({ url: config.hosted.url, minScale: 0, maxScale: 0 })

  const tileInfo = TileInfo.create({ numLODs: 18 })
  tileInfo.lods = tileInfo.lods.filter((lod) => lod.level >= 8)
  return new WebTileLayer({
    urlTemplate: `${origin}${config.local.urlTemplate}`,
    tileInfo,
    fullExtent: RELIEF_EXTENT,
    copyright: 'swisstopo',
  })
}
