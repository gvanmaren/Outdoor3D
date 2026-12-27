import { useEffect, useRef, useState } from 'react'
import * as reactiveUtils from '@arcgis/core/core/reactiveUtils.js'
import '@arcgis/map-components/components/arcgis-scene'
import '@arcgis/map-components/components/arcgis-zoom'
import '@arcgis/map-components/components/arcgis-home'
import '@arcgis/map-components/components/arcgis-compass'
import '@arcgis/map-components/components/arcgis-daylight'
import '@arcgis/map-components/components/arcgis-expand'
import ArcGISMap from '@arcgis/core/Map.js'
import Basemap from '@arcgis/core/Basemap.js'
import Camera from '@arcgis/core/Camera.js'
import Point from '@arcgis/core/geometry/Point.js'
import ElevationLayer from '@arcgis/core/layers/ElevationLayer.js'
import type Layer from '@arcgis/core/layers/Layer.js'
import type { NavigationActionMapProperties } from '@arcgis/core/views/navigation/NavigationActionMap.js'
import type { TiltConstraintProperties } from '@arcgis/core/views/3d/constraints/TiltConstraint.js'
import SceneLayer from '@arcgis/core/layers/SceneLayer.js'
import TileLayer from '@arcgis/core/layers/TileLayer.js'
import UniqueValueRenderer from '@arcgis/core/renderers/UniqueValueRenderer.js'
import MeshSymbol3D from '@arcgis/core/symbols/MeshSymbol3D.js'
import SnowyWeather from '@arcgis/core/views/3d/environment/SnowyWeather.js'
import { createImageryLayer } from './imagery'
import { layerConfig } from './layerConfig'
import { isNavigationAbort } from './navigation'
import { createLiftLayer } from './liftLayer'
import { LIFT_FILTERS, type LiftFilter } from './lifts'
import { createPlaceNames } from './placeNames'
import { SlopeOverlay } from './slopeOverlay'
import { SurroundVeil } from './surround'
import { createTrees } from './trees'

const WORLD_TERRAIN = 'https://elevation3d.arcgis.com/arcgis/rest/services/WorldElevation3D/Terrain3D/ImageServer'
const WORLD_HILLSHADE = 'https://services.arcgisonline.com/ArcGIS/rest/services/Elevation/World_Hillshade/MapServer'

export type LayerKey = 'buildings' | 'trees' | 'placeNames' | 'terrain' | 'imagery' | 'fade'
type StatusKey = 'scene' | 'hillshade' | LayerKey
export type TerrainState = 'pending' | 'ready' | 'failed' | 'disabled'
type Place = { longitude: number; latitude: number }
type ViewModeSnapshot = {
  camera: Camera
  groundOpacity: number
  underground: boolean
  visibility: Record<LayerKey, boolean>
  actions: NavigationActionMapProperties
  gamepad: boolean
  tilt: TiltConstraintProperties
}

const initialStatus: Record<StatusKey, string> = {
  scene: 'Starting',
  hillshade: 'Loading Esri World Hillshade',
  imagery: 'Waiting for scene',
  fade: 'Waiting for scene',
  terrain: 'Loading Esri World Elevation',
  buildings: 'Checking tiles',
  trees: '',
  placeNames: 'Waiting for scene',
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export function useScene(recordActivity: (message: string) => void, diagnosticMessages: boolean, mobile: boolean) {
  const container = useRef<HTMLDivElement>(null)
  const sceneRef = useRef<HTMLArcgisSceneElement | null>(null)
  const terrainState = useRef<TerrainState>('pending')
  const layers = useRef<Partial<Record<LayerKey, Layer>>>({})
  const slopeLayer = useRef<SlopeOverlay | null>(null)
  const liftLayer = useRef<ReturnType<typeof createLiftLayer> | null>(null)
  const treeStatusControl = useRef<((enabled: boolean) => void) | null>(null)
  const [statuses, setStatuses] = useState(initialStatus)
  const [readyScene, setReadyScene] = useState<HTMLArcgisSceneElement | null>(null)
  const ready = readyScene !== null && readyScene === sceneRef.current
  const [navigationError, setNavigationError] = useState('')
  const [visibility, setVisibility] = useState<Record<LayerKey, boolean>>({ buildings: true, trees: false, placeNames: true, terrain: true, imagery: true, fade: !mobile })
  const [underground, setUnderground] = useState(false)
  const [brightness, setBrightness] = useState(mobile ? 100 : 120)
  const [brightnessError, setBrightnessError] = useState('')
  const [slopeVisible, setSlopeVisible] = useState(false)
  const [slopeOpacity, setSlopeOpacity] = useState(65)
  const [slopeError, setSlopeError] = useState('')
  const [liftsVisible, setLiftsVisible] = useState(true)
  const [liftFilters, setLiftFilters] = useState<Record<LiftFilter, boolean>>({
    cable_car: true, gondola: true, chair_lift: true, drag_lift: true, railway: true,
  })
  const [liftError, setLiftError] = useState('')
  const visibilityRef = useRef(visibility)
  const brightnessRef = useRef(brightness)
  const [is2D, setIs2D] = useState(false)
  const [modeChanging, setModeChanging] = useState(false)
  const [modeError, setModeError] = useState('')
  const is2DRef = useRef(false)
  const modeChangingRef = useRef(false)
  const modeSnapshot = useRef<ViewModeSnapshot | null>(null)

  useEffect(() => {
    if (!container.current) return
    setReadyScene(null)
    let active = true
    let headingTimer: ReturnType<typeof setInterval> | undefined
    const update = (key: StatusKey, value: string) => {
      if (active) setStatuses((current) => current[key] === value ? current : { ...current, [key]: value })
    }
    const scene = document.createElement('arcgis-scene')
    scene.popupDisabled = true
    sceneRef.current = scene
    const zoom = document.createElement('arcgis-zoom')
    const home = document.createElement('arcgis-home')
    const lighting = document.createElement('arcgis-expand')
    lighting.expandTooltip = 'Daylight and shadows'
    lighting.collapseTooltip = 'Close daylight and shadows'
    const daylight = document.createElement('arcgis-daylight')
    lighting.appendChild(daylight)
    const navigationTools = document.createElement('div')
    navigationTools.className = 'scene-navigation-tools'
    navigationTools.setAttribute('role', 'group')
    navigationTools.setAttribute('aria-label', 'Scene controls')
    navigationTools.append(zoom, home, lighting)
    const compassGroup = document.createElement('div')
    compassGroup.className = 'scene-compass calcite-mode-dark'
    compassGroup.slot = 'bottom-right'
    compassGroup.setAttribute('role', 'group')
    compassGroup.setAttribute('aria-label', 'Compass')
    const compass = document.createElement('arcgis-compass')
    compass.referenceElement = scene
    compass.visualScale = 'm'
    const heading = document.createElement('span')
    heading.className = 'scene-compass-heading'
    compassGroup.append(compass, heading)
    scene.append(navigationTools, compassGroup)
    const hillshade = new TileLayer({ url: WORLD_HILLSHADE })
    const relief = createImageryLayer(layerConfig.imagery, location.origin)
    relief.visible = visibilityRef.current.imagery
    layers.current.imagery = relief
    const fade = new SurroundVeil()
    fade.title = 'Custom fade'
    fade.visible = visibilityRef.current.fade
    layers.current.fade = fade
    const map = new ArcGISMap({ basemap: new Basemap({ baseLayers: [hillshade, fade, relief] }) })
    void fade.load().then(() => {
      update('fade', 'Custom background fade layer initialized.')
    }).catch((error: unknown) => update('fade', `Unavailable: ${errorMessage(error)}`))
    void hillshade.load().then(() => {
      update('hillshade', 'Esri World Hillshade layer initialized.')
    }).catch((error: unknown) => update('hillshade', `Unavailable: ${errorMessage(error)}`))
    void relief.load().then(() => {
      update('imagery', `${layerConfig.imagery.active === 'hosted' ? 'Hosted' : 'Local'} layer initialized; visual alignment and actual tile responses require verification.`)
    }).catch((error: unknown) => update('imagery', `Unavailable: ${errorMessage(error)}`))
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
      const updateHeading = () => {
        const degrees = ((Math.round(scene.camera.heading) % 360) + 360) % 360
        const text = `${String(degrees).padStart(3, '0')}\u00b0`
        if (heading.textContent === text) return
        heading.textContent = text
        heading.setAttribute('aria-label', `Heading ${degrees} degrees clockwise from north`)
        heading.title = `Heading ${degrees} degrees clockwise from north`
      }
      updateHeading()
      headingTimer = setInterval(updateHeading, 100)
      setReadyScene(scene)
      update('scene', 'Ready — see terrain status for ground elevation.')
      const buildings = new SceneLayer({
        url: layerConfig.buildings.url,
        title: '3D buildings',
        visible: visibilityRef.current.buildings,
        popupEnabled: false,
        outFields: ['*'],
        copyright: layerConfig.buildings.copyright,
      })
      const treeLayer = createTrees(scene.view, visibilityRef.current.trees, message => update('trees', message))
      const trees = treeLayer.group
      treeStatusControl.current = treeLayer.setStatusMessagesEnabled
      const placeNames = createPlaceNames(visibilityRef.current.placeNames)
      const slope = new SlopeOverlay(message => { if (active) setSlopeError(message) })
      const lifts = createLiftLayer(scene.view, terrain, message => { if (active) setLiftError(message) })
      liftLayer.current = lifts
      slopeLayer.current = slope
      layers.current = { ...layers.current, buildings, trees, placeNames }
      map.addMany([slope, lifts.root, buildings, trees, placeNames])
      void placeNames.load().then(() => scene.view.whenLayerView(placeNames)).then(() => {
        update('placeNames', 'Local swisstopo names and curated places initialized.')
      }).catch((error: unknown) => update('placeNames', `Unavailable: ${errorMessage(error)}`))
      void (async () => {
        await buildings.load()
        if (!active) return
        let stylingStatus = 'using service styling'
        if (layerConfig.buildings.styling === 'swiss') {
          const originalRenderer = buildings.renderer
          const roofField = buildings.fields.find(field => field.name.toLowerCase() === 'dach')
          if (roofField &&
              originalRenderer?.type === 'simple' && originalRenderer.symbol?.type === 'mesh-3d') {
            buildings.renderer = new UniqueValueRenderer({
              field: roofField.name,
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

    const terrain = new ElevationLayer({ url: WORLD_TERRAIN, visible: visibilityRef.current.terrain })
    layers.current.terrain = terrain
    void terrain.load().then(() => {
      if (!active) return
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
      clearInterval(headingTimer)
      sceneRef.current = null
      terrainState.current = 'pending'
      layers.current = {}
      slopeLayer.current = null
      liftLayer.current?.destroy()
      liftLayer.current = null
      treeStatusControl.current = null
      scene.remove()
    }
  }, [])

  useEffect(() => {
    if (!ready) return
    setLayerVisibility('fade', !mobile)
    setSceneBrightness(mobile ? 100 : 120)
  }, [ready, mobile])

  useEffect(() => {
    if (ready) treeStatusControl.current?.(diagnosticMessages)
  }, [ready, diagnosticMessages])

  useEffect(() => {
    const scene = sceneRef.current
    if (!scene || !ready || !is2D) return
    const watch = reactiveUtils.watch(
      () => [scene.camera.tilt, scene.view.animation?.state],
      () => {
        if (modeChangingRef.current || scene.view.animation?.state === 'running') return
        if (scene.camera.tilt <= 0.51) return
        const camera = scene.camera.clone()
        camera.tilt = 0.5
        scene.camera = camera
      },
    )
    return () => watch.remove()
  }, [ready, is2D])

  function restore3D(snapshot: ViewModeSnapshot, scene: HTMLArcgisSceneElement, map: ArcGISMap) {
    map.ground.opacity = snapshot.groundOpacity
    map.ground.navigationConstraint = { type: snapshot.underground ? 'none' : 'stay-above' }
    scene.navigation.actionMap = snapshot.actions
    scene.navigation.gamepad.enabled = snapshot.gamepad
    scene.view.constraints.tilt = snapshot.tilt
    visibilityRef.current = {
      ...visibilityRef.current, buildings: snapshot.visibility.buildings, trees: snapshot.visibility.trees,
    }
    for (const key of ['buildings', 'trees'] as const) {
      const layer = layers.current[key]
      if (layer) layer.visible = visibilityRef.current[key]
    }
    setVisibility(visibilityRef.current)
    setUnderground(snapshot.underground)
    is2DRef.current = false
    liftLayer.current?.setDetailEnabled(visibilityRef.current.terrain)
    setIs2D(false)
  }

  function apply2D(scene: HTMLArcgisSceneElement, map: ArcGISMap) {
    is2DRef.current = true
    liftLayer.current?.setDetailEnabled(false)
    setIs2D(true)
    map.ground.opacity = 1
    map.ground.navigationConstraint = { type: 'stay-above' }
    setUnderground(false)
    visibilityRef.current = { ...visibilityRef.current, buildings: false, trees: false }
    for (const key of ['buildings', 'trees'] as const) {
      const layer = layers.current[key]
      if (layer) layer.visible = false
    }
    setVisibility(visibilityRef.current)
    scene.navigation.actionMap = { dragPrimary: 'pan', dragSecondary: 'rotate', dragTertiary: 'zoom', mouseWheel: 'zoom' }
    scene.navigation.gamepad.enabled = false
  }

  async function toggleViewMode() {
    const scene = sceneRef.current
    const map = scene?.map
    if (!scene || !map || !ready || !scene.view.ready) {
      const message = 'View mode unavailable: the scene is not ready.'
      setModeError(message)
      recordActivity(message)
      return
    }
    if (modeChangingRef.current) return
    const entering2D = !is2DRef.current
    const previousCamera = scene.camera.clone()
    const center = scene.view.center.clone()
    const target = new Point({ x: center.x, y: center.y, spatialReference: center.spatialReference })
    const scale = scene.view.scale
    modeChangingRef.current = true
    setModeChanging(true)
    setModeError('')
    try {
      if (entering2D) {
        const actions = scene.navigation.actionMap
        modeSnapshot.current = {
          camera: scene.camera.clone(),
          groundOpacity: map.ground.opacity,
          underground,
          visibility: { ...visibilityRef.current },
          actions: {
            dragPrimary: actions.dragPrimary, dragSecondary: actions.dragSecondary,
            dragTertiary: actions.dragTertiary, mouseWheel: actions.mouseWheel,
          },
          gamepad: scene.navigation.gamepad.enabled,
          tilt: scene.view.constraints.tilt.clone(),
        }
        apply2D(scene, map)
        await scene.goTo({ target, scale, tilt: 0, heading: previousCamera.heading }, { duration: 900 })
        // SceneView's smallest supported tilt limit is 0.5 degrees.
        scene.view.constraints.tilt = { mode: 'manual', max: 0.5 }
      } else {
        const snapshot = modeSnapshot.current
        if (!snapshot) throw new Error('The previous 3D settings are unavailable.')
        restore3D(snapshot, scene, map)
        await scene.goTo({ target, scale, tilt: snapshot.camera.tilt, heading: previousCamera.heading }, { duration: 900 })
        modeSnapshot.current = null
      }
      recordActivity(entering2D ? '2D mode enabled: overhead terrain, buildings and trees hidden.' : '3D mode restored.')
    } catch (error) {
      if (isNavigationAbort(error)) {
        recordActivity('View mode transition interrupted.')
        if (is2DRef.current) {
          const camera = scene.camera.clone()
          camera.tilt = 0.5
          scene.camera = camera
          scene.view.constraints.tilt = { mode: 'manual', max: 0.5 }
        } else {
          modeSnapshot.current = null
        }
      } else {
        if (entering2D && modeSnapshot.current) {
          restore3D(modeSnapshot.current, scene, map)
          scene.camera = modeSnapshot.current.camera.clone()
          modeSnapshot.current = null
        } else if (!entering2D && modeSnapshot.current) {
          apply2D(scene, map)
          scene.view.constraints.tilt = { mode: 'manual', max: 0.5 }
          scene.camera = previousCamera
        }
        const message = `View mode unavailable: ${errorMessage(error)}`
        setModeError(message)
        recordActivity(message)
      }
    } finally {
      modeChangingRef.current = false
      setModeChanging(false)
    }
  }

  function setLayerVisibility(key: LayerKey, visible: boolean) {
    if (is2DRef.current && (key === 'buildings' || key === 'trees')) {
      const message = 'Buildings and trees are disabled in 2D mode. Switch to 3D to enable them.'
      setModeError(message)
      recordActivity(message)
      return
    }
    visibilityRef.current = { ...visibilityRef.current, [key]: visible }
    const layer = layers.current[key]
    if (layer) layer.visible = visible
    if (key === 'terrain') liftLayer.current?.setDetailEnabled(visible && !is2DRef.current)
    setVisibility(visibilityRef.current)
    recordActivity(`${key} visibility ${visible ? 'enabled' : 'disabled'}.`)
  }

  function setUndergroundInspection(enabled: boolean) {
    const ground = sceneRef.current?.map?.ground
    if (!ground) return
    ground.navigationConstraint = { type: enabled ? 'none' : 'stay-above' }
    ground.opacity = enabled ? 0.4 : 1
    setUnderground(enabled)
    recordActivity(`Underground inspection ${enabled ? 'enabled' : 'disabled'}.`)
  }

  function setSlopeVisibility(visible: boolean) {
    if (!slopeLayer.current) return
    slopeLayer.current.visible = visible
    if (visible) setSlopeError('')
    setSlopeVisible(visible)
    recordActivity(`Slope overlay ${visible ? 'enabled' : 'disabled'}.`)
  }

  function setLiftsVisibility(visible: boolean) {
    if (!liftLayer.current) return
    liftLayer.current.root.visible = visible
    setLiftsVisible(visible)
    recordActivity(`Lifts and railways ${visible ? 'enabled' : 'disabled'}.`)
  }

  function setLiftFilterVisibility(filter: LiftFilter, visible: boolean) {
    if (!liftLayer.current || !LIFT_FILTERS.some(item => item.id === filter)) return
    liftLayer.current.setFilterVisible(filter, visible)
    setLiftFilters(current => ({ ...current, [filter]: visible }))
    recordActivity(`${filter} visibility ${visible ? 'enabled' : 'disabled'}.`)
  }

  function changeSlopeOpacity(value: number) {
    if (!slopeLayer.current) return
    slopeLayer.current.opacity = value / 100
    setSlopeOpacity(value)
    recordActivity(`Slope opacity set to ${value}%.`)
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
    recordActivity(`Scene brightness set to ${value}%.`)
  }

  async function goToPlace(place: Place) {
    const scene = sceneRef.current
    if (!scene || !ready) return
    setNavigationError('')
    recordActivity(`Flying to ${place.longitude}, ${place.latitude}.`)
    try {
      await scene.goTo({
        target: new Point({ longitude: place.longitude, latitude: place.latitude }),
        scale: 35000,
        tilt: is2DRef.current ? 0 : 55,
        heading: is2DRef.current ? scene.camera.heading : 0,
      })
      recordActivity('Place navigation completed.')
    } catch (error) {
      if (isNavigationAbort(error)) {
        recordActivity('Place navigation interrupted.')
      } else {
        setNavigationError(`Navigation failed: ${errorMessage(error)}`)
      }
    }
  }

  return { container, sceneRef, terrainState, statuses, ready, visibility, setLayerVisibility, slopeVisible, slopeOpacity, slopeError, setSlopeVisibility, changeSlopeOpacity, liftsVisible, liftFilters, liftError, setLiftsVisibility, setLiftFilterVisibility, underground, setUndergroundInspection, brightness, brightnessError, setSceneBrightness, goToPlace, navigationError, is2D, modeChanging, modeError, toggleViewMode }
}
