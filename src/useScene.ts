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
import WebTileLayer from '@arcgis/core/layers/WebTileLayer.js'
import TileInfo from '@arcgis/core/layers/support/TileInfo.js'
import UniqueValueRenderer from '@arcgis/core/renderers/UniqueValueRenderer.js'
import MeshSymbol3D from '@arcgis/core/symbols/MeshSymbol3D.js'
import SnowyWeather from '@arcgis/core/views/3d/environment/SnowyWeather.js'
import { isNavigationAbort } from './navigation'
import { RELIEF_EXTENT, SurroundVeil } from './surround'
import { createTrees } from './trees'

const WORLD_TERRAIN = 'https://elevation3d.arcgis.com/arcgis/rest/services/WorldElevation3D/Terrain3D/ImageServer'
const BUILDINGS = '/arcgis/rest/services/swissbuildings3D/SceneServer/layers/0'

export type LayerKey = 'buildings' | 'trees'
type StatusKey = 'scene' | 'relief' | 'terrain' | LayerKey
export type TerrainState = 'pending' | 'ready' | 'failed'
type Place = { longitude: number; latitude: number }

const initialStatus: Record<StatusKey, string> = {
  scene: 'Starting',
  relief: 'Waiting for scene',
  terrain: 'Loading Esri World Elevation',
  buildings: 'Checking tiles',
  trees: 'Waiting for scene',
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
  const [statuses, setStatuses] = useState(initialStatus)
  const [ready, setReady] = useState(false)
  const [navigationError, setNavigationError] = useState('')
  const [visibility, setVisibility] = useState<Record<LayerKey, boolean>>({ buildings: true, trees: false })
  const [underground, setUnderground] = useState(false)
  const [brightness, setBrightness] = useState(100)
  const [brightnessError, setBrightnessError] = useState('')
  const visibilityRef = useRef(visibility)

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
    const hillshade = new WebTileLayer({
      urlTemplate: 'https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.swissalti3d-reliefschattierung/default/current/3857/{level}/{col}/{row}.png',
      tileInfo: TileInfo.create({ numLODs: 17 }),
      copyright: 'swisstopo',
    })
    const reliefTiles = TileInfo.create({ numLODs: 18 })
    reliefTiles.lods = reliefTiles.lods.filter((lod) => lod.level >= 8)
    const relief = new WebTileLayer({
      urlTemplate: `${location.origin}/tiles/relief-winter/{level}/{col}/{row}.webp`,
      tileInfo: reliefTiles,
      fullExtent: RELIEF_EXTENT,
      copyright: 'swisstopo',
    })
    const map = new ArcGISMap({ basemap: new Basemap({ baseLayers: [hillshade, new SurroundVeil(), relief] }) })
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
      setReady(true)
      update('scene', 'Ready — see terrain status for ground elevation.')
      update('relief', 'Layer initialized; visual alignment and actual tile responses require verification.')
      const buildings = new SceneLayer({
        url: `${location.origin}${BUILDINGS}`,
        title: 'Swiss 3D buildings',
        visible: visibilityRef.current.buildings,
        popupEnabled: false,
        outFields: ['*'],
        copyright: '© swisstopo',
      })
      const trees = createTrees(scene.view, visibilityRef.current.trees, message => update('trees', message))
      layers.current = { buildings, trees }
      map.addMany([buildings, trees])
      void (async () => {
        const response = await fetch(`${BUILDINGS}?f=json`)
        if (!response.ok) {
          const value: unknown = await response.json()
          const detail = typeof value === 'object' && value !== null && 'error' in value && typeof value.error === 'string'
            ? value.error : `HTTP ${response.status}`
          throw new Error(detail)
        }
        await buildings.load()
        if (!active) return
        if (!buildings.fields.some(field => field.name === 'DACH')) {
          throw new Error('The building layer is missing its roof attribute.')
        }
        const originalRenderer = buildings.renderer
        if (originalRenderer?.type !== 'simple' || originalRenderer.symbol?.type !== 'mesh-3d') {
          throw new Error('The building layer has an unexpected renderer; building coloring was not applied.')
        }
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
        await scene.view.whenLayerView(buildings)
        update('buildings', 'Swiss 3D object scene layer initialized with dark timber walls and muted snow-colored roofs. Terrain alignment remains unverified.')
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

  function setSceneBrightness(value: number) {
    const canvas = sceneRef.current?.view?.container?.querySelector('canvas')
    if (!canvas) {
      setBrightnessError('The scene canvas is unavailable; brightness could not be changed.')
      return
    }
    canvas.style.filter = value === 100 ? '' : `brightness(${value}%)`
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

  return { container, sceneRef, elevation, terrainState, statuses, ready, visibility, setLayerVisibility, underground, setUndergroundInspection, brightness, brightnessError, setSceneBrightness, goToPlace, navigationError }
}
