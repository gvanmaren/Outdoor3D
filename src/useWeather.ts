import { useEffect, useRef, useState, type RefObject } from 'react'
import Graphic from '@arcgis/core/Graphic.js'
import GraphicsLayer from '@arcgis/core/layers/GraphicsLayer.js'
import Point from '@arcgis/core/geometry/Point.js'
import PointSymbol3D from '@arcgis/core/symbols/PointSymbol3D.js'
import IconSymbol3DLayer from '@arcgis/core/symbols/IconSymbol3DLayer.js'
import TextSymbol3DLayer from '@arcgis/core/symbols/TextSymbol3DLayer.js'
import * as reactiveUtils from '@arcgis/core/core/reactiveUtils.js'
import { createForecastSymbol, createWindSockSymbol, forecastGroundElevation, forecastSymbolSize } from './forecastSymbol'
import { PLACES } from './places'
import { fetchForecasts, fetchObservation, fetchStationSkies, fetchStations, stationLabel, stationWeatherIcon, weatherDescription, WEATHER_PLACES_LAYER, WEATHER_STATIONS_LAYER, type Forecast, type Observation, type Station, type StationSky, type WeatherSelection } from './weather'

const FORECAST_INTERVAL = 15 * 60_000
const OBSERVATION_INTERVAL = 10 * 60_000
type Load<T> = { data: T | null; fetchedAt: number; loading: boolean; error: string }

function empty<T>(): Load<T> { return { data: null, fetchedAt: 0, loading: false, error: '' } }
function message(error: unknown): string { return error instanceof Error ? error.message : String(error) }

const icons = {
  sun: '<circle cx="24" cy="24" r="13" fill="#ffcf60" stroke="#674700" stroke-width="2"/>',
  moon: '<path d="M31 8a16 16 0 1 0 10 23A15 15 0 0 1 31 8Z" fill="#e2e8b8" stroke="#687052" stroke-width="2"/>',
  'partly-cloudy-day': '<circle cx="17" cy="16" r="9" fill="#ffcf60" stroke="#674700" stroke-width="2"/><path d="M12 34C4 34 5 23 13 22C15 14 28 14 31 22C40 20 44 33 36 34Z" fill="#eef5fb" stroke="#455d70" stroke-width="2"/>',
  'partly-cloudy-night': '<circle cx="17" cy="16" r="9" fill="#d9e1ed" stroke="#687052" stroke-width="2"/><path d="M12 34C4 34 5 23 13 22C15 14 28 14 31 22C40 20 44 33 36 34Z" fill="#eef5fb" stroke="#455d70" stroke-width="2"/>',
  cloud: '<path d="M10 33C2 33 3 21 11 20C12 10 27 9 31 18C41 16 45 32 36 33Z" fill="#eef5fb" stroke="#455d70" stroke-width="2"/>',
  rain: '<path d="M10 27C2 27 3 16 11 16C13 7 27 7 31 15C40 14 44 26 36 27Z" fill="#cbdbe9" stroke="#455d70" stroke-width="2"/><path d="M14 32l-3 7m13-7-3 7m13-7-3 7" stroke="#39aaf5" stroke-width="3"/>',
  snow: '<path d="M10 27C2 27 3 16 11 16C13 7 27 7 31 15C40 14 44 26 36 27Z" fill="#eef5fb" stroke="#455d70" stroke-width="2"/><path d="M13 34h6m-3-3v6m6-3h6m-3-3v6m6-3h6m-3-3v6" stroke="#72bde8" stroke-width="2"/>',
  storm: '<path d="M10 27C2 27 3 16 11 16C13 7 27 7 31 15C40 14 44 26 36 27Z" fill="#879bad" stroke="#344655" stroke-width="2"/><path d="M25 25l-8 12h7l-2 7 11-14h-7l2-5Z" fill="#ffce54"/>',
  unknown: '<circle cx="24" cy="24" r="17" fill="#536a7c"/><text x="24" y="33" text-anchor="middle" fill="white" font-size="26">?</text>',
  station: '<circle cx="24" cy="24" r="16" fill="#217da8" stroke="white" stroke-width="3"/><path d="M24 13v22M17 33h14M19 18a7 7 0 0 1 10 0M16 14a11 11 0 0 1 16 0" fill="none" stroke="white" stroke-width="2"/>',
} as const

function iconUrl(icon: keyof typeof icons): string {
  return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 48 48">${icons[icon]}</svg>`)}`
}

function symbol(icon: keyof typeof icons, floating: boolean): PointSymbol3D {
  return new PointSymbol3D({
    symbolLayers: [new IconSymbol3DLayer({ resource: { href: iconUrl(icon) }, size: floating ? 32 : 20 })],
    ...(floating ? {
      verticalOffset: { screenLength: 45, minWorldLength: 25, maxWorldLength: 500 },
      callout: { type: 'line' as const, size: 1, color: 'white', border: { color: '#304556' } },
    } : {}),
  })
}

export function useWeather(sceneRef: RefObject<HTMLArcgisSceneElement | null>, ready: boolean, is2D: boolean) {
  const [active, setActive] = useState(false)
  const [showPlaces, setShowPlaces] = useState(false)
  const [showStations, setShowStations] = useState(false)
  const [selection, setSelection] = useState<WeatherSelection>({ kind: 'place', id: PLACES[0].name })
  const [forecasts, setForecasts] = useState<Load<Forecast[]>>(empty)
  const [stations, setStations] = useState<Load<Station[]>>(empty)
  const [stationSkies, setStationSkies] = useState<Load<Record<string, StationSky>>>(empty)
  const [observations, setObservations] = useState<Record<string, Load<Observation>>>({})
  const [clock, setClock] = useState(Date.now)
  const [retry, setRetry] = useState(0)
  const placeLayer = useRef<GraphicsLayer | null>(null)
  const stationLayer = useRef<GraphicsLayer | null>(null)
  const forecastsRef = useRef(forecasts)
  const stationsRef = useRef(stations)
  const stationSkiesRef = useRef(stationSkies)
  const observationsRef = useRef(observations)
  forecastsRef.current = forecasts
  stationsRef.current = stations
  stationSkiesRef.current = stationSkies
  observationsRef.current = observations

  useEffect(() => {
    const timer = setInterval(() => setClock(Date.now()), 60_000)
    const visible = () => setClock(Date.now())
    document.addEventListener('visibilitychange', visible)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', visible) }
  }, [])

  useEffect(() => {
    if ((!active && !showPlaces) || document.hidden ||
        (forecastsRef.current.data?.length === PLACES.length && Date.now() - forecastsRef.current.fetchedAt < FORECAST_INTERVAL)) return
    const controller = new AbortController()
    setForecasts(current => ({ ...current, loading: true, error: '' }))
    void fetchForecasts(controller.signal).then(data => {
      if (!controller.signal.aborted) setForecasts({ data, fetchedAt: Date.now(), loading: false, error: '' })
    }).catch(error => {
      if (!controller.signal.aborted) setForecasts(current => ({ ...current, loading: false, error: message(error) }))
    })
    return () => controller.abort()
  }, [active, showPlaces, clock, retry])

  useEffect(() => {
    if ((!showStations && !(active && selection.kind === 'station')) || document.hidden || stationsRef.current.data) return
    const controller = new AbortController()
    setStations(current => ({ ...current, loading: true, error: '' }))
    void fetchStations(controller.signal).then(data => {
      if (!controller.signal.aborted) setStations({ data, fetchedAt: Date.now(), loading: false, error: '' })
    }).catch(error => {
      if (!controller.signal.aborted) setStations(current => ({ ...current, loading: false, error: message(error) }))
    })
    return () => controller.abort()
  }, [active, showStations, selection.kind, clock, retry])

  useEffect(() => {
    if (!showStations || !stations.data?.length || document.hidden ||
        Date.now() - stationSkiesRef.current.fetchedAt < FORECAST_INTERVAL) return
    const controller = new AbortController()
    setStationSkies(current => ({ ...current, loading: true, error: '' }))
    void fetchStationSkies(stations.data, controller.signal).then(data => {
      if (!controller.signal.aborted) setStationSkies({ data, fetchedAt: Date.now(), loading: false, error: '' })
    }).catch(error => {
      if (!controller.signal.aborted) setStationSkies(current => ({ ...current, loading: false, error: message(error) }))
    })
    return () => controller.abort()
  }, [showStations, stations.data, clock, retry])

  useEffect(() => {
    if (!showStations || !stations.data || document.hidden) return
    const controller = new AbortController()
    for (const station of stations.data) {
      const existing = observationsRef.current[station.id]
      if (Date.now() - (existing?.fetchedAt ?? 0) < OBSERVATION_INTERVAL) continue
      setObservations(current => ({
        ...current,
        [station.id]: { ...(current[station.id] ?? empty()), loading: true, error: '' },
      }))
      void fetchObservation(station.id, controller.signal).then(data => {
        if (!controller.signal.aborted) setObservations(current => ({
          ...current,
          [station.id]: { data, fetchedAt: Date.now(), loading: false, error: '' },
        }))
      }).catch(error => {
        if (!controller.signal.aborted) setObservations(current => ({
          ...current,
          [station.id]: { ...(current[station.id] ?? empty()), loading: false, error: message(error) },
        }))
      })
    }
    return () => controller.abort()
  }, [showStations, stations.data, clock, retry])

  useEffect(() => {
    if (!active || selection.kind !== 'station' || document.hidden) return
    const id = selection.id
    if (Date.now() - (observationsRef.current[id]?.fetchedAt ?? 0) < OBSERVATION_INTERVAL) return
    const controller = new AbortController()
    setObservations(current => ({ ...current, [id]: { ...(current[id] ?? empty()), loading: true, error: '' } }))
    void fetchObservation(id, controller.signal).then(data => {
      if (!controller.signal.aborted) setObservations(current => ({ ...current, [id]: { data, fetchedAt: Date.now(), loading: false, error: '' } }))
    }).catch(error => {
      if (!controller.signal.aborted) setObservations(current => ({
        ...current, [id]: { ...(current[id] ?? empty()), loading: false, error: message(error) },
      }))
    })
    return () => controller.abort()
  }, [active, selection, clock, retry])

  useEffect(() => {
    const scene = sceneRef.current
    if (!ready || !scene?.map) return
    const places = new GraphicsLayer({ id: WEATHER_PLACES_LAYER, title: 'Weather forecasts', elevationInfo: { mode: 'relative-to-ground' } })
    const markers = new GraphicsLayer({ id: WEATHER_STATIONS_LAYER, title: 'Weather stations', elevationInfo: { mode: 'relative-to-ground' } })
    placeLayer.current = places
    stationLayer.current = markers
    const map = scene.map
    map.addMany([places, markers])
    return () => {
      map.removeMany([places, markers])
      places.destroy(); markers.destroy()
      placeLayer.current = null; stationLayer.current = null
    }
  }, [ready, sceneRef])

  useEffect(() => {
    const layer = placeLayer.current
    const scene = sceneRef.current
    if (!layer || !scene?.view) return
    layer.visible = showPlaces
    layer.removeAll()
    const data = forecasts.data
    if (!showPlaces || !data || data.length !== PLACES.length) return
    const models: { model: NonNullable<ReturnType<typeof createForecastSymbol>>; graphic: Graphic; place: typeof PLACES[number]; point: Point; size: number }[] = []
    layer.addMany(PLACES.map((place, index) => {
      const forecast = data[index]
      const model = is2D ? null : createForecastSymbol(forecast)
      const point = new Point({ longitude: place.longitude, latitude: place.latitude, z: 0 })
      const graphic = new Graphic({
        geometry: point,
        symbol: model?.symbol ?? symbol(weatherDescription(forecast.code, forecast.isDay).icon, true),
        attributes: { weatherKind: 'place', weatherId: place.name },
      })
      if (model) models.push({ model, graphic, place, point, size: 100 })
      return graphic
    }))
    if (!models.length) return
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
    let frame: number | undefined
    let lastFrame = -Infinity
    let seconds = 0
    const update = (animatedOnly = false) => {
      for (const { model, graphic, size } of models) {
        if (!animatedOnly || model.animated) graphic.symbol = model.update(seconds, size)
      }
    }
    const resize = () => {
      const view = scene.view
      const position = view.camera.position
      const latitude = position.latitude
      const longitude = position.longitude
      const sampler = view.groundView?.elevationSampler
      for (const entry of models) {
        const elevation = forecastGroundElevation(entry.point, sampler?.extent ? sampler : null)
        const camera = latitude != null && longitude != null && Number.isFinite(latitude) && Number.isFinite(longitude) && typeof position.z === 'number' && Number.isFinite(position.z)
          ? { latitude, longitude, z: position.z } : null
        entry.size = forecastSymbolSize(view.scale, camera,
          entry.place, elevation, view.camera.fov, Math.hypot(view.width, view.height))
      }
      update()
    }
    const tick = (time: number) => {
      frame = undefined
      if (time - lastFrame >= 1000 / 15) {
        seconds = time / 1000
        lastFrame = time
        update(true)
      }
      schedule()
    }
    function schedule() {
      const animate = !document.hidden && !reducedMotion.matches && models.some(({ model }) => model.animated)
      if (animate && frame === undefined) frame = requestAnimationFrame(tick)
      else if (!animate && frame !== undefined) {
        cancelAnimationFrame(frame)
        frame = undefined
      }
    }
    const cameraWatch = reactiveUtils.watch(() => [
      scene.view.scale, scene.view.camera.position.longitude, scene.view.camera.position.latitude,
      scene.view.camera.position.z, scene.view.camera.fov, scene.view.width, scene.view.height,
    ], resize, { initial: true })
    let samplerChange: { remove(): void } | undefined
    const samplerWatch = reactiveUtils.watch(() => scene.view.groundView?.elevationSampler, sampler => {
      samplerChange?.remove()
      samplerChange = sampler?.on('changed', resize)
      resize()
    }, { initial: true })
    document.addEventListener('visibilitychange', schedule)
    reducedMotion.addEventListener('change', schedule)
    schedule()
    return () => {
      if (frame !== undefined) cancelAnimationFrame(frame)
      cameraWatch.remove()
      samplerWatch.remove()
      samplerChange?.remove()
      document.removeEventListener('visibilitychange', schedule)
      reducedMotion.removeEventListener('change', schedule)
    }
  }, [ready, showPlaces, forecasts.data, is2D, sceneRef])

  useEffect(() => {
    const layer = stationLayer.current
    const scene = sceneRef.current
    if (!layer || !scene?.view) return
    layer.visible = showStations
    layer.removeAll()
    if (!stations.data) return
    const models: { model: NonNullable<ReturnType<typeof createForecastSymbol>>; graphic: Graphic; station: Station; point: Point; size: number }[] = []
    const windsocks: { model: NonNullable<ReturnType<typeof createWindSockSymbol>>; graphic: Graphic; station: Station; point: Point }[] = []
    layer.addMany(stations.data.flatMap(station => {
      const observation = observations[station.id]?.data ?? null
      const sky = stationSkies.data?.[station.id] ?? null
      const icon = stationWeatherIcon(observation, sky)
      const forecast: Forecast = {
        time: observation?.time ?? clock,
        temperature: observation?.temperature ?? null,
        wind: observation?.wind ?? null,
        code: null,
        isDay: sky?.isDay ?? null,
        hours: [],
        days: [],
      }
      const model = is2D ? null : createForecastSymbol(forecast, icon, false)
      const point = new Point({ longitude: station.longitude, latitude: station.latitude, z: 0 })
      const graphic = new Graphic({
        geometry: point,
        symbol: model?.symbol ?? symbol(icon === 'unknown' ? 'station' : icon, false),
        attributes: { weatherKind: 'station', weatherId: station.id },
      })
      if (model) models.push({ model, graphic, station, point, size: 100 })
      const graphics = [graphic]
      const wind = observation?.wind
      if (wind != null && Number.isFinite(wind) && wind >= 0) {
        const windsock = is2D ? null : createWindSockSymbol(wind, observation?.windDirection ?? null)
        if (windsock) {
          const windGraphic = new Graphic({
            geometry: point, symbol: windsock.symbol,
            attributes: { weatherKind: 'station', weatherId: station.id },
          })
          windsocks.push({ model: windsock, graphic: windGraphic, station, point })
          graphics.push(windGraphic)
        }
      }
      graphics.push(new Graphic({
        geometry: point,
        symbol: new PointSymbol3D({
          symbolLayers: [new TextSymbol3DLayer({
            text: stationLabel(station.name, observation),
            size: 11,
            material: { color: 'white' },
            halo: { color: '#304556', size: 1.5 },
            background: { color: [12, 23, 33, 0.75] },
          })],
          verticalOffset: { screenLength: 105, minWorldLength: 25, maxWorldLength: 4000 },
        }),
        attributes: { weatherKind: 'station', weatherId: station.id },
      }))
      return graphics
    }))
    if (!models.length && !windsocks.length) return
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
    let frame: number | undefined
    let seconds = 0
    let lastFrame = -Infinity
    const update = (animatedOnly = false) => {
      for (const { model, graphic, size } of models) {
        if (!animatedOnly || model.animated) graphic.symbol = model.update(seconds, size)
      }
    }
    const resize = () => {
      const view = scene.view
      const position = view.camera.position
      const sampler = view.groundView?.elevationSampler
      for (const entry of models) {
        const elevation = forecastGroundElevation(entry.point, sampler?.extent ? sampler : null)
        const camera = typeof position.latitude === 'number' && Number.isFinite(position.latitude) &&
          typeof position.longitude === 'number' && Number.isFinite(position.longitude) &&
          typeof position.z === 'number' && Number.isFinite(position.z)
          ? { latitude: position.latitude, longitude: position.longitude, z: position.z } : null
        entry.size = forecastSymbolSize(view.scale, camera, entry.station, elevation, view.camera.fov,
          Math.hypot(view.width, view.height))
      }
      for (const entry of windsocks) {
        const elevation = forecastGroundElevation(entry.point, sampler?.extent ? sampler : null)
        const camera = typeof position.latitude === 'number' && Number.isFinite(position.latitude) &&
          typeof position.longitude === 'number' && Number.isFinite(position.longitude) &&
          typeof position.z === 'number' && Number.isFinite(position.z)
          ? { latitude: position.latitude, longitude: position.longitude, z: position.z } : null
        const size = forecastSymbolSize(view.scale, camera, entry.station, elevation, view.camera.fov,
          Math.hypot(view.width, view.height))
        entry.graphic.symbol = entry.model.update(size)
      }
      update()
    }
    const tick = (time: number) => {
      frame = undefined
      if (time - lastFrame >= 1000 / 15) {
        seconds = time / 1000
        lastFrame = time
        update(true)
      }
      schedule()
    }
    function schedule() {
      const animate = !document.hidden && !reducedMotion.matches && models.some(({ model }) => model.animated)
      if (animate && frame === undefined) frame = requestAnimationFrame(tick)
      else if (!animate && frame !== undefined) {
        cancelAnimationFrame(frame)
        frame = undefined
      }
    }
    const cameraWatch = reactiveUtils.watch(() => [
      scene.view.scale, scene.view.camera.position.longitude, scene.view.camera.position.latitude,
      scene.view.camera.position.z, scene.view.camera.fov, scene.view.width, scene.view.height,
    ], resize, { initial: true })
    document.addEventListener('visibilitychange', schedule)
    reducedMotion.addEventListener('change', schedule)
    schedule()
    return () => {
      if (frame !== undefined) cancelAnimationFrame(frame)
      cameraWatch.remove()
      document.removeEventListener('visibilitychange', schedule)
      reducedMotion.removeEventListener('change', schedule)
    }
  }, [ready, showStations, stations.data, stationSkies.data, observations, is2D, clock, sceneRef])

  return { active, setActive, showPlaces, setShowPlaces, showStations, setShowStations, selection, setSelection,
    forecasts: forecasts.data && forecasts.data.length !== PLACES.length ? { ...forecasts, data: null } : forecasts,
    stations, stationSkies, observationErrors: (stations.data ?? []).filter(station => observations[station.id]?.error).length,
    observation: selection.kind === 'station' ? observations[selection.id] ?? empty<Observation>() : empty<Observation>(),
    clock, retry: () => setRetry(value => value + 1) }
}

export type WeatherState = ReturnType<typeof useWeather>
