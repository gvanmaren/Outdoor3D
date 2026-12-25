import { useEffect, useState, type RefObject } from 'react'
import * as reactiveUtils from '@arcgis/core/core/reactiveUtils.js'
import Point from '@arcgis/core/geometry/Point.js'
import SpatialReference from '@arcgis/core/geometry/SpatialReference.js'
import { projectExecute, projectIsLoaded, projectLoad } from '@arcgis/core/geometry/operators/projectOperator.js'
import type { TerrainState } from './useScene'
import { nearestObjectHit, nearestSurfacePoint } from './surfaceHit'
import { PLACE_NAMES_LAYER_ID } from './placeNames'

type HUDData = {
  altitude: number | null
  heading: number | null
  pitch: number | null
  roll: number | null
  latitude: number | null
  longitude: number | null
  elevation: number | null
  lv95: { e: number; n: number } | null
  objectType: string | null
  objectName: string | null
}

type Props = {
  sceneRef: RefObject<HTMLArcgisSceneElement | null>
  ready: boolean
  terrainState: TerrainState
}

const lv95SR = new SpatialReference({ wkid: 2056 })
const metres = new Intl.NumberFormat('de-CH', { maximumFractionDigits: 0 })
const degrees = new Intl.NumberFormat('de-CH', { maximumFractionDigits: 1 })
const coords = new Intl.NumberFormat('de-CH', { maximumFractionDigits: 4 })

export function MobileHUD({ sceneRef, ready, terrainState }: Props) {
  const [hudData, setHudData] = useState<HUDData>({
    altitude: null,
    heading: null,
    pitch: null,
    roll: null,
    latitude: null,
    longitude: null,
    elevation: null,
    lv95: null,
    objectType: null,
    objectName: null,
  })
  const [surfaceError, setSurfaceError] = useState('')
  const [projectionError, setProjectionError] = useState('')

  useEffect(() => {
    const scene = sceneRef.current
    if (!scene || !ready || !scene.view) return

    let active = true
    let timer: ReturnType<typeof setTimeout> | undefined
    let picking = false
    let revision = 0

    const updateHUD = async () => {
      timer = undefined
      if (!active || !scene.view.ready || !scene.camera) return
      const requestRevision = revision
      picking = true

      try {
        const camera = scene.camera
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
        let lv95Coords: { e: number; n: number } | null = null
        const objectType = object ? (/tree/i.test(object.layer.title ?? '') ? '🌲 Tree' : '🏢 Building') : point ? '🏔️ Terrain' : null
        const objectName = object?.layer.title ?? null

        if (latitude != null && longitude != null && projectIsLoaded()) {
          try {
            const projected = projectExecute(new Point({ longitude, latitude }), lv95SR)
            if (projected?.type !== 'point' || !Number.isFinite(projected.x) || !Number.isFinite(projected.y)) {
              throw new Error('The position could not be projected to LV95.')
            }
            lv95Coords = { e: projected.x, n: projected.y }
            setProjectionError('')
          } catch (error) {
            setProjectionError(`LV95 unavailable: ${error instanceof Error ? error.message : String(error)}`)
          }
        }

        setSurfaceError('')
        setHudData({
          altitude: camera.position.z ?? null,
          heading: camera.heading,
          pitch: camera.tilt - 90,
          roll: 0,
          latitude,
          longitude,
          elevation,
          lv95: lv95Coords,
          objectType,
          objectName,
        })
      } catch (error) {
        if (active && revision === requestRevision) {
          setSurfaceError(`Surface elevation unavailable: ${error instanceof Error ? error.message : String(error)}`)
          setHudData(current => ({
            ...current, latitude: null, longitude: null, elevation: null, lv95: null, objectType: null, objectName: null,
          }))
        }
      } finally {
        picking = false
        if (active && revision !== requestRevision) schedule()
      }
    }

    function schedule() {
      revision++
      if (!picking && timer === undefined) timer = setTimeout(() => void updateHUD(), 100)
    }
    const watchCamera = reactiveUtils.watch(
      () => [scene.camera?.position?.x, scene.camera?.position?.y, scene.camera?.position?.z,
        scene.camera?.heading, scene.camera?.tilt, scene.camera?.fov, scene.updating, scene.view.ready,
        scene.view.width, scene.view.height, scene.map?.allLayers.map(layer => layer.visible).join(',')],
      schedule,
      { initial: true },
    )
    void projectLoad().then(() => {
      if (active) schedule()
    }).catch((error: unknown) => {
      if (active) setProjectionError(`LV95 unavailable: ${error instanceof Error ? error.message : String(error)}`)
    })

    return () => {
      active = false
      if (timer !== undefined) clearTimeout(timer)
      watchCamera.remove()
    }
  }, [sceneRef, ready, terrainState])

  return (
    <div className="mobile-hud">
      <div className="hud-crosshair">
        <div className="crosshair-center">⊕</div>
      </div>

      <div className="hud-bottom-panel">
        {surfaceError && <p className="readout-error" role="status">{surfaceError}</p>}
        {projectionError && <p className="readout-error" role="status">{projectionError}</p>}
        <div className="hud-info-row">
          <div className="hud-item">
            <span className="hud-label">ALT</span>
            <span className="hud-value">
              {hudData.altitude != null ? `${metres.format(Math.round(hudData.altitude))} m` : '—'}
            </span>
          </div>
          <div className="hud-item">
            <span className="hud-label">HDG</span>
            <span className="hud-value">
              {hudData.heading != null ? `${degrees.format(hudData.heading)}°` : '—'}
            </span>
          </div>
          <div className="hud-item">
            <span className="hud-label">PIT</span>
            <span className="hud-value">
              {hudData.pitch != null ? `${degrees.format(hudData.pitch)}°` : '—'}
            </span>
          </div>
          <div className="hud-item">
            <span className="hud-label">ROL</span>
            <span className="hud-value">
              {hudData.roll != null ? `${degrees.format(hudData.roll)}°` : '—'}
            </span>
          </div>
        </div>

        {hudData.latitude != null && hudData.longitude != null && (
          <div className="hud-info-row">
            <div className="hud-item">
              <span className="hud-label">LAT</span>
              <span className="hud-value">{coords.format(hudData.latitude)}</span>
            </div>
            <div className="hud-item">
              <span className="hud-label">LON</span>
              <span className="hud-value">{coords.format(hudData.longitude)}</span>
            </div>
            {hudData.lv95 && (
              <>
                <div className="hud-item">
                  <span className="hud-label">E</span>
                  <span className="hud-value">{metres.format(hudData.lv95.e)}</span>
                </div>
                <div className="hud-item">
                  <span className="hud-label">N</span>
                  <span className="hud-value">{metres.format(hudData.lv95.n)}</span>
                </div>
              </>
            )}
            {hudData.objectType && (
              <div className="hud-item hud-object">
                <span className="hud-label">{hudData.objectType}</span>
                {hudData.objectName && <span className="hud-value">{hudData.objectName}</span>}
                {hudData.elevation != null && (
                  <span className="hud-value">{metres.format(Math.round(hudData.elevation))} m</span>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
