import { useEffect, useRef, useState, type RefObject } from 'react'
import * as reactiveUtils from '@arcgis/core/core/reactiveUtils.js'
import Point from '@arcgis/core/geometry/Point.js'
import SpatialReference from '@arcgis/core/geometry/SpatialReference.js'
import type Graphic from '@arcgis/core/Graphic.js'
import type Layer from '@arcgis/core/layers/Layer.js'
import type { SceneViewGraphicHit } from '@arcgis/core/views/types.js'
import { projectExecute, projectIsLoaded, projectLoad } from '@arcgis/core/geometry/operators/projectOperator.js'
import type { TerrainState } from './useScene'
import { nearestObjectHit, nearestSurfacePoint, surfaceExclusions } from './surfaceHit'
import { queryLiftDetails, useObjectSelection, type LiftDetails } from './useObjectSelection'
import { emphasizeLiftLine, liftStatusColor } from './lifts'
import { liftStatusLabel } from './liftStatus'
import type { WeatherSelection } from './weather'

type PointerInfo = {
  latitude: number
  longitude: number
  elevation: number | null
  source: string
  lv95: { e: number; n: number } | null
}
type CameraInfo = { altitude: number | null; heading: number }
type LiftHover = { name: string; x: number; y: number; details?: LiftDetails; error: string }
type Props = {
  sceneRef: RefObject<HTMLArcgisSceneElement | null>
  ready: boolean
  terrainState: TerrainState
  scoped: boolean
  mobile: boolean
  is2D: boolean
  coordinateUpdates: boolean
  onWeatherSelection: (selection: WeatherSelection) => void
}

const lv95 = new SpatialReference({ wkid: 2056 })
const metres = new Intl.NumberFormat('de-CH', { maximumFractionDigits: 0 })

export function SceneReadout({ sceneRef, ready, terrainState, scoped, mobile, is2D, coordinateUpdates, onWeatherSelection }: Props) {
  const { selection, selectionError, shotRef, clearSelection, zoomToLift } = useObjectSelection(sceneRef, ready, scoped, mobile, onWeatherSelection)
  const objectSelected = selection !== null
  const cursor = useRef<{ x: number; y: number } | null>(null)
  const [pointerState, setPointer] = useState<PointerInfo | null>(null)
  const [cameraState, setCamera] = useState<CameraInfo | null>(null)
  const pointer = coordinateUpdates ? pointerState : null
  const camera = coordinateUpdates ? cameraState : null
  const [projectionError, setProjectionError] = useState('')
  const [surfaceError, setSurfaceError] = useState('')
  const [liftHover, setLiftHover] = useState<LiftHover | null>(null)

  useEffect(() => {
    if (is2D) clearSelection.current()
  }, [is2D, clearSelection])

  useEffect(() => {
    const element = sceneRef.current
    if (!element || !ready || mobile || !coordinateUpdates) return
    const scene = element
    const ground = scene.map?.ground
    if (!ground) {
      setSurfaceError('The scene ground is unavailable; pointer coordinates cannot be displayed.')
      return
    }
    const sceneGround = ground
    let active = true
    let timer: ReturnType<typeof setTimeout> | undefined
    let picking = false
    let revision = 0
    let hoverGraphic: Graphic | null = null
    let hoverLayer: Layer | null = null
    let hoverHighlight: { remove(): void } | undefined
    let hoverController: AbortController | undefined
    const hoverCache = new Map<string, LiftDetails>()

    function clearHover() {
      hoverController?.abort()
      hoverHighlight?.remove()
      hoverHighlight = undefined
      hoverGraphic = null
      hoverLayer = null
      setLiftHover(null)
    }

    async function updateHover(hit: SceneViewGraphicHit | null, target: { x: number; y: number }) {
      if (scoped || !hit || !hit.layer.id.startsWith('outdoor3d-lift-overview-') ||
          hit.graphic.geometry?.type !== 'polyline') {
        clearHover()
        return
      }
      if (hoverGraphic === hit.graphic && hoverLayer === hit.layer) {
        setLiftHover(current => current ? { ...current, ...target } : null)
        return
      }
      clearHover()
      hoverGraphic = hit.graphic
      hoverLayer = hit.layer
      const controller = new AbortController()
      hoverController = controller
      const id = String(hit.graphic.attributes.OBJECTID)
      setLiftHover({ name: String(hit.graphic.attributes.Name ?? hit.layer.title), ...target, error: '' })
      try {
        hoverHighlight = emphasizeLiftLine(hit.graphic)
        let details = hoverCache.get(id)
        if (!details) {
          details = await queryLiftDetails(sceneGround, id, controller.signal)
          if (!active || controller.signal.aborted) return
          hoverCache.set(id, details)
        }
        setLiftHover(current => current ? { ...current, details } : null)
      } catch (error) {
        if (!active || controller.signal.aborted) return
        const message = `Lift hover unavailable: ${error instanceof Error ? error.message : String(error)}`
        setLiftHover(current => current ? { ...current, error: message } : null)
      }
    }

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
        clearHover()
        return
      }
      const requestRevision = revision
      picking = true
      try {
        const result = await scene.hitTest(target, { excludeLabels: true, exclude: surfaceExclusions(scene.map) })
        if (!active || revision !== requestRevision) return
        setSurfaceError('')
        const object = nearestObjectHit(result)
        void updateHover(object, target)
        updatePointer(
          nearestSurfacePoint([result.ground, ...result.results]),
          object ? (object.layer.title || object.layer.id) : terrainState === 'disabled' ? 'Terrain off' : 'Terrain (Esri World Elevation)',
        )
      } catch (error) {
        if (active && revision === requestRevision) {
          setPointer(null)
          clearHover()
          setSurfaceError(`Surface elevation unavailable: ${error instanceof Error ? error.message : String(error)}`)
        }
      } finally {
        picking = false
        if (active && revision !== requestRevision) schedule()
      }
    }

    function schedule() {
      revision++
      if (!objectSelected && !picking && timer === undefined) timer = setTimeout(() => void update(), 100)
    }
    const move = (event: HTMLArcgisSceneElement['arcgisViewPointerMove']) => {
      const target = { x: event.detail.x, y: event.detail.y }
      cursor.current = target
      if (!scoped) setLiftHover(current => current ? { ...current, ...target } : null)
      schedule()
    }
    const leave = () => {
      revision++
      cursor.current = null
      setPointer(null)
      setSurfaceError('')
      clearHover()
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
      clearHover()
      if (timer !== undefined) clearTimeout(timer)
      cameraWatch.remove()
      scene.removeEventListener('arcgisViewPointerMove', move)
      scene.removeEventListener('arcgisViewPointerLeave', leave)
    }
  }, [sceneRef, sceneRef.current, ready, terrainState, objectSelected, scoped, mobile, is2D, coordinateUpdates])

  const readout = selection ? (
      <section className="scene-readout scene-readout-selected" aria-label="Selected object attributes" aria-live="polite">
        <div className="readout-header">
          <span className="readout-label">Selected object</span>
          <button type="button" className="readout-close" aria-label="Close selected object attributes" onClick={() => clearSelection.current()}>×</button>
        </div>
        <h2 className="readout-object-title">{selection.title}</h2>
        <p className="readout-hint">{mobile ?
          'Close this panel, or tap the map again with the same target under the crosshair to deselect.' :
          'Close this panel, click this object again or click empty map to deselect.'}</p>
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
        {selection.lift && (
          <>
            <div className="lift-profile">
              <svg viewBox="0 0 240 90" role="img" aria-label={`Schematic elevation diagram: bottom ${metres.format(selection.lift.stats.bottom)} metres, top ${metres.format(selection.lift.stats.top)} metres`}>
                <path d={`M8 65 L232 ${65 - Math.min(45, selection.lift.stats.gradient * 0.9)}`} stroke={liftStatusColor(selection.lift.status)} strokeWidth="2.5" fill="none" />
                <circle cx="8" cy="65" r="3" fill={liftStatusColor(selection.lift.status)} />
                <circle cx="232" cy={65 - Math.min(45, selection.lift.stats.gradient * 0.9)} r="3" fill={liftStatusColor(selection.lift.status)} />
                <text x="8" y="85">{metres.format(selection.lift.stats.bottom)} m</text>
                <text x="232" y="14" textAnchor="end">{metres.format(selection.lift.stats.top)} m</text>
              </svg>
            </div>
            <dl className="attribute-grid">
              <div><dt>Status</dt><dd>{liftStatusLabel(selection.lift.status)}</dd></div>
              {selection.lift.openingHours && <div><dt>Opening hours</dt><dd>{selection.lift.openingHours}</dd></div>}
              <div><dt>Vertical</dt><dd>{metres.format(selection.lift.stats.vertical)} m</dd></div>
              {!selection.lift.railway && <>
                <div><dt>Length</dt><dd>{metres.format(selection.lift.stats.length)} m</dd></div>
                <div><dt>Avg. gradient</dt><dd>{metres.format(selection.lift.stats.gradient)}%</dd></div>
              </>}
            </dl>
            <p className="readout-hint">Estimates for this route section from terrain elevation. Length is horizontal; the diagram is schematic, not a terrain profile.</p>
            <button type="button" className="lift-zoom" disabled={scoped || is2D} onClick={() => void zoomToLift()}>Zoom to lift</button>
          </>
        )}
      </section>
    ) : (
    <section className={`scene-readout desktop-readout-hud${selectionError ? ' scene-readout-error' : ''}`} aria-label="Surface and camera coordinates" aria-live="off">
      <div className="hud-info-row hud-surface-row">
        <svg className="hud-layer-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
          <path d="M4 3l16 10-7 1 4 7-3 2-4-7-6 5V3z" />
        </svg>
        <div className="hud-item" role="group" aria-label="Latitude" title="WGS84 latitude">
          <span className="hud-value">{pointer ? `${pointer.latitude.toFixed(5)}°` : '—'}</span>
        </div>
        <div className="hud-item" role="group" aria-label="Longitude" title="WGS84 longitude">
          <span className="hud-value">{pointer ? `${pointer.longitude.toFixed(5)}°` : '—'}</span>
        </div>
        <div className="hud-item hud-object" role="group" aria-label="Surface elevation and source" title="Absolute elevation of the visible terrain, building or tree surface under the pointer">
          <span className="hud-value">{pointer?.elevation != null ? `${metres.format(pointer.elevation)} m` : '— m'}</span>
          <span className="hud-value hud-source-name" title={pointer?.source ?? undefined}>({pointer?.source ?? '—'})</span>
        </div>
      </div>
      <div className="hud-info-row desktop-camera-row">
        <div className="hud-item" title="Swiss CH1903+ / LV95 (EPSG:2056), easting / northing in metres">
          <span className="hud-label">LV95</span>
          <span className="hud-value">{pointer?.lv95 ? `${metres.format(pointer.lv95.e)} / ${metres.format(pointer.lv95.n)}` : '—'}</span>
        </div>
        <div className="hud-item" title="Camera altitude in the scene's vertical reference">
          <span className="hud-label">ALT</span>
          <span className="hud-value">{camera?.altitude != null ? metres.format(camera.altitude) : '—'} m</span>
        </div>
        <div className="hud-item" title="Camera heading clockwise from north">
          <span className="hud-label">HDG</span>
          <span className="hud-value">{camera ? `${(Math.round(camera.heading) % 360 + 360) % 360}°` : '—'}</span>
        </div>
      </div>
      {terrainState === 'failed' && <p className="readout-error">Terrain elevation unavailable</p>}
      {!coordinateUpdates && <p className="readout-hint" role="status">Coordinate updates off</p>}
      {coordinateUpdates && surfaceError && <p className="readout-error" role="status">{surfaceError}</p>}
      {coordinateUpdates && projectionError && <p className="readout-error" role="status">{projectionError}</p>}
      {selectionError && <p className="readout-error" role="alert">{selectionError}</p>}
    </section>
  )

  return <>
    <div ref={shotRef} className="shot-effect" aria-hidden="true" />
    {readout}
    {!mobile && !scoped && !selection && coordinateUpdates && liftHover && (
      <div className="lift-hover" role="tooltip" style={{
        left: Math.max(8, Math.min(liftHover.x + 14, (sceneRef.current?.clientWidth ?? 0) - 280)),
        top: Math.max(8, Math.min(liftHover.y + 14, (sceneRef.current?.clientHeight ?? 0) - 150)),
      }}>
        <strong>{liftHover.name}</strong>
        {liftHover.error ? <span className="readout-error">{liftHover.error}</span> :
          liftHover.details ? (
            <>
              <span>{liftStatusLabel(liftHover.details.status)} · {metres.format(liftHover.details.stats.bottom)}–{metres.format(liftHover.details.stats.top)} m · estimated</span>
              {liftHover.details.openingHours && <span>Hours: {liftHover.details.openingHours}</span>}
            </>
          ) :
            <span>Loading elevations…</span>}
      </div>
    )}
  </>
}
