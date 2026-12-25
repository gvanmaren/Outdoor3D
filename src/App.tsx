import { useCallback, useEffect, useRef, useState } from 'react'
import { MobileHUD } from './MobileHUD'
import { SceneReadout } from './SceneReadout'
import { SightView } from './SightView'
import { TouringPanel } from './TouringPanel'
import { useScene, type LayerKey } from './useScene'

type Panel = 'options' | 'diagnostics'
type Activity = { id: number; time: string; message: string }
const layerLabels: { key: LayerKey; label: string }[] = [
  { key: 'placeNames', label: 'Place names' },
  { key: 'buildings', label: '3D buildings (hosted)' },
  { key: 'trees', label: 'Trees (hosted)' },
]

export function App() {
  const [activity, setActivity] = useState<Activity[]>(() => [{
    id: 0, time: new Date().toISOString(), message: 'Starting Outdoor3D and creating the 3D scene.',
  }])
  const activityId = useRef(0)
  const recordActivity = useCallback((message: string) => {
    const entry = { id: ++activityId.current, time: new Date().toISOString(), message }
    setActivity(current => [...current.slice(-199), entry])
  }, [])
  const scene = useScene(recordActivity)
  const [panel, setPanel] = useState<Panel>('options')
  const [scoped, setScoped] = useState(false)
  const [mobile, setMobile] = useState(() => window.matchMedia('(max-width: 760px)').matches)
  const [developmentOpen, setDevelopmentOpen] = useState(false)
  const previousStatuses = useRef<Record<string, string>>({})

  useEffect(() => {
    const query = window.matchMedia('(max-width: 760px)')
    const changed = () => setMobile(query.matches)
    query.addEventListener('change', changed)
    changed()
    return () => query.removeEventListener('change', changed)
  }, [])

  useEffect(() => {
    for (const [key, message] of Object.entries(scene.statuses)) {
      if (previousStatuses.current[key] !== message) recordActivity(`${key}: ${message}`)
    }
    previousStatuses.current = scene.statuses
  }, [scene.statuses, recordActivity])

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
    recordActivity(scoped ? 'Sight mode enabled.' : 'Sight mode disabled.')
  }, [scoped, recordActivity])

  return (
    <main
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
        <div>
          <h1>Outdoor3D <span>ArcGIS development app</span></h1>
          <p>Experimental · Not for route planning or avalanche decisions</p>
        </div>
      </header>
      <div className="layout">
        <TouringPanel
          layers={layerLabels}
          visibility={scene.visibility}
          statuses={scene.statuses}
          setLayerVisibility={scene.setLayerVisibility}
          slopeVisible={scene.slopeVisible}
          slopeOpacity={scene.slopeOpacity}
          slopeError={scene.slopeError}
          setSlopeVisibility={scene.setSlopeVisibility}
          changeSlopeOpacity={scene.changeSlopeOpacity}
          ready={scene.ready}
          developerOpen={developmentOpen}
          onDeveloperToggle={setDevelopmentOpen}
          goToPlace={scene.goToPlace}
          navigationError={scene.navigationError}
        />
        <div className={`scene${scoped ? ' is-scoped' : ''}`}>
          <div ref={scene.container} className="scene-map" aria-label="Experimental 3D map" />
          <SightView sceneRef={scene.sceneRef} ready={scene.ready} onEnabledChange={setScoped} />
          <SceneReadout sceneRef={scene.sceneRef} ready={scene.ready} terrainState={scene.terrainState.current} scoped={scoped} mobile={mobile} />
          <MobileHUD sceneRef={scene.sceneRef} ready={scene.ready} terrainState={scene.terrainState.current} scoped={scoped} mobile={mobile} />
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
            {(['options', 'diagnostics'] as const).map((item) => (
              <button key={item} type="button" aria-pressed={panel === item} onClick={() => setPanel(item)}>
                {item === 'options' ? 'Options' : 'Diagnostics'}
              </button>
            ))}
          </nav>
          <div className="panel-content">
            {panel === 'options' && (
              <section aria-labelledby="options-heading">
                <h2 id="options-heading">Options</h2>
                <div className="layer">
                  <label><input type="checkbox" checked={scene.underground} disabled={!scene.ready} onChange={(event) => scene.setUndergroundInspection(event.target.checked)} /> Underground inspection</label>
                  <p>Allows navigation below the surface and makes the ground translucent. Use Home to return above ground.</p>
                </div>
                <h3>Scene brightness</h3>
                <label htmlFor="scene-brightness">Brightness: {scene.brightness}%</label>
                <input id="scene-brightness" className="brightness-slider" type="range" min="100" max="160" step="5" value={scene.brightness} disabled={!scene.ready} onChange={(event) => scene.setSceneBrightness(Number(event.target.value))} />
                <p>Brightens the entire scene, including snow and sky; it does not change the lighting.</p>
                {scene.brightnessError && <p className="warning" role="alert">{scene.brightnessError}</p>}
              </section>
            )}
            {panel === 'diagnostics' && (
              <section aria-labelledby="diagnostics-heading">
                <h2 id="diagnostics-heading">Activity log</h2>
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
