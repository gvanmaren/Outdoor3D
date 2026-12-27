import ObjectSymbol3DLayer from '@arcgis/core/symbols/ObjectSymbol3DLayer.js'
import PointSymbol3D from '@arcgis/core/symbols/PointSymbol3D.js'
import type Point from '@arcgis/core/geometry/Point.js'
import { surfaceDistance } from './geography'
import { weatherDescription, type Forecast, type WeatherIcon } from './weather'

type Part = {
  layer: ObjectSymbol3DLayer
  width: number
  depth: number
  height: number
  position: (seconds: number) => [number, number, number]
}

export function forecastGroundElevation(
  point: Point,
  sampler: { queryElevation(point: Point): Point | null | undefined; noDataValue?: number | null } | null,
): number | null {
  const elevation = sampler?.queryElevation(point.clone())?.z
  return elevation != null && Number.isFinite(elevation) && elevation !== sampler?.noDataValue ? elevation : null
}

export function forecastSymbolSize(
  scale: number,
  camera: { latitude: number; longitude: number; z: number } | null,
  place: { latitude: number; longitude: number },
  elevation: number | null,
  fieldOfView: number,
  viewportDiagonal: number,
): number {
  const horizontalDistance = camera ? surfaceDistance(camera, place) : 0
  const distance = camera && elevation !== null ? Math.hypot(horizontalDistance, camera.z - elevation) : horizontalDistance
  const distanceSize = viewportDiagonal > 0 ? distance * 2 * Math.tan(fieldOfView * Math.PI / 360) * 44 / viewportDiagonal : 0
  const scaleSize = scale / (96 * 39.37) * 44
  // The scene scale protects nearby symbols; camera distance protects distant ones.
  return Math.max(12, Math.min(20_000, Math.max(scaleSize, distanceSize)))
}

export function createForecastSymbol(forecast: Forecast, icon: WeatherIcon = weatherDescription(forecast.code, forecast.isDay).icon, windStreaks = true) {
  if (icon === 'unknown') return null
  const parts: Part[] = []
  const wind = forecast.wind !== null && Number.isFinite(forecast.wind) ? Math.max(0, Math.min(100, forecast.wind)) : 0
  const add = (color: string, dimensions: [number, number, number], position: Part['position'], snow = false) => {
    const [width, depth, height] = dimensions
    const layer = new ObjectSymbol3DLayer({
      resource: { primitive: snow ? 'diamond' : 'sphere' },
      material: { color },
      anchor: 'relative',
      castShadows: false,
    })
    parts.push({ layer, width, depth, height, position })
  }

  if (icon === 'partly-cloudy-day' || icon === 'partly-cloudy-night') {
    add(icon === 'partly-cloudy-day' ? '#ffcf60' : '#d9e1ed', [.42, .42, .42], () => [-.18, .1, .4])
    add('#e5eef6', [.42, .34, .27], () => [-.2, -.1, .12])
    add('#e5eef6', [.5, .4, .4], () => [.04, -.1, .2])
    add('#e5eef6', [.36, .3, .26], () => [.27, -.1, .11])
  } else if (icon === 'sun' || icon === 'moon') {
    add(icon === 'sun' ? '#ffcf60' : '#d9e1ed', [.52, .52, .52], () => [0, 0, .12])
    if (icon === 'sun') {
      for (let i = 0; i < 8; i++) {
        const angle = i * Math.PI / 4
        add('#ffb938', [.09, .09, .09], () => [Math.cos(angle) * .37, 0, .12 + Math.sin(angle) * .37])
      }
    } else {
      add('#9aa9bf', [.13, .1, .13], () => [-.09, -.23, .18])
      add('#9aa9bf', [.09, .08, .09], () => [.1, -.24, .03])
    }
  } else {
    const color = icon === 'storm' ? '#879bad' : '#e5eef6'
    add(color, [.5, .38, .32], () => [-.24, 0, .18])
    add(color, [.58, .45, .48], () => [0, 0, .28])
    add(color, [.42, .34, .3], () => [.26, 0, .17])
    if (icon === 'rain' || icon === 'snow' || icon === 'storm') {
      const snow = icon === 'snow'
      for (let i = 0; i < 8; i++) {
        add(snow ? '#bce5ff' : '#39aaf5', snow ? [.065, .065, .065] : [.025, .025, .13], seconds => {
          const progress = (seconds / (snow ? 3.5 : 1.4) + i / 8) % 1
          return [
            (i % 4 - 1.5) * .17 + (snow ? Math.sin(seconds + i) * .04 : 0) + progress * wind / 500,
            i < 4 ? -.12 : .12,
            -.04 - progress * .55,
          ]
        }, snow)
      }
    }
    if (icon === 'storm') {
      add('#ffce54', [.08, .07, .23], () => [.02, -.24, -.12])
      add('#ffce54', [.18, .07, .07], () => [.06, -.24, -.21])
      add('#ffce54', [.08, .07, .2], () => [.1, -.24, -.29])
    }
  }

  if (wind > 0 && windStreaks) {
    for (let i = 0; i < 3; i++) {
      add('#93d5ed', [.2, .025, .025], seconds => [
        ((seconds * (.2 + wind / 100) + i / 3) % 1 - .5) * 1.1,
        -.3,
        -.37 - i * .09,
      ])
    }
  }

  const symbol = new PointSymbol3D({
    symbolLayers: parts.map(part => part.layer),
    verticalOffset: { screenLength: 65, minWorldLength: 25, maxWorldLength: 3000 },
    callout: { type: 'line', size: 1, color: 'white', border: { color: '#304556' } },
  })
  const update = (seconds: number, size: number) => {
    for (const part of parts) {
      const [x, y, z] = part.position(seconds)
      part.layer.width = part.width * size
      part.layer.depth = part.depth * size
      part.layer.height = part.height * size
      // All parts share one map anchor, including the precipitation below the cloud.
      part.layer.anchorPosition = { x: -x / part.width, y: -y / part.depth, z: -z / part.height }
    }
    // GraphicsLayer redraws on symbol assignment, not nested anchor changes.
    return symbol.clone()
  }
  update(0, 100)
  return { symbol, update, animated: (wind > 0 && windStreaks) || icon === 'rain' || icon === 'snow' || icon === 'storm' }
}

export function createWindSockSymbol(wind: number | null, direction: number | null) {
  if (wind === null || !Number.isFinite(wind) || wind <= 0 ||
      direction === null || !Number.isFinite(direction) || direction < 0 || direction > 360) return null
  const radians = (direction + 180) * Math.PI / 180
  const parts: { layer: ObjectSymbol3DLayer; width: number; depth: number; height: number; x: number; y: number; z: number }[] = []
  const add = (color: string, width: number, depth: number, height: number, x: number, y: number, z: number, pole = false) => {
    const layer = new ObjectSymbol3DLayer({
      resource: { primitive: pole ? 'cylinder' : 'sphere' },
      material: { color }, anchor: 'relative', castShadows: false,
    })
    parts.push({ layer, width, depth, height, x, y, z })
  }
  add('#d9e1ed', .025, .025, .45, 0, 0, -.54, true)
  for (let i = 0; i < 5; i++) {
    const distance = .08 + i * .1
    const diameter = .16 - i * .02
    add(i % 2 ? '#f5f5f5' : '#f1663c', diameter, diameter, diameter,
      Math.sin(radians) * distance, Math.cos(radians) * distance, -.36 - i * .025)
  }
  const symbol = new PointSymbol3D({
    symbolLayers: parts.map(part => part.layer),
    verticalOffset: { screenLength: 65, minWorldLength: 25, maxWorldLength: 3000 },
  })
  const update = (size: number) => {
    for (const part of parts) {
      part.layer.width = part.width * size
      part.layer.depth = part.depth * size
      part.layer.height = part.height * size
      part.layer.anchorPosition = { x: -part.x / part.width, y: -part.y / part.depth, z: -part.z / part.height }
    }
    return symbol.clone()
  }
  update(100)
  return { symbol, update }
}
