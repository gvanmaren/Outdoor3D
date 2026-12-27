import { useCallback, useEffect, useRef, useState } from 'react'
import { MobileHUD } from './MobileHUD'
import { SceneReadout } from './SceneReadout'
import { SightView } from './SightView'
import { TouringPanel } from './TouringPanel'
import { useScene, type LayerKey } from './useScene'
import { useWeather } from './useWeather'
import type { WeatherSelection } from './weather'
import { Credits } from './Credits'

type Panel = 'options' | 'credits' | 'diagnostics'
type Activity = { id: number; time: string; message: string }
const MOBILE_LAYOUT_QUERY = '(max-width: 760px), (hover: none) and (pointer: coarse)'
const layerLabels: { key: LayerKey; label: string }[] = [
  { key: 'terrain', label: 'Terrain' },
  { key: 'imagery', label: 'Imagery' },
  { key: 'fade', label: 'Custom fade' },
  { key: 'placeNames', label: 'Place names' },
  { key: 'buildings', label: '3D buildings (hosted)' },
  { key: 'trees', label: 'Trees (hosted)' },
]

export function App() {
  const appRef = useRef<HTMLElement>(null)
  const [fullscreen, setFullscreen] = useState(false)
  const [fullscreenPending, setFullscreenPending] = useState(false)
  const [fullscreenError, setFullscreenError] = useState('')
  const [diagnosticMessages, setDiagnosticMessages] = useState(false)
  const [coordinateUpdates, setCoordinateUpdates] = useState(true)
  const diagnosticMessagesRef = useRef(false)
  const [activity, setActivity] = useState<Activity[]>([])
  const activityId = useRef(0)
  const recordActivity = useCallback((message: string) => {
    if (!diagnosticMessagesRef.current) return
    const entry = { id: ++activityId.current, time: new Date().toISOString(), message }
    setActivity(current => [...current.slice(-199), entry])
  }, [])
  const [mobile, setMobile] = useState(() => window.matchMedia(MOBILE_LAYOUT_QUERY).matches)
  const scene = useScene(recordActivity, diagnosticMessages, mobile)
  const weather = useWeather(scene.sceneRef, scene.ready, scene.is2D)
  const [weatherSelectionRevision, setWeatherSelectionRevision] = useState(0)
  const selectWeather = useCallback((selection: WeatherSelection) => {
    weather.setSelection(selection)
    setWeatherSelectionRevision(value => value + 1)
  }, [weather.setSelection])
  const terrainState = scene.visibility.terrain ? scene.terrainState.current : 'disabled'
  const [panel, setPanel] = useState<Panel>('options')
  const [scoped, setScoped] = useState(false)
  const [touringOpen, setTouringOpen] = useState(mobile)
  const [developmentOpen, setDevelopmentOpen] = useState(false)
  const previousStatuses = useRef<Record<string, string>>({})

  useEffect(() => {
    let previous = false
    const changed = () => {
      const enabled = document.fullscreenElement === appRef.current
      setFullscreen(enabled)
      if (enabled !== previous) {
        recordActivity(enabled ? 'Fullscreen enabled.' : 'Fullscreen disabled.')
        previous = enabled
      }
    }
    document.addEventListener('fullscreenchange', changed)
    changed()
    return () => document.removeEventListener('fullscreenchange', changed)
  }, [recordActivity])

  async function toggleFullscreen() {
    setFullscreenPending(true)
    try {
      const app = appRef.current
      if (!app) throw new Error('The application is not ready.')
      if (document.fullscreenElement === app) {
        await document.exitFullscreen()
      } else {
        if (!document.fullscreenEnabled || !app.requestFullscreen) {
          throw new Error('This browser does not support fullscreen. Try a supported browser such as Chrome on Android or desktop.')
        }
        await app.requestFullscreen()
      }
      setFullscreenError('')
    } catch (error) {
      const message = `Fullscreen unavailable: ${error instanceof Error ? error.message : String(error)}`
      setFullscreenError(message)
      recordActivity(message)
    } finally {
      setFullscreenPending(false)
    }
  }

  useEffect(() => {
    const query = window.matchMedia(MOBILE_LAYOUT_QUERY)
    const changed = () => setMobile(query.matches)
    query.addEventListener('change', changed)
    changed()
    return () => query.removeEventListener('change', changed)
  }, [])

  useEffect(() => {
    if (!diagnosticMessages) return
    for (const [key, message] of Object.entries(scene.statuses)) {
      if (message && previousStatuses.current[key] !== message) recordActivity(`${key}: ${message}`)
    }
    previousStatuses.current = scene.statuses
  }, [scene.statuses, recordActivity, diagnosticMessages])

  useEffect(() => {
    if (scene.navigationError) recordActivity(scene.navigationError)
  }, [scene.navigationError, recordActivity])

  useEffect(() => {
    if (scene.brightnessError) recordActivity(scene.brightnessError)
  }, [scene.brightnessError, recordActivity])

  useEffect(() => {
    if (scene.slopeError) recordActivity(scene.slopeError)
  }, [scene.slopeError, recordActivity])

  useEffect(() => {
    if (scene.liftError) recordActivity(scene.liftError)
  }, [scene.liftError, recordActivity])

  useEffect(() => {
    recordActivity(scoped ? 'Sight mode enabled.' : 'Sight mode disabled.')
  }, [scoped, recordActivity])

  const fullscreenControl = (
    <button
      type="button"
      className="fullscreen-toggle"
      aria-label={fullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
      title={fullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
      aria-pressed={fullscreen}
      disabled={fullscreenPending}
      onClick={() => void toggleFullscreen()}
    >
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={fullscreen ? 'M8 3v5H3m13-5v5h5M3 16h5v5m13-5h-5v5' : 'M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5'} />
      </svg>
    </button>
  )

  return (
    <main
      ref={appRef}
      className="app"
      onClickCapture={event => {
        if (!(event.target instanceof Element)) return
        const button = event.target.closest('button')
        if (!button || button.disabled) return
        const label = button.getAttribute('aria-label') || button.textContent?.trim()
        if (label) recordActivity(`Selected: ${label}`)
      }}
      onChangeCapture={event => {
        if (!(event.target instanceof HTMLInputElement)) return
        const input = event.target
        const label = input.labels?.[0]?.textContent?.trim() || input.id
        if (label) recordActivity(`${label}: ${input.type === 'checkbox' ? (input.checked ? 'enabled' : 'disabled') : input.value}`)
      }}
      onPointerUpCapture={event => {
        if (event.target instanceof Element && event.target.closest('.scene-map')) {
          recordActivity('Map pointer interaction completed.')
        }
      }}
    >
      <header className="app-header">
        <div className="app-header-content">
          <div>
            <h1>ArcGIS Outdoors 3D</h1>
            <p>Experimental · Not for route planning or avalanche decisions</p>
          </div>
          {!fullscreen && fullscreenControl}
        </div>
        {!fullscreen && fullscreenError && <p className="fullscreen-error" role="alert">{fullscreenError}</p>}
      </header>
      <div className="layout">
        <TouringPanel
          initialOpen={mobile}
          onOpenChange={setTouringOpen}
          layers={layerLabels}
          visibility={scene.visibility}
          statuses={scene.statuses}
          setLayerVisibility={scene.setLayerVisibility}
          slopeVisible={scene.slopeVisible}
          slopeOpacity={scene.slopeOpacity}
          slopeError={scene.slopeError}
          setSlopeVisibility={scene.setSlopeVisibility}
          changeSlopeOpacity={scene.changeSlopeOpacity}
          liftsVisible={scene.liftsVisible}
          liftFilters={scene.liftFilters}
          liftError={scene.liftError}
          setLiftsVisibility={scene.setLiftsVisibility}
          setLiftFilterVisibility={scene.setLiftFilterVisibility}
          ready={scene.ready && !scene.modeChanging}
          is2D={scene.is2D}
          diagnosticMessages={diagnosticMessages}
          developerOpen={developmentOpen}
          onDeveloperToggle={setDevelopmentOpen}
          goToPlace={scene.goToPlace}
          navigationError={scene.navigationError}
          weather={weather}
          weatherSelectionRevision={weatherSelectionRevision}
        />
        <div className={`scene${scoped ? ' is-scoped' : ''}${touringOpen ? ' touring-open' : ''}`}>
          <div ref={scene.container} className="scene-map" aria-label="Experimental 3D map" />
          {(weather.showPlaces || weather.showStations) && (
            <div className="weather-attribution">
              <>Weather: <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo.com</a> · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a></>
              {weather.showStations && ' · '}
              {weather.showStations && <>Source: <a href="https://www.meteoswiss.admin.ch/" target="_blank" rel="noreferrer">MeteoSwiss</a></>}
            </div>
          )}
          {fullscreen && (
            <div className="fullscreen-controls">
              {fullscreenControl}
              {fullscreenError && <p className="fullscreen-error" role="alert">{fullscreenError}</p>}
            </div>
          )}
          <SightView sceneRef={scene.sceneRef} ready={scene.ready && !scene.is2D} onEnabledChange={setScoped} />
          <SceneReadout sceneRef={scene.sceneRef} ready={scene.ready} terrainState={terrainState} scoped={scoped} mobile={mobile} is2D={scene.is2D} coordinateUpdates={coordinateUpdates} onWeatherSelection={selectWeather} />
          <MobileHUD sceneRef={scene.sceneRef} ready={scene.ready} terrainState={terrainState} scoped={scoped} mobile={mobile} coordinateUpdates={coordinateUpdates} />
          <button
            type="button"
            className="view-mode-toggle"
            aria-label={scene.is2D ? 'Switch to 3D' : 'Switch to 2D'}
            title={scoped ? 'Exit sight mode before switching views' : scene.is2D ? 'Switch to 3D' : 'Switch to 2D'}
            disabled={!scene.ready || scene.modeChanging || scoped}
            aria-busy={scene.modeChanging}
            onClick={() => void scene.toggleViewMode()}
          >
            {scene.is2D ? '3D' : '2D'}
          </button>
          {scene.modeError && <p className="view-mode-error" role="alert">{scene.modeError}</p>}
        </div>
        <aside className={`sidebar development-panel${developmentOpen ? '' : ' is-collapsed'}`} aria-label="Development tools">
          <button
            type="button"
            className="development-toggle"
            aria-expanded={developmentOpen}
            aria-controls="development-content"
            aria-label={developmentOpen ? 'Hide development tools' : 'Show development tools'}
            onClick={() => setDevelopmentOpen(!developmentOpen)}
          >
            {developmentOpen ? <>Development tools <span aria-hidden="true">×</span></> : <span aria-hidden="true">⚙</span>}
          </button>
          <div id="development-content" hidden={!developmentOpen}>
          <nav className="panel-nav" aria-label="Map tools">
            {(['options', 'credits', 'diagnostics'] as const).map((item) => (
              <button key={item} type="button" aria-pressed={panel === item} onClick={() => setPanel(item)}>
                {item === 'options' ? 'Options' : item === 'credits' ? 'Credits' : 'Diagnostics'}
              </button>
            ))}
          </nav>
          <div className="panel-content">
            {panel === 'options' && (
              <section aria-labelledby="options-heading">
                <h2 id="options-heading">Options</h2>
                <div className="layer">
                  <label><input type="checkbox" checked={coordinateUpdates} onChange={(event) => setCoordinateUpdates(event.target.checked)} /> Coordinate updates</label>
                  <p>Update coordinates, elevation and camera readouts. Turn off to test navigation performance; compass and object selection stay active.</p>
                </div>
                <div className="layer">
                  <label><input type="checkbox" checked={scene.underground} disabled={!scene.ready || scene.is2D || scene.modeChanging} onChange={(event) => scene.setUndergroundInspection(event.target.checked)} /> Underground inspection</label>
                  <p>Allows navigation below the surface and makes the ground translucent. Use Home to return above ground.</p>
                </div>
                <h3>Scene brightness</h3>
                <label htmlFor="scene-brightness">Brightness: {scene.brightness}%</label>
                <input id="scene-brightness" className="brightness-slider" type="range" min="100" max="160" step="5" value={scene.brightness} disabled={!scene.ready} onChange={(event) => scene.setSceneBrightness(Number(event.target.value))} />
                <p>Brightens the entire scene, including snow and sky; it does not change the lighting.</p>
                {scene.brightnessError && <p className="warning" role="alert">{scene.brightnessError}</p>}
              </section>
            )}
            {panel === 'credits' && <Credits />}
            {panel === 'diagnostics' && (
              <section aria-labelledby="diagnostics-heading">
                <h2 id="diagnostics-heading">Activity log</h2>
                <div className="layer">
                  <label><input type="checkbox" checked={diagnosticMessages} onChange={(event) => {
                    diagnosticMessagesRef.current = event.target.checked
                    setDiagnosticMessages(event.target.checked)
                  }} /> Diagnostic messages</label>
                  <p>Enable routine status messages and Activity logging. Off by default; errors and essential indicators remain visible.</p>
                </div>
                <p>Startup, layer status, user actions and errors. Latest 200 entries, oldest first; retained until reload.</p>
                <div className="activity-log" role="log" aria-label="Application activity" tabIndex={0}>
                  <ol>
                    {activity.map(entry => (
                      <li key={entry.id}>
                        <time dateTime={entry.time}>{new Date(entry.time).toLocaleTimeString()}</time>
                        <span>{entry.message}</span>
                      </li>
                    ))}
                  </ol>
                </div>
              </section>
            )}
          </div>
          </div>
        </aside>
      </div>
    </main>
  )
}
