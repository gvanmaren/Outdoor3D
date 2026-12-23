import { useRef, useState, type KeyboardEvent } from 'react'
import { layerConfig } from './layerConfig'
import type { LayerKey } from './useScene'

const tabs = ['Places', 'Routes', 'Snow', 'Layers'] as const
type Tab = typeof tabs[number]
const slopeClasses = [
  { label: '30–35°', color: '#f2e50a' },
  { label: '35–40°', color: '#f46f24' },
  { label: '40–45°', color: '#de055b' },
  { label: '45–50°', color: '#c889bb' },
  { label: '> 50°', color: '#4b4b4b' },
]

export function TouringPanel({
  layers,
  visibility,
  statuses,
  setLayerVisibility,
  slopeVisible,
  slopeOpacity,
  slopeError,
  setSlopeVisibility,
  changeSlopeOpacity,
  brightness,
  brightnessError,
  ready,
  setSceneBrightness,
}: {
  layers: { key: LayerKey; label: string }[]
  visibility: Record<LayerKey, boolean>
  statuses: Record<LayerKey, string>
  setLayerVisibility: (key: LayerKey, visible: boolean) => void
  slopeVisible: boolean
  slopeOpacity: number
  slopeError: string
  setSlopeVisibility: (visible: boolean) => void
  changeSlopeOpacity: (value: number) => void
  brightness: number
  brightnessError: string
  ready: boolean
  setSceneBrightness: (value: number) => void
}) {
  const [open, setOpen] = useState(true)
  const [tab, setTab] = useState<Tab>('Routes')
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([])

  function onTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let next: number
    switch (event.key) {
      case 'ArrowRight': next = (index + 1) % tabs.length; break
      case 'ArrowLeft': next = (index + tabs.length - 1) % tabs.length; break
      case 'Home': next = 0; break
      case 'End': next = tabs.length - 1; break
      default: return
    }
    event.preventDefault()
    setTab(tabs[next])
    tabRefs.current[next]?.focus()
  }

  return (
    <aside className={`touring-panel${open ? '' : ' is-collapsed'}`} aria-label="Touring panel">
      {open ? (
        <>
          <header className="touring-header">
            <div className="touring-brand">
              <span className="touring-brand-name">Firn</span>
              <span className="touring-brand-subtitle">Jungfrau Region · Ski touring</span>
            </div>
            <button type="button" className="panel-toggle" aria-label="Hide touring panel" onClick={() => setOpen(false)}>×</button>
          </header>
          <div className="touring-tabs" role="tablist" aria-label="Touring">
            {tabs.map((item, index) => (
              <button
                key={item}
                ref={(element) => { tabRefs.current[index] = element }}
                id={`touring-tab-${item.toLowerCase()}`}
                type="button"
                role="tab"
                aria-selected={tab === item}
                aria-controls={`touring-content-${item.toLowerCase()}`}
                tabIndex={tab === item ? 0 : -1}
                onClick={() => setTab(item)}
                onKeyDown={(event) => onTabKeyDown(event, index)}
              >
                {item}
              </button>
            ))}
          </div>
          {tabs.map((item) => (
            <div
              key={item}
              id={`touring-content-${item.toLowerCase()}`}
              role="tabpanel"
              aria-labelledby={`touring-tab-${item.toLowerCase()}`}
              tabIndex={0}
              hidden={tab !== item}
              className="touring-content"
            >
              {item === 'Layers' && (
                <div className="touring-layers">
                  <section className="touring-layer-group">
                    <h3>Avalanche terrain</h3>
                    <label className="touring-layer-toggle">
                      <span>Slope steepness</span>
                      <input type="checkbox" role="switch" checked={slopeVisible} disabled={!ready} onChange={(event) => setSlopeVisibility(event.target.checked)} />
                      <span className="touring-switch" aria-hidden="true" />
                    </label>
                    {slopeVisible && (
                      <div className="touring-slope-detail">
                        <div className="touring-slope-legend" aria-label="Slope classes">
                          {slopeClasses.map(({ label, color }) => (
                            <div key={label}><span style={{ backgroundColor: color }} />{label}</div>
                          ))}
                        </div>
                        <label htmlFor="slope-opacity">Opacity: {slopeOpacity}%</label>
                        <input id="slope-opacity" className="brightness-slider" type="range" min="0" max="100" value={slopeOpacity} onChange={(event) => changeSlopeOpacity(Number(event.target.value))} />
                        <p>swisstopo slope classes (10 m terrain). Coverage and tile availability are limited.</p>
                        {slopeError && <p className="touring-layer-status" role="alert">{slopeError}</p>}
                      </div>
                    )}
                  </section>
                  <section className="touring-layer-group"><h3>Lifts &amp; railways</h3></section>
                  <section className="touring-layer-group"><h3>Base map</h3></section>
                  <section className="touring-layer-group">
                    <h3>Display</h3>
                    {layers.map(({ key, label }) => (
                      <div key={key}>
                        <label className="touring-layer-toggle">
                          <span>{label}</span>
                          <input
                            type="checkbox"
                            role="switch"
                            checked={visibility[key]}
                            onChange={(event) => setLayerVisibility(key, event.target.checked)}
                          />
                          <span className="touring-switch" aria-hidden="true" />
                        </label>
                        {key === 'buildings' && visibility.buildings && (
                          <p className="touring-layer-status">3D buildings: {layerConfig.buildings.copyright}</p>
                        )}
                        {(statuses[key].toLowerCase().includes('unavailable') ||
                          (key === 'trees' && visibility.trees && statuses.trees.startsWith('Zoom in'))) && (
                          <p className="touring-layer-status" role="status">{statuses[key]}</p>
                        )}
                      </div>
                    ))}
                    <div className="touring-brightness">
                      <label htmlFor="touring-brightness">Scene brightness: {brightness}%</label>
                      <input id="touring-brightness" className="brightness-slider" type="range" min="100" max="160" step="5" value={brightness} disabled={!ready} onChange={(event) => setSceneBrightness(Number(event.target.value))} />
                      <p>Brightens the entire scene, not the simulated lighting.</p>
                      {brightnessError && <p className="touring-layer-status" role="alert">{brightnessError}</p>}
                    </div>
                  </section>
                </div>
              )}
            </div>
          ))}
        </>
      ) : (
        <button type="button" className="panel-toggle collapsed-toggle" aria-label="Show touring panel" onClick={() => setOpen(true)}>
          <span aria-hidden="true">☰</span>
        </button>
      )}
    </aside>
  )
}
