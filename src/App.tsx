import { useState } from 'react'
import { PLACES } from './places'
import { SceneReadout } from './SceneReadout'
import { SightView } from './SightView'
import { errorMessage, useScene, type LayerKey } from './useScene'

type Panel = 'places' | 'layers' | 'diagnostics'
const layerLabels: { key: LayerKey; label: string }[] = [
  { key: 'buildings', label: 'Swiss 3D buildings (hosted)' },
  { key: 'trees', label: 'Local trees' },
]

export function App() {
  const scene = useScene()
  const [panel, setPanel] = useState<Panel>('places')
  const [result, setResult] = useState('')
  const [running, setRunning] = useState(false)
  const [scoped, setScoped] = useState(false)

  async function runComparison() {
    setRunning(true)
    setResult('Sampling the original Cesium terrain…')
    try {
      const { runTerrainComparison } = await import('./terrainComparison')
      setResult(await runTerrainComparison(() => ({
        elevation: scene.elevation.current,
        state: scene.terrainState.current,
      })))
    } catch (error) {
      setResult(`Sampling failed: ${errorMessage(error)}. No missing heights were replaced with zero.`)
    } finally {
      setRunning(false)
    }
  }

  return (
    <main className="app">
      <header className="app-header">
        <div>
          <h1>Firn <span>ArcGIS development app</span></h1>
          <p>Experimental · Not for route planning or avalanche decisions</p>
        </div>
      </header>
      <div className="layout">
        <div className="scene">
          <div ref={scene.container} className="scene-map" aria-label="Experimental 3D map" />
          <SightView sceneRef={scene.sceneRef} ready={scene.ready} onEnabledChange={setScoped} />
          <SceneReadout sceneRef={scene.sceneRef} ready={scene.ready} terrainState={scene.terrainState.current} scoped={scoped} />
        </div>
        <aside className="sidebar">
          <nav className="panel-nav" aria-label="Map tools">
            {(['places', 'layers', 'diagnostics'] as const).map((item) => (
              <button key={item} type="button" aria-pressed={panel === item} onClick={() => setPanel(item)}>
                {item === 'places' ? 'Places' : item === 'layers' ? 'Layers' : 'Diagnostics'}
              </button>
            ))}
          </nav>
          <div className="panel-content">
            {panel === 'places' && (
              <section aria-labelledby="places-heading">
                <h2 id="places-heading">Explore the region</h2>
                <p>Choose a place to fly there. Use the map controls to zoom or return home.</p>
                <div className="places">
                  {PLACES.map((place) => (
                    <button key={place.name} type="button" disabled={!scene.ready} onClick={() => void scene.goToPlace(place)}>
                      {place.name}<span aria-hidden="true">→</span>
                    </button>
                  ))}
                </div>
                {scene.navigationError && <p className="warning" role="alert">{scene.navigationError}</p>}
                {!scene.ready && <p role="status">{scene.statuses.scene}</p>}
              </section>
            )}
            {panel === 'layers' && (
              <section aria-labelledby="layers-heading">
                <h2 id="layers-heading">Map layers</h2>
                <p>Winter relief and swisstopo hillshade over Esri World Elevation.</p>
                <div className="layer-list">
                  {layerLabels.map(({ key, label }) => (
                    <div className="layer" key={key}>
                      <label><input type="checkbox" checked={scene.visibility[key]} onChange={(event) => scene.setLayerVisibility(key, event.target.checked)} /> {label}</label>
                      <p>{scene.statuses[key]}</p>
                    </div>
                  ))}
                  <div className="layer">
                    <label><input type="checkbox" checked={scene.underground} disabled={!scene.ready} onChange={(event) => scene.setUndergroundInspection(event.target.checked)} /> Underground inspection</label>
                    <p>Allows navigation below the surface and makes the ground translucent. Use Home to return above ground.</p>
                  </div>
                </div>
                <p className="warning">Tree types are estimates. Broadleaf trees use a generic leafless model.</p>
                <h3>Scene brightness</h3>
                <label htmlFor="scene-brightness">Brightness: {scene.brightness}%</label>
                <input id="scene-brightness" className="brightness-slider" type="range" min="100" max="160" step="5" value={scene.brightness} disabled={!scene.ready} onChange={(event) => scene.setSceneBrightness(Number(event.target.value))} />
                <p>Brightens the entire scene, including snow and sky; it does not change the lighting.</p>
                {scene.brightnessError && <p className="warning" role="alert">{scene.brightnessError}</p>}
              </section>
            )}
            {panel === 'diagnostics' && (
              <section aria-labelledby="diagnostics-heading">
                <h2 id="diagnostics-heading">Compatibility diagnostics</h2>
                <dl>
                  <dt>Scene</dt><dd>{scene.statuses.scene}</dd>
                  <dt>Winter relief</dt><dd>{scene.statuses.relief}</dd>
                  <dt>Esri World Elevation</dt><dd>{scene.statuses.terrain}</dd>
                </dl>
                <h3>Terrain comparison</h3>
                <p>Compare Swiss terrain with Esri World Elevation using SAC route data. Vertical references and accuracy have not been verified.</p>
                <button className="primary-button" type="button" onClick={() => void runComparison()} disabled={running}>{running ? 'Sampling…' : 'Run comparison'}</button>
                {result && <pre role="status">{result}</pre>}
              </section>
            )}
            <p className="credit">Data © swisstopo · SAC · ArcGIS Maps SDK for JavaScript</p>
          </div>
        </aside>
      </div>
    </main>
  )
}
