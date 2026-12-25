export type ImageryConfig = {
  active: 'hosted' | 'local'
  hosted: { url: string }
  local: { urlTemplate: string }
}

export const layerConfig: {
  imagery: ImageryConfig
  buildings: { url: string; styling: 'swiss' | 'service'; copyright: string }
  trees: { url: string }
} = {
  imagery: {
    active: 'hosted',
    hosted: {
      url: 'https://tiles.arcgis.com/tiles/oQnbmhWcCuy4gMUa/arcgis/rest/services/skitouring__relief_winter_maxres_tif/MapServer',
    },
    local: {
      urlTemplate: '/tiles/relief-winter/{level}/{col}/{row}.webp',
    },
  },
  buildings: {
    url: 'https://services6.arcgis.com/oQnbmhWcCuy4gMUa/arcgis/rest/services/Swiss__buildings_firn_wm/SceneServer/layers/0',
    styling: 'swiss',
    copyright: '© swisstopo',
  },
  trees: {
    url: 'https://services6.arcgis.com/oQnbmhWcCuy4gMUa/arcgis/rest/services/skitouring__trees_50pct_wgs84/SceneServer/layers/0',
  },
}
