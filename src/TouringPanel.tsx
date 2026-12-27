import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { layerConfig } from './layerConfig'
import { LIFT_FILTERS, type LiftFilter } from './lifts'
import { PLACES } from './places'
import type { LayerKey } from './useScene'
import { WeatherPanel } from './WeatherPanel'
import type { WeatherState } from './useWeather'

const tabs = ['Places', 'Routes', 'Snow', 'Weather', 'Layers'] as const
type Tab = typeof tabs[number]
const slopeClasses = [
  { label: '30–35°', color: '#f2e50a' },
  { label: '35–40°', color: '#f46f24' },
  { label: '40–45°', color: '#de055b' },
  { label: '45–50°', color: '#c889bb' },
  { label: '> 50°', color: '#4b4b4b' },
]

export function TouringPanel({
  initialOpen,
  onOpenChange,
  layers,
  visibility,
  statuses,
  setLayerVisibility,
  slopeVisible,
  slopeOpacity,
  slopeError,
  setSlopeVisibility,
  changeSlopeOpacity,
  liftsVisible,
  liftFilters,
  liftError,
  setLiftsVisibility,
  setLiftFilterVisibility,
  ready,
  is2D,
  diagnosticMessages,
  developerOpen,
  onDeveloperToggle,
  goToPlace,
  navigationError,
  weather,
  weatherSelectionRevision,
}: {
  initialOpen: boolean
  onOpenChange: (open: boolean) => void
  layers: { key: LayerKey; label: string }[]
  visibility: Record<LayerKey, boolean>
  statuses: Record<LayerKey | 'scene', string>
  setLayerVisibility: (key: LayerKey, visible: boolean) => void
  slopeVisible: boolean
  slopeOpacity: number
  slopeError: string
  setSlopeVisibility: (visible: boolean) => void
  changeSlopeOpacity: (value: number) => void
  liftsVisible: boolean
  liftFilters: Record<LiftFilter, boolean>
  liftError: string
  setLiftsVisibility: (visible: boolean) => void
  setLiftFilterVisibility: (filter: LiftFilter, visible: boolean) => void
  ready: boolean
  is2D: boolean
  diagnosticMessages: boolean
  developerOpen: boolean
  onDeveloperToggle: (open: boolean) => void
  goToPlace: (place: typeof PLACES[number]) => Promise<void>
  navigationError: string
  weather: WeatherState
  weatherSelectionRevision: number
}) {
  const [open, setOpen] = useState(initialOpen)
  useEffect(() => { onOpenChange(open) }, [open, onOpenChange])
  const [tab, setTab] = useState<Tab>('Routes')
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([])
  useEffect(() => { weather.setActive(open && tab === 'Weather') }, [open, tab, weather.setActive])
  useEffect(() => {
    if (weatherSelectionRevision > 0) { setOpen(true); setTab('Weather') }
  }, [weatherSelectionRevision])

  function renderLayer({ key, label }: typeof layers[number]) {
    return (
      <div key={key}>
        <label className="touring-layer-toggle">
          <span>{label}</span>
          <input
            type="checkbox"
            role="switch"
            checked={visibility[key]}
            disabled={!ready || (is2D && (key === 'buildings' || key === 'trees'))}
            onChange={(event) => setLayerVisibility(key, event.target.checked)}
          />
          <span className="touring-switch" aria-hidden="true" />
        </label>
        {key === 'buildings' && visibility.buildings && (
          <p className="touring-layer-status">3D buildings: {layerConfig.buildings.copyright}</p>
        )}
        {(statuses[key].toLowerCase().includes('unavailable') ||
          (diagnosticMessages && key === 'trees' && visibility.trees && statuses.trees.startsWith('Zoom in'))) && (
          <p className="touring-layer-status" role="status">{statuses[key]}</p>
        )}
        {key === 'terrain' && !visibility.terrain && (
          <p className="touring-layer-status">Terrain is flat; surface elevation is unavailable. Buildings and trees may appear above the ground.</p>
        )}
      </div>
    )
  }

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
    <aside className={`touring-panel${open ? '' : ' is-collapsed'}${developerOpen ? ' is-development-open' : ''}`} aria-label="Touring panel">
      {open ? (
        <>
          <header className="touring-header">
            <div className="touring-brand">
              <span className="touring-brand-subtitle">Jungfrau Region · Ski touring</span>
            </div>
            <button type="button" className="panel-toggle" aria-label="Hide touring panel" aria-expanded={open} onClick={() => setOpen(false)}>×</button>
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
              {item === 'Places' && (
                <section className="panel-content" aria-labelledby="places-heading">
                  <h2 id="places-heading">Explore the region</h2>
                  <p>Choose a place to fly there. Use the map controls to zoom or return home.</p>
                  <div className="places">
                    {PLACES.map((place) => (
                      <button key={place.name} type="button" disabled={!ready} onClick={() => void goToPlace(place)}>
                        {place.name}<span aria-hidden="true">→</span>
                      </button>
                    ))}
                  </div>
                  {navigationError && <p className="warning" role="alert">{navigationError}</p>}
                  {!ready && (diagnosticMessages || statuses.scene.toLowerCase().includes('unavailable')) && <p role="status">{statuses.scene}</p>}
                </section>
              )}
              {item === 'Weather' && <WeatherPanel weather={weather} selectionRevision={weatherSelectionRevision} onShowStationsChange={visible => {
                weather.setShowStations(visible)
                setLayerVisibility('placeNames', !visible)
              }} />}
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
                  <section className="touring-layer-group">
                    <h3>Lifts &amp; railways</h3>
                    <label className="touring-layer-toggle">
                      <span>Show lifts &amp; railways</span>
                      <input type="checkbox" role="switch" checked={liftsVisible} disabled={!ready} onChange={event => setLiftsVisibility(event.target.checked)} />
                      <span className="touring-switch" aria-hidden="true" />
                    </label>
                    {liftsVisible && <>
                      {LIFT_FILTERS.map(filter => (
                        <label className="touring-layer-toggle" key={filter.id}>
                          <span><span className="lift-color" style={{ backgroundColor: filter.color }} aria-hidden="true" />{filter.label}</span>
                          <input type="checkbox" role="switch" checked={liftFilters[filter.id]} disabled={!ready} onChange={event => setLiftFilterVisibility(filter.id, event.target.checked)} />
                          <span className="touring-switch" aria-hidden="true" />
                        </label>
                      ))}
                      <div className="lift-status-legend" aria-label="Live lift operating status legend">
                        <span><span className="lift-color" style={{ backgroundColor: '#32d583' }} aria-hidden="true" />Open</span>
                        <span><span className="lift-color" style={{ backgroundColor: '#f04438' }} aria-hidden="true" />Closed</span>
                        <span><span className="lift-color" style={{ backgroundColor: '#9aa4ae' }} aria-hidden="true" />Unknown</span>
                      </div>
                      <p className="touring-layer-status">© swisstopo swissTLM3D; © OpenStreetMap contributors (ODbL). Geometry snapshot. Live status and hours: Jungfrau official API, with LiftRadar fallback.</p>
                      {liftError && <p className="touring-layer-status" role={liftError.startsWith('Live lift status') ? 'status' : 'alert'}>{liftError}</p>}
                    </>}
                  </section>
                  <section className="touring-layer-group">
                    <h3>Base map</h3>
                    {layers.filter(({ key }) => key === 'terrain' || key === 'imagery' || key === 'fade').map(renderLayer)}
                  </section>
                  <section className="touring-layer-group">
                    <h3>Display</h3>
                    {layers.filter(({ key }) => key !== 'terrain' && key !== 'imagery' && key !== 'fade').map(renderLayer)}
                  </section>
                </div>
              )}
            </div>
          ))}
        </>
      ) : (
        <div className="touring-collapsed-controls">
          <button
            type="button"
            className="panel-toggle collapsed-toggle"
            aria-label="Show touring panel"
            aria-expanded={open}
            onClick={() => {
              onDeveloperToggle(false)
              setOpen(true)
            }}
          >
            <span aria-hidden="true">☰</span>
          </button>
          <button
            type="button"
            className="touring-developer-toggle"
            aria-label={developerOpen ? 'Hide development tools' : 'Show development tools'}
            aria-expanded={developerOpen}
            aria-controls="development-content"
            onClick={() => onDeveloperToggle(!developerOpen)}
          >
            <span aria-hidden="true">⚙</span>
          </button>
        </div>
      )}
    </aside>
  )
}
