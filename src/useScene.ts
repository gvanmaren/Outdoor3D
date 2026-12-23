import { useEffect, useRef, useState } from 'react'
import '@arcgis/map-components/components/arcgis-scene'
import '@arcgis/map-components/components/arcgis-zoom'
import '@arcgis/map-components/components/arcgis-home'
import '@arcgis/map-components/components/arcgis-daylight'
import '@arcgis/map-components/components/arcgis-expand'
import ArcGISMap from '@arcgis/core/Map.js'
import Basemap from '@arcgis/core/Basemap.js'
import Camera from '@arcgis/core/Camera.js'
import Point from '@arcgis/core/geometry/Point.js'
import ElevationLayer from '@arcgis/core/layers/ElevationLayer.js'
import type Layer from '@arcgis/core/layers/Layer.js'
import SceneLayer from '@arcgis/core/layers/SceneLayer.js'
import TileLayer from '@arcgis/core/layers/TileLayer.js'
import UniqueValueRenderer from '@arcgis/core/renderers/UniqueValueRenderer.js'
import MeshSymbol3D from '@arcgis/core/symbols/MeshSymbol3D.js'
import SnowyWeather from '@arcgis/core/views/3d/environment/SnowyWeather.js'
import { resolveBuildingSource } from './buildingSource'
import { createImageryLayer } from './imagery'
import { layerConfig } from './layerConfig'
import { isNavigationAbort } from './navigation'
import { createPlaceNames } from './placeNames'
import { SlopeOverlay } from './slopeOverlay'
import { SurroundVeil } from './surround'
import { createTrees } from './trees'

const WORLD_TERRAIN = 'https://elevation3d.arcgis.com/arcgis/rest/services/WorldElevation3D/Terrain3D/ImageServer'
const WORLD_HILLSHADE = 'https://services.arcgisonline.com/ArcGIS/rest/services/Elevation/World_Hillshade/MapServer'

export type LayerKey = 'buildings' | 'trees' | 'placeNames'
type StatusKey = 'scene' | 'hillshade' | 'relief' | 'terrain' | LayerKey
export type TerrainState = 'pending' | 'ready' | 'failed'
type Place = { longitude: number; latitude: number }

const initialStatus: Record<StatusKey, string> = {
  scene: 'Starting',
  hillshade: 'Loading Esri World Hillshade',
  relief: 'Waiting for scene',
  terrain: 'Loading Esri World Elevation',
  buildings: 'Checking tiles',
  trees: 'Waiting for scene',
  placeNames: 'Waiting for scene',
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export function useScene() {
  const container = useRef<HTMLDivElement>(null)
  const sceneRef = useRef<HTMLArcgisSceneElement | null>(null)
  const elevation = useRef<ElevationLayer | null>(null)
  const terrainState = useRef<TerrainState>('pending')
  const layers = useRef<Partial<Record<LayerKey, Layer>>>({})
  const slopeLayer = useRef<SlopeOverlay | null>(null)
  const [statuses, setStatuses] = useState(initialStatus)
  const [ready, setReady] = useState(false)
  const [navigationError, setNavigationError] = useState('')
  const [visibility, setVisibility] = useState<Record<LayerKey, boolean>>({ buildings: true, trees: false, placeNames: true })
  const [underground, setUnderground] = useState(false)
  const [brightness, setBrightness] = useState(120)
  const [brightnessError, setBrightnessError] = useState('')
  const [slopeVisible, setSlopeVisible] = useState(false)
  const [slopeOpacity, setSlopeOpacity] = useState(65)
  const [slopeError, setSlopeError] = useState('')
  const visibilityRef = useRef(visibility)
  const brightnessRef = useRef(brightness)

  useEffect(() => {
    if (!container.current) return
    let active = true
    const update = (key: StatusKey, value: string) => {
      if (active) setStatuses((current) => ({ ...current, [key]: value }))
    }
    const scene = document.createElement('arcgis-scene')
    scene.popupDisabled = true
    sceneRef.current = scene
    const zoom = document.createElement('arcgis-zoom')
    zoom.slot = 'top-left'
    const home = document.createElement('arcgis-home')
    home.slot = 'top-left'
    const lighting = document.createElement('arcgis-expand')
    lighting.slot = 'top-left'
    lighting.expandTooltip = 'Daylight and shadows'
    lighting.collapseTooltip = 'Close daylight and shadows'
    const daylight = document.createElement('arcgis-daylight')
    lighting.appendChild(daylight)
    scene.append(zoom, home, lighting)
    const hillshade = new TileLayer({ url: WORLD_HILLSHADE })
    const relief = createImageryLayer(layerConfig.imagery, location.origin)
    const map = new ArcGISMap({ basemap: new Basemap({ baseLayers: [hillshade, new SurroundVeil(), relief] }) })
    void hillshade.load().then(() => {
      update('hillshade', 'Esri World Hillshade layer initialized.')
    }).catch((error: unknown) => update('hillshade', `Unavailable: ${errorMessage(error)}`))
    void relief.load().then(() => {
      update('relief', `${layerConfig.imagery.active === 'hosted' ? 'Hosted' : 'Local'} layer initialized; visual alignment and actual tile responses require verification.`)
    }).catch((error: unknown) => update('relief', `Unavailable: ${errorMessage(error)}`))
    scene.map = map
    scene.camera = new Camera({ position: { longitude: 7.955, latitude: 46.5, z: 10000 }, heading: 0, tilt: 45 })
    container.current.appendChild(scene)
    void scene.viewOnReady().then(() => {
      if (!active) return
      scene.view.environment.weather = new SnowyWeather({
        cloudCover: 0,
        precipitation: 0,
        snowCover: 'disabled',
      })
      setSceneBrightness(brightnessRef.current)
      setReady(true)
      update('scene', 'Ready — see terrain status for ground elevation.')
      const buildingPath = resolveBuildingSource(layerConfig.buildings.url).proxyLayerPath
      const buildings = new SceneLayer({
        url: `${location.origin}${buildingPath}`,
        title: '3D buildings',
        visible: visibilityRef.current.buildings,
        popupEnabled: false,
        outFields: ['*'],
        copyright: layerConfig.buildings.copyright,
      })
      const trees = createTrees(scene.view, visibilityRef.current.trees, message => update('trees', message))
      const placeNames = createPlaceNames(visibilityRef.current.placeNames)
      const slope = new SlopeOverlay(message => { if (active) setSlopeError(message) })
      slopeLayer.current = slope
      layers.current = { buildings, trees, placeNames }
      map.addMany([slope, buildings, trees, placeNames])
      void placeNames.load().then(() => scene.view.whenLayerView(placeNames)).then(() => {
        update('placeNames', 'Local swisstopo names and curated places initialized.')
      }).catch((error: unknown) => update('placeNames', `Unavailable: ${errorMessage(error)}`))
      void (async () => {
        const response = await fetch(`${buildingPath}?f=json`)
        if (!response.ok) {
          const value: unknown = await response.json()
          const detail = typeof value === 'object' && value !== null && 'error' in value && typeof value.error === 'string'
            ? value.error : `HTTP ${response.status}`
          throw new Error(detail)
        }
        await buildings.load()
        if (!active) return
        let stylingStatus = 'using service styling'
        if (layerConfig.buildings.styling === 'swiss') {
          const originalRenderer = buildings.renderer
          if (buildings.fields.some(field => field.name === 'DACH') &&
              originalRenderer?.type === 'simple' && originalRenderer.symbol?.type === 'mesh-3d') {
            buildings.renderer = new UniqueValueRenderer({
              field: 'DACH',
              defaultSymbol: originalRenderer.symbol.clone(),
              uniqueValueInfos: [{
                value: 0,
                label: 'Building body',
                symbol: new MeshSymbol3D({
                  symbolLayers: [{ type: 'fill', material: { color: '#65452f', colorMixMode: 'replace' } }],
                }),
              }, {
                value: 1,
                label: 'Roof',
                symbol: new MeshSymbol3D({
                  symbolLayers: [{ type: 'fill', material: { color: '#b0bbc5', colorMixMode: 'replace' } }],
                }),
              }],
            })
            stylingStatus = 'with dark timber walls and muted snow-colored roofs'
          } else {
            stylingStatus = 'using service styling; Swiss styling requires a DACH field and a simple mesh renderer'
          }
        }
        await scene.view.whenLayerView(buildings)
        update('buildings', `3D object scene layer initialized ${stylingStatus}. Terrain alignment remains unverified.`)
      })().catch((error: unknown) => update('buildings', `Unavailable: ${errorMessage(error)}`))
    }).catch((error: unknown) => update('scene', `Unavailable: ${errorMessage(error)}`))

    const terrain = new ElevationLayer({ url: WORLD_TERRAIN })
    void terrain.load().then(() => {
      if (!active) return
      elevation.current = terrain
      terrainState.current = 'ready'
      map.ground.layers.add(terrain)
      update('terrain', 'Esri World Elevation layer loaded; verify terrain alignment and vertical references.')
    }).catch((error: unknown) => {
      if (!active) return
      terrainState.current = 'failed'
      update('terrain', `Esri World Elevation is unavailable: ${errorMessage(error)}`)
    })

    return () => {
      active = false
      sceneRef.current = null
      elevation.current = null
      terrainState.current = 'pending'
      layers.current = {}
      slopeLayer.current = null
      scene.remove()
    }
  }, [])

  function setLayerVisibility(key: LayerKey, visible: boolean) {
    visibilityRef.current = { ...visibilityRef.current, [key]: visible }
    const layer = layers.current[key]
    if (layer) layer.visible = visible
    setVisibility(visibilityRef.current)
  }

  function setUndergroundInspection(enabled: boolean) {
    const ground = sceneRef.current?.map?.ground
    if (!ground) return
    ground.navigationConstraint = { type: enabled ? 'none' : 'stay-above' }
    ground.opacity = enabled ? 0.4 : 1
    setUnderground(enabled)
  }

  function setSlopeVisibility(visible: boolean) {
    if (!slopeLayer.current) return
    slopeLayer.current.visible = visible
    if (visible) setSlopeError('')
    setSlopeVisible(visible)
  }

  function changeSlopeOpacity(value: number) {
    if (!slopeLayer.current) return
    slopeLayer.current.opacity = value / 100
    setSlopeOpacity(value)
  }

  function setSceneBrightness(value: number) {
    const canvas = sceneRef.current?.view?.container?.querySelector('canvas')
    if (!canvas) {
      setBrightnessError('The scene canvas is unavailable; brightness could not be changed.')
      return
    }
    canvas.style.filter = value === 100 ? '' : `brightness(${value}%)`
    brightnessRef.current = value
    setBrightness(value)
    setBrightnessError('')
  }

  async function goToPlace(place: Place) {
    const scene = sceneRef.current
    if (!scene || !ready) return
    setNavigationError('')
    try {
      await scene.goTo({
        target: new Point({ longitude: place.longitude, latitude: place.latitude }),
        scale: 35000,
        tilt: 55,
        heading: 0,
      })
    } catch (error) {
      if (!isNavigationAbort(error)) {
        setNavigationError(`Navigation failed: ${errorMessage(error)}`)
      }
    }
  }

  return { container, sceneRef, elevation, terrainState, statuses, ready, visibility, setLayerVisibility, slopeVisible, slopeOpacity, slopeError, setSlopeVisibility, changeSlopeOpacity, underground, setUndergroundInspection, brightness, brightnessError, setSceneBrightness, goToPlace, navigationError }
}
