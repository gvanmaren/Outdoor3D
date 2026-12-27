import { useEffect, useRef } from 'react'
import { forecastStatusUrl, PLACES } from './places'
import { weatherDescription } from './weather'
import type { WeatherState } from './useWeather'

const dateTime = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Zurich', dateStyle: 'medium', timeStyle: 'short' })
const hour = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Zurich', weekday: 'short', hour: '2-digit', minute: '2-digit' })
const day = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' })

function value(number: number | null | undefined, unit: string): string {
  return number == null ? '—' : `${number} ${unit}`
}

export function WeatherPanel({ weather, selectionRevision, onShowStationsChange }: {
  weather: WeatherState
  selectionRevision: number
  onShowStationsChange: (visible: boolean) => void
}) {
  const { forecasts, stations, observation, selection, clock } = weather
  const detailsHeading = useRef<HTMLHeadingElement>(null)
  const handledRevision = useRef(0)
  useEffect(() => {
    if (!weather.active || selectionRevision <= handledRevision.current) return
    const heading = detailsHeading.current
    if (!heading) return
    heading.scrollIntoView({ block: 'start' })
    heading.focus({ preventScroll: true })
    handledRevision.current = selectionRevision
  }, [weather.active, selection, selectionRevision])
  const index = PLACES.findIndex(place => place.name === selection.id)
  const forecast = selection.kind === 'place' && index >= 0 ? forecasts.data?.[index] : undefined
  const station = selection.kind === 'station' ? stations.data?.find(item => item.id === selection.id) : undefined
  const statusUrl = selection.kind === 'place' ? forecastStatusUrl(selection.id) : null
  return (
    <section className="panel-content weather-panel" aria-labelledby="weather-heading">
      <h2 id="weather-heading">Weather</h2>
      <label className="touring-layer-toggle">
        <span>Show forecast symbols</span>
        <input type="checkbox" role="switch" checked={weather.showPlaces} onChange={event => weather.setShowPlaces(event.target.checked)} />
        <span className="touring-switch" aria-hidden="true" />
      </label>
      <label className="touring-layer-toggle">
        <span>Show weather stations</span>
        <input type="checkbox" role="switch" checked={weather.showStations} onChange={event => onShowStationsChange(event.target.checked)} />
        <span className="touring-switch" aria-hidden="true" />
      </label>
      {forecasts.loading && <p role="status">Updating forecast…</p>}
      {forecasts.error && <p className="warning" role="alert">Forecast unavailable: {forecasts.error} <button type="button" onClick={weather.retry}>Retry</button></p>}
      {forecasts.data && (clock - forecasts.fetchedAt > 30 * 60_000 || forecasts.data.some(item => clock - item.time > 60 * 60_000)) &&
        <p className="warning">Forecast data and symbols may be stale.</p>}
      <label className="weather-select-label" htmlFor="weather-location">Forecast location</label>
      <select id="weather-location" value={selection.kind === 'place' ? selection.id : ''} onChange={event => {
        if (event.target.value) weather.setSelection({ kind: 'place', id: event.target.value })
      }}>
        <option value="" disabled>Choose a place</option>
        {PLACES.map(place => <option key={place.name} value={place.name}>{place.name}</option>)}
      </select>
      {(weather.showStations || selection.kind === 'station') && <>
        <label className="weather-select-label" htmlFor="weather-station">Weather station</label>
        <select id="weather-station" value={selection.kind === 'station' ? selection.id : ''} onChange={event => {
          if (event.target.value) weather.setSelection({ kind: 'station', id: event.target.value })
        }}>
          <option value="" disabled>Choose a station</option>
          {[...(stations.data ?? [])].sort((a, b) => a.name.localeCompare(b.name)).map(item =>
            <option key={item.id} value={item.id}>{item.name} ({item.id})</option>)}
        </select>
      </>}
      {stations.loading && <p role="status">Loading weather stations…</p>}
      {stations.error && <p className="warning" role="alert">Stations unavailable: {stations.error} <button type="button" onClick={weather.retry}>Retry</button></p>}
      {weather.showStations && stations.data?.length === 0 && <p role="status">No nearby weather stations are available.</p>}
      {weather.showStations && weather.observationErrors > 0 && <p className="warning" role="alert">Observations unavailable for {weather.observationErrors} station(s). <button type="button" onClick={weather.retry}>Retry</button></p>}
      {weather.showStations && weather.stationSkies.error && <p className="warning" role="alert">Station cloud forecast unavailable: {weather.stationSkies.error} <button type="button" onClick={weather.retry}>Retry</button></p>}
      {weather.showStations && weather.stationSkies.data && Object.values(weather.stationSkies.data).some(sky => sky.cloudCover === null || (sky.cloudCover < 80 && sky.isDay === null)) &&
        <p className="warning">Cloud cover or day/night data is unavailable for one or more stations.</p>}
      {weather.showStations && weather.stationSkies.data && (clock - weather.stationSkies.fetchedAt > 30 * 60_000 || Object.values(weather.stationSkies.data).some(sky => clock - sky.time > 60 * 60_000)) &&
        <p className="warning">Station cloud forecasts may be stale.</p>}
      {selection.kind === 'place' && <>
        <h3 ref={detailsHeading} tabIndex={-1}>{selection.id}: modelled conditions</h3>
        {statusUrl && <p><a href={statusUrl} target="_blank" rel="noreferrer">View {selection.id} on status.live (opens a new tab)</a></p>}
        {forecast && <>
          <p>{weatherDescription(forecast.code).label} · {value(forecast.temperature, '°C')} · wind {value(forecast.wind, 'km/h')}</p>
          <p>Valid {dateTime.format(forecast.time)} · retrieved {dateTime.format(forecasts.fetchedAt)} (Europe/Zurich)</p>
          <h3>Next hours</h3>
          <ul className="weather-hours">
            {forecast.hours.filter(item => item.time >= clock).slice(0, 8).map(item =>
              <li key={item.time}><span>{hour.format(item.time)}</span><span>{weatherDescription(item.code).label}</span>
                <span>{value(item.temperature, '°C')} · precipitation probability {value(item.precipitation, '%')} · wind {value(item.wind, 'km/h')}</span></li>)}
          </ul>
          <h3>10-day forecast</h3>
          <p>Daily model estimates for this location. Forecast uncertainty increases further ahead; snowfall is not snow depth.</p>
          <ul className="weather-days">
            {forecast.days.map(item =>
              <li key={item.date}>
                <strong>{day.format(item.date)}</strong>
                <span>{weatherDescription(item.code).label} · High {value(item.temperatureMax, '°C')} / low {value(item.temperatureMin, '°C')}</span>
                <span>Precipitation {value(item.precipitation, 'mm')} · max hourly chance {value(item.precipitationProbability, '%')} · snowfall {value(item.snowfall, 'cm')}</span>
                <span>Max wind {value(item.wind, 'km/h')}</span>
              </li>)}
          </ul>
        </>}
      </>}
      {selection.kind === 'station' && <>
        <h3 ref={detailsHeading} tabIndex={-1}>{station?.name ?? selection.id}: station observation</h3>
        {station && <p>Station {station.id} · elevation {value(station.elevation, 'm')}</p>}
        {weather.stationSkies.data?.[selection.id] && <p>Modelled cloud cover {value(weather.stationSkies.data[selection.id].cloudCover, '%')} · valid {dateTime.format(weather.stationSkies.data[selection.id].time)} (Europe/Zurich)</p>}
        {observation.loading && <p role="status">Updating station observations…</p>}
        {observation.error && <p className="warning" role="alert">Observations unavailable: {observation.error} <button type="button" onClick={weather.retry}>Retry</button></p>}
        {observation.data && <>
          {(clock - observation.data.time > 30 * 60_000 || clock - observation.fetchedAt > 20 * 60_000) && <p className="warning">Station observations may be stale.</p>}
          <p>Temperature {value(observation.data.temperature, '°C')} · wind {value(observation.data.wind, 'km/h')} · from {value(observation.data.windDirection, '°')} · gust {value(observation.data.gust, 'km/h')}</p>
          <p>Precipitation over 10 minutes: {value(observation.data.precipitation, 'mm')}</p>
          <p>Observed {dateTime.format(observation.data.time)} · retrieved {dateTime.format(observation.fetchedAt)} (Europe/Zurich)</p>
        </>}
      </>}
      <p>Weather data by <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo.com</a> · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>. Source: <a href="https://www.meteoswiss.admin.ch/" target="_blank" rel="noreferrer">MeteoSwiss</a>.</p>
      <p>Experimental only: not for route planning, avalanche or safety decisions.</p>
      <p>Point forecasts and station measurements. Conditions can vary sharply in the mountains.</p>
      <p>Select the Schilthorn or First symbol to see modelled conditions and a link to its status.live resort page. Forecasts are not station measurements.</p>
      <p>Station symbols use measured precipitation and wind. When precipitation is zero or missing, sky conditions use modelled Open-Meteo cloud cover: below 20% clear, 20% to less than 80% partly cloudy, and 80% or more cloudy. Cloud cover is not a station measurement.</p>
      <p>Station labels show the location and wind. In 3D, windsocks point downwind; the label shows the direction the wind comes from. If direction is missing or wind is calm, no windsock is drawn. In 2D, wind is shown as a label.</p>
      <p>3D forecast symbols show localized rain, snow and wind animation and adjust size with camera distance. Wind streaks indicate speed, not direction. Animation pauses for reduced motion; 2D uses flat icons. These are illustrative point forecasts, not the extent of a weather system.</p>
    </section>
  )
}
