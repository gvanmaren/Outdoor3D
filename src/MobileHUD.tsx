import { useEffect, useRef, useState, type RefObject } from 'react'
import Point from '@arcgis/core/geometry/Point.js'
import SpatialReference from '@arcgis/core/geometry/SpatialReference.js'
import { projectExecute, projectIsLoaded } from '@arcgis/core/geometry/operators/projectOperator.js'
import type { TerrainState } from './useScene'
import { useObjectSelection } from './useObjectSelection'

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

  const { selection, clearSelection } = useObjectSelection(sceneRef, ready, false)
  const selectionScrollRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const scene = sceneRef.current
    if (!scene || !ready || !scene.view) return

    const view = scene.view as any
    let active = true
    let updateScheduled = false

    const updateHUD = async () => {
      if (!active) return

      try {
        // Camera information
        const camera = view.camera
        const altitude = camera?.position?.z || null
        const heading = camera?.heading ?? null
        const tilt = camera?.tilt ?? null

        // Calculate pitch and roll (approximated)
        const pitch = tilt != null ? tilt - 90 : null

        // Center screen point (normalized coordinates 0.5, 0.5)
        const centerScreenPoint = {
          x: view.width / 2,
          y: view.height / 2,
        }

        // Hit test at center of screen
        const hits = await view.hitTest(centerScreenPoint)
        let latitude: number | null = null
        let longitude: number | null = null
        let elevation: number | null = null
        let lv95Coords: { e: number; n: number } | null = null
        let objectType: string | null = null
        let objectName: string | null = null

        // Check for graphics/features
        const graphicResults = hits.results.filter((r: any) => r.graphic)
        if (graphicResults.length > 0) {
          const result = graphicResults[0]
          const geometry = result.graphic?.geometry
          if (geometry?.type === 'point') {
            latitude = geometry.latitude
            longitude = geometry.longitude
            elevation = geometry.z || null
            objectType = result.layerId === 'trees' ? '🌲 Tree' : '🏢 Building'
            objectName = result.graphic?.attributes?.kind || result.graphic?.attributes?.type || 'Object'
          }
        }

        // Fallback to terrain if no graphic hit
        if (!latitude && !longitude && terrainState === 'ready') {
          try {
            const hits = await view.hitTest(centerScreenPoint)
            if (hits?.ground?.mapPoint) {
              const terrainPoint = hits.ground.mapPoint
              latitude = terrainPoint.latitude
              longitude = terrainPoint.longitude
              elevation = terrainPoint.z ?? null
              objectType = '🏔️ Terrain'
            }
          } catch {
            // Terrain hit failed, continue without it
          }
        }

        // Project to LV95 if we have coordinates
        if (latitude != null && longitude != null && projectIsLoaded()) {
          try {
            const projected = projectExecute(new Point({ longitude, latitude }), lv95SR)
            if (projected?.type === 'point') {
              lv95Coords = { e: projected.x, n: projected.y }
            }
          } catch {
            // Projection failed, continue without LV95
          }
        }

        if (active) {
          setHudData({
            altitude,
            heading,
            pitch,
            roll: 0, // Roll is typically 0 for map views
            latitude,
            longitude,
            elevation,
            lv95: lv95Coords,
            objectType,
            objectName,
          })
        }
      } catch (error) {
        // Silently fail and try again next update
        if (active) {
          updateScheduled = false
        }
      }

      updateScheduled = false
    }

    // Update on camera change
    const watchCamera = view.watch('camera', () => {
      if (!updateScheduled) {
        updateScheduled = true
        setTimeout(updateHUD, 100)
      }
    })

    // Initial update
    updateHUD()

    return () => {
      active = false
      watchCamera?.remove()
    }
  }, [sceneRef, ready, terrainState])

  return (
    <div className="mobile-hud">
      <div className="hud-crosshair">
        <div className="crosshair-center">⊕</div>
      </div>

      {selection && (
        <div className="hud-selection-panel">
          <div className="hud-selection-header">
            <h3>{selection.title}</h3>
            <button
              type="button"
              className="hud-selection-close"
              onClick={() => clearSelection.current()}
              aria-label="Close object information"
            >
              ✕
            </button>
          </div>
          <div className="hud-selection-content" ref={selectionScrollRef}>
            {selection.loading && <p className="hud-selection-loading">Loading attributes...</p>}
            {selection.error && <p className="hud-selection-error">{selection.error}</p>}
            {!selection.loading && selection.attributes.length > 0 && (
              <div className="hud-attributes">
                {selection.attributes.map((attr) => (
                  <div key={attr.name} className="hud-attribute">
                    <dt>{attr.label}</dt>
                    <dd>{attr.value}</dd>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      <div className="hud-bottom-panel">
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
