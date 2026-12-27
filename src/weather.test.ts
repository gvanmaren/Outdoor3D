import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { fetchForecasts, fetchStationSkies, parseForecasts, parseObservation, parseStations, stationLabel, stationWeatherIcon, stationsNearJungfrau, weatherDescription, type Station } from './weather'
import { forecastStatusUrl, PLACES } from './places'
import { createForecastSymbol, createWindSockSymbol, forecastGroundElevation, forecastSymbolSize } from './forecastSymbol'
import ObjectSymbol3DLayer from '@arcgis/core/symbols/ObjectSymbol3DLayer.js'
import Point from '@arcgis/core/geometry/Point.js'

function forecastResponse() {
  return {
    utc_offset_seconds: 3600,
    current: { time: 1735689600, temperature_2m: null, weather_code: 71, wind_speed_10m: 3, is_day: 0 },
    hourly: { time: [1735693200], temperature_2m: [-2], precipitation_probability: [null], wind_speed_10m: [5], weather_code: [71] },
    daily: {
      time: [1743289200, 1743375600], weather_code: [71, 3], temperature_2m_max: [1, null], temperature_2m_min: [-5, -4],
      precipitation_probability_max: [80, null], precipitation_sum: [4, 0], snowfall_sum: [2.8, null], wind_speed_10m_max: [30, 20],
    },
  }
}

test('parses model data with UTC timestamps and preserves missing measurements', () => {
  const result = parseForecasts(forecastResponse(), 1)
  assert.equal(result[0].time, Date.parse('2025-01-01T00:00:00Z'))
  assert.equal(result[0].temperature, null)
  assert.equal(result[0].isDay, false)
  assert.equal(result[0].hours[0].precipitation, null)
  assert.equal(result[0].hours[0].time, Date.parse('2025-01-01T01:00:00Z'))
  assert.deepEqual(result[0].days[0], {
    date: Date.parse('2025-03-30T00:00:00Z'), code: 71, temperatureMax: 1, temperatureMin: -5,
    precipitationProbability: 80, precipitation: 4, snowfall: 2.8, wind: 30,
  })
  assert.equal(new Date(result[0].days[1].date).toISOString(), '2025-03-31T00:00:00.000Z')
  assert.equal(result[0].days[1].snowfall, null)
  assert.throws(() => parseForecasts([], 1), /locations are incomplete/)
  const incompleteHourly = forecastResponse()
  incompleteHourly.hourly.temperature_2m = []
  assert.throws(() => parseForecasts(incompleteHourly, 1), /hourly values are incomplete/)
  const incompleteDaily = forecastResponse()
  incompleteDaily.daily.snowfall_sum = []
  assert.throws(() => parseForecasts(incompleteDaily, 1), /daily values are incomplete/)
})

test('requests ten days of daily forecasts for all locations', async () => {
  const originalFetch = globalThis.fetch
  let url: URL | undefined
  try {
    globalThis.fetch = async input => {
      url = new URL(String(input))
      return new Response(JSON.stringify(PLACES.map(() => forecastResponse())), { status: 200 })
    }
    const result = await fetchForecasts(new AbortController().signal)
    assert.equal(result.length, PLACES.length)
    const schilthorn = PLACES.findIndex(place => place.name === 'Schilthorn')
    assert.ok(schilthorn >= 0)
    assert.equal(url?.searchParams.get('latitude')?.split(',')[schilthorn], '46.557282')
    assert.equal(url?.searchParams.get('longitude')?.split(',')[schilthorn], '7.834915')
    assert.equal(url?.searchParams.get('forecast_days'), '10')
    assert.match(url?.searchParams.get('daily') ?? '', /snowfall_sum/)
    assert.equal(url?.searchParams.get('timezone'), 'Europe/Zurich')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('only Schilthorn and First forecast locations link to their resort pages', () => {
  assert.equal(forecastStatusUrl('Schilthorn'), 'https://status.live/ski/muerren-schilthorn')
  assert.equal(forecastStatusUrl('First'), 'https://status.live/ski/grindelwald-first')
  assert.equal(forecastStatusUrl('Mürren'), null)
  assert.equal(forecastStatusUrl('__proto__'), null)
})

test('station CSV preserves quoted names and does not fabricate missing coordinates', () => {
  const csv = [
    'station_abbr;station_name;station_coordinates_wgs84_lat;station_coordinates_wgs84_lon;station_height_masl',
    'ABC;"Mountain; north";46.5;8.2;2500',
    'DEF;No coordinates;;8.2;',
  ].join('\n')
  assert.deepEqual(parseStations(csv), [{ id: 'ABC', name: 'Mountain; north', latitude: 46.5, longitude: 8.2, elevation: 2500 }])
})

test('limits stations to the five closest locations around Jungfrau', () => {
  const summit = PLACES.find(place => place.name === 'Jungfrau')!
  const station = (id: string, metres: number): Station => ({
    id, name: id, latitude: summit.latitude + metres / 6371008.8 * 180 / Math.PI,
    longitude: summit.longitude, elevation: null,
  })
  const locations = [station('FAR5', 50_000), station('NEAR1', 2_000), station('FAR6', 60_000),
    station('NEAR3', 16_000), station('NEAR2', 10_000), station('NEAR4', 20_000), station('NEAR5', 24_000)]
  assert.deepEqual(stationsNearJungfrau(locations).map(item => item.id),
    ['NEAR1', 'NEAR2', 'NEAR3', 'NEAR4', 'NEAR5'])
})

test('selects latest station observation by UTC time without treating missing fields as zero', () => {
  const csv = [
    'station_abbr;reference_timestamp;tre200s0;rre150z0;fu3010z0;fu3010z1;dkl010z0',
    'ABC;27.12.2026 10:10;0.1;0;6.5;;270',
    'ABC;27.12.2026 09:50;1;2;3;4;90',
    'OTHER;27.12.2026 10:20;9;9;9;9;180',
  ].join('\n')
  assert.deepEqual(parseObservation(csv, 'ABC'), {
    time: Date.parse('2026-12-27T10:10:00Z'), temperature: 0.1, precipitation: 0, wind: 6.5, windDirection: 270, gust: null,
  })
  assert.equal(parseObservation(csv.replace(';;270', ';;'), 'ABC').windDirection, null)
  assert.throws(() => parseObservation(csv, 'MISSING'), /No current station observations/)
  assert.throws(() => parseObservation('station_abbr\nABC', 'ABC'), /missing required columns/)
})

test('requests and associates current cloud cover with each station', async () => {
  const stations: Station[] = [
    { id: 'A', name: 'A', latitude: 46.5, longitude: 7.9, elevation: 3000 },
    { id: 'B', name: 'B', latitude: 46.6, longitude: 8, elevation: null },
  ]
  const originalFetch = globalThis.fetch
  let url: URL | undefined
  try {
    globalThis.fetch = async input => {
      url = new URL(String(input))
      return new Response(JSON.stringify([
        { current: { time: 1735689600, cloud_cover: 45, is_day: 1 } },
        { current: { time: 1735689600, cloud_cover: null, is_day: 0 } },
      ]))
    }
    const result = await fetchStationSkies(stations, new AbortController().signal)
    assert.equal(url?.searchParams.get('latitude'), '46.5,46.6')
    assert.equal(url?.searchParams.get('current'), 'cloud_cover,is_day')
    assert.deepEqual(result.A, { time: 1735689600000, cloudCover: 45, isDay: true })
    assert.deepEqual(result.B, { time: 1735689600000, cloudCover: null, isDay: false })
    await assert.rejects(() => fetchStationSkies(stations.slice(0, 1), new AbortController().signal), /incomplete/)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('station symbols prioritize precipitation, otherwise use modelled cloud cover and day/night', () => {
  const obs = { time: 0, temperature: 2, precipitation: 0, wind: 5, windDirection: 90, gust: null }
  const sky = { time: 0, cloudCover: 19, isDay: true }
  assert.equal(stationWeatherIcon(obs, sky), 'sun')
  assert.equal(stationWeatherIcon(obs, { ...sky, cloudCover: 20 }), 'partly-cloudy-day')
  assert.equal(stationWeatherIcon(obs, { ...sky, cloudCover: 79.9, isDay: false }), 'partly-cloudy-night')
  assert.equal(stationWeatherIcon(obs, { ...sky, cloudCover: 80 }), 'cloud')
  assert.equal(stationWeatherIcon({ ...obs, precipitation: null }, { ...sky, cloudCover: 100 }), 'cloud')
  assert.equal(stationWeatherIcon(null, { ...sky, cloudCover: 50 }), 'partly-cloudy-day')
  assert.equal(stationWeatherIcon({ ...obs, precipitation: 1 }, sky), 'rain')
  assert.equal(stationWeatherIcon({ ...obs, precipitation: 1, temperature: -1 }, null), 'snow')
  assert.equal(stationWeatherIcon(obs, null), 'unknown')
  assert.equal(stationWeatherIcon(obs, { ...sky, cloudCover: 101 }), 'unknown')
  assert.equal(stationWeatherIcon(obs, { ...sky, isDay: null }), 'unknown')
  assert.equal(stationWeatherIcon(obs, { ...sky, cloudCover: 100, isDay: null }), 'cloud')
})

test('station label shows the location above wind, including missing and calm readings', () => {
  const observation = { time: 0, temperature: 2, precipitation: 0, wind: 5, windDirection: 90, gust: null }
  assert.equal(stationLabel('Jungfraujoch', observation), 'Jungfraujoch\n5 km/h · from 90°')
  assert.equal(stationLabel('Jungfraujoch', { ...observation, windDirection: null }), 'Jungfraujoch\n5 km/h')
  assert.equal(stationLabel('Jungfraujoch', { ...observation, wind: 0 }), 'Jungfraujoch\n0 km/h')
  assert.equal(stationLabel('Jungfraujoch', null), 'Jungfraujoch\nWind unavailable')
})

test('windsock points away from the measured wind direction and omits unavailable directions', () => {
  const north = createWindSockSymbol(20, 0)
  const east = createWindSockSymbol(20, 90)
  assert.ok(north)
  assert.ok(east)
  const northTip = north.symbol.symbolLayers.at(5)
  const eastTip = east.symbol.symbolLayers.at(5)
  assert.ok(northTip instanceof ObjectSymbol3DLayer)
  assert.ok(eastTip instanceof ObjectSymbol3DLayer)
  assert.ok(northTip.anchorPosition!.y > 0)
  assert.ok(eastTip.anchorPosition!.x > 0)
  assert.equal(createWindSockSymbol(0, 0), null)
  assert.equal(createWindSockSymbol(10, null), null)
  assert.equal(createWindSockSymbol(null, 90), null)
})

test('partly cloudy 3D symbols combine a sun or moon with clouds', () => {
  const forecast = { code: null, isDay: true, wind: 0, time: 0, temperature: null, hours: [], days: [] }
  for (const icon of ['partly-cloudy-day', 'partly-cloudy-night'] as const) {
    const model = createForecastSymbol(forecast, icon)
    assert.ok(model)
    assert.equal(model.symbol.symbolLayers.length, 4)
    assert.notEqual(model.symbol.symbolLayers.at(0)?.material?.color?.toHex(),
      model.symbol.symbolLayers.at(1)?.material?.color?.toHex())
  }
})

test('does not present night as sunshine or freezing rain as ordinary rain', () => {
  assert.equal(weatherDescription(0, false).icon, 'moon')
  assert.match(weatherDescription(66).label, /Freezing/)
  assert.equal(weatherDescription(null).icon, 'unknown')
})

test('distant weather symbols retain their size when zooming toward another location', () => {
  const camera = { latitude: 46.55, longitude: 7.9, z: 2500 }
  const distant = { latitude: 46.65, longitude: 7.9 }
  const near = { latitude: camera.latitude, longitude: camera.longitude }
  const distantBefore = forecastSymbolSize(10_000, camera, distant, 1000, 55, 1000)
  const distantZoomed = forecastSymbolSize(1000, camera, distant, 1000, 55, 1000)
  assert.equal(distantZoomed, distantBefore)
  assert.ok(distantZoomed > forecastSymbolSize(1000, camera, near, 1000, 55, 1000) * 5)
  assert.ok(forecastSymbolSize(1000, { ...camera, z: 10_000 }, near, 1000, 55, 1000) >
    forecastSymbolSize(1000, camera, near, 1000, 55, 1000))
  assert.equal(forecastSymbolSize(1000, null, near, null, 55, 1000), 12)
})

test('sampling terrain for symbol sizing does not raise its ground-relative geometry', () => {
  const point = new Point({ longitude: 7.96257, latitude: 46.53678, z: 0 })
  const sampler = {
    noDataValue: -9999,
    queryElevation(sample: Point) { sample.z = 4135; return sample },
  }
  assert.equal(forecastGroundElevation(point, sampler), 4135)
  assert.equal(point.z, 0)
  assert.equal(forecastGroundElevation(point, { ...sampler, queryElevation(sample) { sample.z = -9999; return sample } }), null)
  assert.equal(point.z, 0)
  assert.equal(forecastGroundElevation(point, null), null)
})

test('3D rain and snow particles move beneath clouds without moving the forecast anchor', () => {
  for (const code of [61, 71]) {
    const model = createForecastSymbol({ code, isDay: true, wind: 0, time: 0, temperature: 0, hours: [], days: [] })
    assert.ok(model)
    const particle = model.symbol.symbolLayers.at(3)
    assert.ok(particle instanceof ObjectSymbol3DLayer)
    const start = particle.anchorPosition?.z
    model.update(.5, 100)
    assert.ok(particle.anchorPosition!.z > start!)
    const position = particle.anchorPosition!.z
    model.update(.5, 200)
    assert.equal(particle.anchorPosition!.z, position)
    assert.equal(particle.width, (code === 61 ? .025 : .065) * 200)
    assert.equal(model.animated, true)
  }
})

test('wind animates known forecast symbols but missing wind and unknown conditions do not invent effects', () => {
  const forecast = { code: 0, isDay: true, wind: null, time: 0, temperature: 0, hours: [], days: [] }
  assert.equal(createForecastSymbol(forecast)?.animated, false)
  assert.equal(createForecastSymbol({ ...forecast, code: null }), null)
  const model = createForecastSymbol({ ...forecast, wind: 30 })
  assert.ok(model)
  const wind = model.symbol.symbolLayers.at(-1)
  assert.ok(wind instanceof ObjectSymbol3DLayer)
  const start = wind.anchorPosition?.x
  model.update(.5, 100)
  assert.notEqual(wind.anchorPosition?.x, start)
  assert.equal(model.animated, true)
})

test('animation frames return independent symbols for GraphicsLayer redraws', () => {
  for (const code of [61, 71, 0]) {
    const model = createForecastSymbol({ code, isDay: true, wind: 30, time: 0, temperature: 0, hours: [], days: [] })
    assert.ok(model)
    const first = model.update(0, 100)
    const index = code === 0 ? first.symbolLayers.length - 1 : 3
    const particle = first.symbolLayers.at(index)
    assert.ok(particle instanceof ObjectSymbol3DLayer)
    const start = { x: particle.anchorPosition!.x, z: particle.anchorPosition!.z }
    const second = model.update(.5, 100)
    const moved = second.symbolLayers.at(index)
    assert.ok(moved instanceof ObjectSymbol3DLayer)
    assert.notEqual(second, first)
    assert.notDeepEqual({ x: moved.anchorPosition!.x, z: moved.anchorPosition!.z }, start)
    assert.deepEqual({ x: particle.anchorPosition!.x, z: particle.anchorPosition!.z }, start)
  }
})
