export const BUILDINGS_PROXY_PATH = '/arcgis/rest/services/buildings/SceneServer'

export function resolveBuildingSource(value: string) {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new Error('Invalid building layer URL.')
  }
  const path = url.pathname.match(/^((?:\/[a-zA-Z0-9_-]+)+\/SceneServer)\/layers\/(\d+)\/?$/)
  if (url.protocol !== 'https:' || !/^(?:tiles|services\d*)\.arcgis\.com$/.test(url.hostname) ||
      url.port || url.username || url.password || url.search || url.hash || !path) {
    throw new Error('Building layer URL must be an HTTPS ArcGIS Online SceneServer layer URL without credentials or query parameters.')
  }
  return {
    sceneUrl: `${url.origin}${path[1]}`,
    proxyLayerPath: `${BUILDINGS_PROXY_PATH}/layers/${path[2]}`,
  }
}
