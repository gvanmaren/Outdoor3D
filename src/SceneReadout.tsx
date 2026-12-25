import { useEffect, useRef, useState, type RefObject } from 'react'
import * as reactiveUtils from '@arcgis/core/core/reactiveUtils.js'
import Point from '@arcgis/core/geometry/Point.js'
import SpatialReference from '@arcgis/core/geometry/SpatialReference.js'
import { projectExecute, projectIsLoaded, projectLoad } from '@arcgis/core/geometry/operators/projectOperator.js'
import type { TerrainState } from './useScene'
import { nearestObjectHit, nearestSurfacePoint } from './surfaceHit'
import { PLACE_NAMES_LAYER_ID } from './placeNames'
import { useObjectSelection } from './useObjectSelection'

type PointerInfo = {
  latitude: number
  longitude: number
  elevation: number | null
  source: string
  lv95: { e: number; n: number } | null
}
type CameraInfo = { altitude: number | null; heading: number }
type Props = {
  sceneRef: RefObject<HTMLArcgisSceneElement | null>
  ready: boolean
  terrainState: TerrainState
  scoped: boolean
  mobile: boolean
  is2D: boolean
}

const lv95 = new SpatialReference({ wkid: 2056 })
const metres = new Intl.NumberFormat('de-CH', { maximumFractionDigits: 0 })

export function SceneReadout({ sceneRef, ready, terrainState, scoped, mobile, is2D }: Props) {
  const { selection, selectionError, shotRef, clearSelection } = useObjectSelection(sceneRef, ready, scoped)
  const objectSelected = selection !== null
  const cursor = useRef<{ x: number; y: number } | null>(null)
  const [pointer, setPointer] = useState<PointerInfo | null>(null)
  const [camera, setCamera] = useState<CameraInfo | null>(null)
  const [projectionError, setProjectionError] = useState('')
  const [surfaceError, setSurfaceError] = useState('')
  const [recalculating, setRecalculating] = useState(false)

  useEffect(() => {
    if (is2D) clearSelection.current()
  }, [is2D, clearSelection])

  useEffect(() => {
    const scene = sceneRef.current
    if (!scene || !ready || mobile) return
    if (!scene.map?.ground) {
      setSurfaceError('The scene ground is unavailable; pointer coordinates cannot be displayed.')
      return
    }
    let active = true
    let timer: ReturnType<typeof setTimeout> | undefined
    let picking = false
    let revision = 0

    const updatePointer = (point: Point | null, source: string) => {
      if (!point) {
        setPointer(null)
        return
      }
      const latitude = point.latitude
      const longitude = point.longitude
      if (latitude == null || longitude == null || !Number.isFinite(latitude) || !Number.isFinite(longitude)) {
        setProjectionError('Pointer coordinates are unavailable in this spatial reference.')
        setPointer(null)
        return
      }
      let coordinates: PointerInfo['lv95'] = null
      if (projectIsLoaded()) {
        try {
          // Project horizontally only; retain the surface's absolute scene elevation.
          const projected = projectExecute(new Point({ longitude, latitude }), lv95)
          if (projected?.type !== 'point' || !Number.isFinite(projected.x) || !Number.isFinite(projected.y)) {
            throw new Error('The position could not be projected to LV95.')
          }
          coordinates = { e: projected.x, n: projected.y }
          setProjectionError('')
        } catch (error) {
          setProjectionError(`LV95 unavailable: ${error instanceof Error ? error.message : String(error)}`)
        }
      }
      setPointer({
        latitude,
        longitude,
        elevation: terrainState === 'ready' && point.z != null && Number.isFinite(point.z) ? point.z : null,
        source,
        lv95: coordinates,
      })
    }

    const update = async () => {
      timer = undefined
      if (!active || !scene || objectSelected) return
      setCamera({ altitude: scene.camera.position.z ?? null, heading: scene.camera.heading })
      const target = scoped ? { x: scene.clientWidth / 2, y: scene.clientHeight / 2 } : cursor.current
      if (!target) {
        setPointer(null)
        setRecalculating(false)
        return
      }
      const requestRevision = revision
      picking = true
      try {
        const result = await scene.hitTest(target, { excludeLabels: true, exclude: scene.map?.findLayerById(PLACE_NAMES_LAYER_ID) ?? [] })
        if (!active || revision !== requestRevision) return
        setSurfaceError('')
        const object = nearestObjectHit(result)
        updatePointer(
          nearestSurfacePoint([result.ground, ...result.results]),
          object ? (object.layer.title || object.layer.id) : terrainState === 'disabled' ? 'Terrain off' : 'Terrain (Esri World Elevation)',
        )
      } catch (error) {
        if (active && revision === requestRevision) {
          setPointer(null)
          setSurfaceError(`Surface elevation unavailable: ${error instanceof Error ? error.message : String(error)}`)
        }
      } finally {
        picking = false
        if (active && revision === requestRevision) setRecalculating(false)
        if (active && revision !== requestRevision) schedule()
      }
    }

    function schedule() {
      revision++
      if (!objectSelected && (scoped || cursor.current)) setRecalculating(true)
      if (!objectSelected && !picking && timer === undefined) timer = setTimeout(() => void update(), 100)
    }
    const move = (event: HTMLArcgisSceneElement['arcgisViewPointerMove']) => {
      cursor.current = { x: event.detail.x, y: event.detail.y }
      schedule()
    }
    const leave = () => {
      revision++
      cursor.current = null
      setPointer(null)
      setSurfaceError('')
      setRecalculating(false)
    }
    scene.addEventListener('arcgisViewPointerMove', move)
    scene.addEventListener('arcgisViewPointerLeave', leave)
    const cameraWatch = reactiveUtils.watch(
      () => [scene.camera.position.x, scene.camera.position.y, scene.camera.position.z,
        scene.camera.heading, scene.camera.tilt, scene.camera.fov, scene.updating,
        scene.map?.allLayers.map(layer => layer.visible).join(',')],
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
      cameraWatch.remove()
      scene.removeEventListener('arcgisViewPointerMove', move)
      scene.removeEventListener('arcgisViewPointerLeave', leave)
    }
  }, [sceneRef, ready, terrainState, objectSelected, scoped, mobile, is2D])

  const readout = selection ? (
      <section className="scene-readout scene-readout-selected" aria-label="Selected object attributes" aria-live="polite">
        <div className="readout-header">
          <span className="readout-label">Selected object</span>
          <button type="button" className="readout-close" aria-label="Close selected object attributes" onClick={() => clearSelection.current()}>×</button>
        </div>
        <h2 className="readout-object-title">{selection.title}</h2>
        <p className="readout-hint">Close this panel, click this object again or click empty map to deselect.</p>
        {selection.loading && <p className="readout-hint" role="status">Loading attributes…</p>}
        {selection.error && <p className="readout-error" role="alert">{selection.error}</p>}
        {!selection.loading && !selection.error && selection.attributes.length === 0 && <p className="readout-hint">No attributes available.</p>}
        <dl className="attribute-grid">
          {selection.attributes.map(attribute => (
            <div key={attribute.name}>
              <dt title={attribute.name}>{attribute.label}</dt>
              <dd>{attribute.value}</dd>
            </div>
          ))}
        </dl>
      </section>
    ) : (
    <section className={`scene-readout${selectionError ? ' scene-readout-error' : ''}${recalculating ? ' is-recalculating' : ''}`} aria-label="Surface and camera coordinates" aria-live="off" aria-busy={recalculating}>
      <div className="readout-main" title="Absolute elevation of the visible terrain, building or tree surface under the pointer">
        <span className="readout-label">{recalculating ? 'Updating…' : 'Elevation'}</span>
        <span className="readout-value">
          {pointer?.elevation != null ? metres.format(pointer.elevation) : '—'}<small> m</small>
        </span>
      </div>
      <dl className="readout-grid">
        <dt>Source</dt>
        <dd>{pointer?.source ?? '—'}</dd>
        <dt title="Swiss CH1903+ / LV95 (EPSG:2056), easting / northing in metres">LV95</dt>
        <dd>{pointer?.lv95 ? `${metres.format(pointer.lv95.e)} / ${metres.format(pointer.lv95.n)}` : '—'}</dd>
        <dt>WGS84</dt>
        <dd>{pointer ? `${pointer.latitude.toFixed(5)}°, ${pointer.longitude.toFixed(5)}°` : '—'}</dd>
        <dt title="Camera altitude in the scene's vertical reference; heading clockwise from north">View</dt>
        <dd>{camera ? `${camera.altitude != null ? metres.format(camera.altitude) : '—'} m · ${(Math.round(camera.heading) % 360 + 360) % 360}°` : '—'}</dd>
      </dl>
      {terrainState === 'failed' && <p className="readout-error">Terrain elevation unavailable</p>}
      {surfaceError && <p className="readout-error" role="status">{surfaceError}</p>}
      {projectionError && <p className="readout-error" role="status">{projectionError}</p>}
      {selectionError && <p className="readout-error" role="alert">{selectionError}</p>}
    </section>
  )

  return <><div ref={shotRef} className="shot-effect" aria-hidden="true" />{readout}</>
}
