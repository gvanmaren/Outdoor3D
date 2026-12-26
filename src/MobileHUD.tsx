import { useEffect, useState, type RefObject } from 'react'
import * as reactiveUtils from '@arcgis/core/core/reactiveUtils.js'
import type { TerrainState } from './useScene'
import { nearestObjectHit, nearestSurfacePoint } from './surfaceHit'
import { PLACE_NAMES_LAYER_ID } from './placeNames'

type HUDData = {
  heading: string
  pitch: string
  latitude: string
  longitude: string
  elevation: string
  objectName: string | null
}

type Props = {
  sceneRef: RefObject<HTMLArcgisSceneElement | null>
  ready: boolean
  terrainState: TerrainState
  mobile: boolean
  scoped: boolean
  coordinateUpdates: boolean
}

const metres = new Intl.NumberFormat('de-CH', { maximumFractionDigits: 0 })
const degrees = new Intl.NumberFormat('de-CH', { maximumFractionDigits: 1 })
const coords = new Intl.NumberFormat('de-CH', { minimumFractionDigits: 4, maximumFractionDigits: 4 })

const emptyHUD: HUDData = {
  heading: '—', pitch: '—', latitude: '—', longitude: '—', elevation: '—', objectName: null,
}

export function MobileHUD({ sceneRef, ready, terrainState, mobile, scoped, coordinateUpdates }: Props) {
  const [hudState, setHudData] = useState<HUDData>(emptyHUD)
  const hudData = coordinateUpdates ? hudState : emptyHUD
  const [surfaceError, setSurfaceError] = useState('')
  const [surfacePending, setRecalculating] = useState(false)
  const recalculating = coordinateUpdates && surfacePending

  useEffect(() => {
    const element = sceneRef.current
    if (!element || !ready || !element.view || !mobile || !coordinateUpdates) return
    const scene = element

    let active = true
    let timer: ReturnType<typeof setTimeout> | undefined
    let orientationTimer: ReturnType<typeof setTimeout> | undefined
    let picking = false
    let revision = 0
    let dirty = false
    let lastMovement = performance.now()
    let lastPick = -Infinity
    let lastOrientation = -Infinity

    const updateOrientation = () => {
      orientationTimer = undefined
      if (!active || !scene.camera) return
      lastOrientation = performance.now()
      const heading = `${degrees.format(scene.camera.heading)}°`
      const pitch = `${degrees.format(scene.camera.tilt - 90)}°`
      setHudData(current => current.heading === heading && current.pitch === pitch
        ? current : { ...current, heading, pitch })
    }

    function schedule() {
      if (!active || !dirty || picking || timer !== undefined || !scene.view.ready ||
          (!scoped && (!scene.view.stationary || scene.view.interacting))) return
      const now = performance.now()
      const delay = Math.max(0, lastPick + 350 - now, scoped ? 0 : lastMovement + 200 - now)
      timer = setTimeout(() => void updateHUD(), delay)
    }

    const updateHUD = async () => {
      timer = undefined
      if (!active || !scene.view.ready || !scene.camera) return
      if (!scoped && (!scene.view.stationary || scene.view.interacting)) return
      const requestRevision = revision
      dirty = false
      picking = true
      lastPick = performance.now()

      try {
        const centerScreenPoint = {
          x: scene.clientWidth / 2,
          y: scene.clientHeight / 2,
        }
        const hits = await scene.hitTest(centerScreenPoint, {
          excludeLabels: true,
          exclude: scene.map?.findLayerById(PLACE_NAMES_LAYER_ID) ?? [],
        })
        if (!active || revision !== requestRevision) return
        const point = nearestSurfacePoint([hits.ground, ...hits.results])
        const object = nearestObjectHit(hits)
        const latitude = point?.latitude ?? null
        const longitude = point?.longitude ?? null
        if (point && (latitude == null || longitude == null || !Number.isFinite(latitude) || !Number.isFinite(longitude))) {
          throw new Error('Surface coordinates are unavailable in this spatial reference.')
        }
        const elevation = terrainState === 'ready' && point?.z != null && Number.isFinite(point.z) ? point.z : null
        const objectName = object ? object.layer.title || object.layer.id : point ? terrainState === 'disabled' ? 'Terrain off' : 'Esri World Elevation' : null
        const latitudeText = latitude != null ? `${coords.format(latitude)}°` : '—'
        const longitudeText = longitude != null ? `${coords.format(longitude)}°` : '—'
        const elevationText = elevation != null ? `${metres.format(Math.round(elevation))} m` : '—'

        setSurfaceError('')
        setHudData(current => current.latitude === latitudeText && current.longitude === longitudeText &&
          current.elevation === elevationText && current.objectName === objectName ? current : {
            ...current, latitude: latitudeText, longitude: longitudeText, elevation: elevationText, objectName,
          })
      } catch (error) {
        if (active && revision === requestRevision) {
          setSurfaceError(`Surface elevation unavailable: ${error instanceof Error ? error.message : String(error)}`)
          setHudData(current => current.latitude === '—' && current.longitude === '—' &&
            current.elevation === '—' && current.objectName === null ? current : {
              ...current, latitude: '—', longitude: '—', elevation: '—', objectName: null,
            })
        }
      } finally {
        picking = false
        if (active && revision === requestRevision && !dirty) setRecalculating(false)
        schedule()
      }
    }

    const watchCamera = reactiveUtils.watch(
      () => [scene.camera?.position?.x, scene.camera?.position?.y, scene.camera?.position?.z,
        scene.camera?.heading, scene.camera?.tilt, scene.camera?.fov],
      () => {
        if (orientationTimer === undefined) {
          const delay = lastOrientation + 100 - performance.now()
          if (delay <= 0) updateOrientation()
          else orientationTimer = setTimeout(updateOrientation, delay)
        }
        dirty = true
        setRecalculating(true)
        lastMovement = performance.now()
        if (!scoped) {
          revision++
          if (timer !== undefined) clearTimeout(timer)
          timer = undefined
        }
        schedule()
      },
      { initial: true },
    )
    const watchSurface = reactiveUtils.watch(
      () => [scene.view.stationary, scene.view.interacting, scene.view.ready, scene.updating,
        scene.view.width, scene.view.height, scene.map?.allLayers.map(layer => layer.visible).join(',')],
      (current, previous) => {
        const [, , viewReady, , width, height, layers] = current
        const resourcesChanged = !previous || viewReady !== previous[2] || width !== previous[4] ||
          height !== previous[5] || layers !== previous[6]
        if (!scoped || resourcesChanged) revision++
        dirty = true
        setRecalculating(true)
        const motionChanged = previous && (current[0] !== previous[0] || current[1] !== previous[1])
        if (!scoped && (!scene.view.stationary || scene.view.interacting || motionChanged)) {
          lastMovement = performance.now()
          if (timer !== undefined) clearTimeout(timer)
          timer = undefined
        }
        schedule()
      },
      { initial: true },
    )

    return () => {
      active = false
      if (timer !== undefined) clearTimeout(timer)
      if (orientationTimer !== undefined) clearTimeout(orientationTimer)
      watchCamera.remove()
      watchSurface.remove()
    }
  }, [sceneRef, ready, terrainState, mobile, scoped, coordinateUpdates])

  return (
    <div className="mobile-hud">
      <div className="hud-bottom-panel">
        {coordinateUpdates && surfaceError && <p className="readout-error" role="status">{surfaceError}</p>}
        <div className={`hud-info-row hud-surface-row${recalculating ? ' is-recalculating' : ''}`} aria-busy={recalculating}>
          <svg className="hud-layer-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="8" />
            <path d="M12 2v6m0 8v6M2 12h6m8 0h6" />
          </svg>
          <div className="hud-item" role="group" aria-label="Latitude" title="Latitude">
            <span className="hud-value">{hudData.latitude}</span>
          </div>
          <div className="hud-item" role="group" aria-label="Longitude" title="Longitude">
            <span className="hud-value">{hudData.longitude}</span>
          </div>
          <div className={`hud-item hud-object${recalculating ? ' is-recalculating' : ''}`} aria-busy={recalculating} role="group" aria-label={`Surface elevation ${hudData.elevation}, source ${hudData.objectName ?? 'unavailable'}`} title={hudData.objectName ?? undefined}>
            <span className="hud-value">
              {hudData.elevation}
            </span>
            <span className="hud-value hud-source-name" title={hudData.objectName ?? undefined}>({hudData.objectName ?? '—'})</span>
          </div>
        </div>
        <div className="hud-info-row">
          <div className="hud-item">
            <span className="hud-label">HDG</span>
            <span className="hud-value">
              {hudData.heading}
            </span>
          </div>
          <div className="hud-item">
            <span className="hud-label">PIT</span>
            <span className="hud-value">
              {hudData.pitch}
            </span>
          </div>
          <span className="hud-update-status" role="status">{!coordinateUpdates ? 'Updates off' : recalculating ? 'Updating…' : ''}</span>
        </div>
      </div>
    </div>
  )
}
