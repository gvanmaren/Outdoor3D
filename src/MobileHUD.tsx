import { useEffect, useState, type RefObject } from 'react'
import * as reactiveUtils from '@arcgis/core/core/reactiveUtils.js'
import type { TerrainState } from './useScene'
import { nearestObjectHit, nearestSurfacePoint } from './surfaceHit'
import { PLACE_NAMES_LAYER_ID } from './placeNames'

type HUDData = {
  heading: number | null
  pitch: number | null
  latitude: number | null
  longitude: number | null
  elevation: number | null
  objectName: string | null
}

type Props = {
  sceneRef: RefObject<HTMLArcgisSceneElement | null>
  ready: boolean
  terrainState: TerrainState
}

const metres = new Intl.NumberFormat('de-CH', { maximumFractionDigits: 0 })
const degrees = new Intl.NumberFormat('de-CH', { maximumFractionDigits: 1 })
const coords = new Intl.NumberFormat('de-CH', { maximumFractionDigits: 4 })

export function MobileHUD({ sceneRef, ready, terrainState }: Props) {
  const [hudData, setHudData] = useState<HUDData>({
    heading: null,
    pitch: null,
    latitude: null,
    longitude: null,
    elevation: null,
    objectName: null,
  })
  const [surfaceError, setSurfaceError] = useState('')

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
        const objectName = object ? object.layer.title || object.layer.id : point ? 'Esri World Elevation' : null

        setSurfaceError('')
        setHudData({
          heading: camera.heading,
          pitch: camera.tilt - 90,
          latitude,
          longitude,
          elevation,
          objectName,
        })
      } catch (error) {
        if (active && revision === requestRevision) {
          setSurfaceError(`Surface elevation unavailable: ${error instanceof Error ? error.message : String(error)}`)
          setHudData(current => ({
            ...current, latitude: null, longitude: null, elevation: null, objectName: null,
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

    return () => {
      active = false
      if (timer !== undefined) clearTimeout(timer)
      watchCamera.remove()
    }
  }, [sceneRef, ready, terrainState])

  return (
    <div className="mobile-hud">
      <div className="hud-bottom-panel">
        {surfaceError && <p className="readout-error" role="status">{surfaceError}</p>}
        <div className="hud-info-row hud-surface-row">
          <svg className="hud-layer-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="8" />
            <path d="M12 2v6m0 8v6M2 12h6m8 0h6" />
          </svg>
          <div className="hud-item" role="group" aria-label="Latitude" title="Latitude">
            <span className="hud-value">{hudData.latitude != null ? `${coords.format(hudData.latitude)}°` : '—'}</span>
          </div>
          <div className="hud-item" role="group" aria-label="Longitude" title="Longitude">
            <span className="hud-value">{hudData.longitude != null ? `${coords.format(hudData.longitude)}°` : '—'}</span>
          </div>
          <div className="hud-item hud-object">
            <span className="hud-value">
              {hudData.elevation != null ? `${metres.format(Math.round(hudData.elevation))} m` : '—'}
            </span>
            <span className="hud-value hud-source-name" title={hudData.objectName ?? undefined}>({hudData.objectName ?? '—'})</span>
          </div>
        </div>
        <div className="hud-info-row">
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
        </div>
      </div>
    </div>
  )
}
