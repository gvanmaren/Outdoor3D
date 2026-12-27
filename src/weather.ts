import { PLACES } from './places'
import { surfaceDistance } from './geography'

export type ForecastHour = { time: number; temperature: number | null; precipitation: number | null; wind: number | null; code: number | null }
export type ForecastDay = { date: number; code: number | null; temperatureMax: number | null; temperatureMin: number | null; precipitationProbability: number | null; precipitation: number | null; snowfall: number | null; wind: number | null }
export type Forecast = { time: number; temperature: number | null; wind: number | null; code: number | null; isDay: boolean | null; hours: ForecastHour[]; days: ForecastDay[] }
export type Station = { id: string; name: string; latitude: number; longitude: number; elevation: number | null }
export type Observation = { time: number; temperature: number | null; precipitation: number | null; wind: number | null; windDirection: number | null; gust: number | null }
export type StationSky = { time: number; cloudCover: number | null; isDay: boolean | null }
export type WeatherIcon = 'sun' | 'moon' | 'partly-cloudy-day' | 'partly-cloudy-night' | 'cloud' | 'rain' | 'snow' | 'storm' | 'unknown'
export type WeatherSelection = { kind: 'place' | 'station'; id: string }

export const WEATHER_PLACES_LAYER = 'outdoor3d-weather-places'
export const WEATHER_STATIONS_LAYER = 'outdoor3d-weather-stations'
const STAC = 'https://data.geo.admin.ch/api/stac/v1/collections/ch.meteoschweiz.ogd-smn'
const STATIONS_URL = 'https://data.geo.admin.ch/ch.meteoschweiz.ogd-smn/ogd-smn_meta_stations.csv'
const JUNGFRAU = PLACES.find(place => place.name === 'Jungfrau')!
const STATION_COUNT = 5

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Unexpected weather data format.')
  return value as Record<string, unknown>
}

function number(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function epoch(value: unknown): number {
  const parsed = number(value)
  if (parsed === null) throw new Error('Weather timestamp is missing.')
  return parsed * 1000
}

function values(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw new Error('Weather forecast is missing values.')
  return value
}

export function parseForecasts(data: unknown, count: number): Forecast[] {
  const items = Array.isArray(data) ? data : [data]
  if (items.length !== count) throw new Error('Weather forecast locations are incomplete.')
  return items.map(item => {
    const root = object(item)
    const current = object(root.current)
    const hourly = object(root.hourly)
    const daily = object(root.daily)
    const times = values(hourly.time)
    const temperatures = values(hourly.temperature_2m)
    const precipitation = values(hourly.precipitation_probability)
    const wind = values(hourly.wind_speed_10m)
    const codes = values(hourly.weather_code)
    if ([temperatures, precipitation, wind, codes].some(array => array.length !== times.length)) {
      throw new Error('Weather forecast hourly values are incomplete.')
    }
    const dates = values(daily.time)
    const dailyCodes = values(daily.weather_code)
    const maximums = values(daily.temperature_2m_max)
    const minimums = values(daily.temperature_2m_min)
    const probabilities = values(daily.precipitation_probability_max)
    const precipitationSums = values(daily.precipitation_sum)
    const snowfall = values(daily.snowfall_sum)
    const maximumWind = values(daily.wind_speed_10m_max)
    const offset = number(root.utc_offset_seconds)
    if (offset === null) throw new Error('Weather forecast time zone offset is missing.')
    if (!dates.length || [dailyCodes, maximums, minimums, probabilities, precipitationSums, snowfall, maximumWind]
      .some(array => array.length !== dates.length)) {
      throw new Error('Weather forecast daily values are incomplete.')
    }
    return {
      time: epoch(current.time),
      temperature: number(current.temperature_2m),
      wind: number(current.wind_speed_10m),
      code: number(current.weather_code),
      isDay: current.is_day === 1 ? true : current.is_day === 0 ? false : null,
      hours: times.map((time, index) => ({
        time: epoch(time), temperature: number(temperatures[index]), precipitation: number(precipitation[index]),
        wind: number(wind[index]), code: number(codes[index]),
      })),
      // Daily timestamps use the response's fixed UTC offset, including across DST changes.
      days: dates.map((time, index) => ({
        date: epoch(time) + offset * 1000, code: number(dailyCodes[index]),
        temperatureMax: number(maximums[index]), temperatureMin: number(minimums[index]),
        precipitationProbability: number(probabilities[index]), precipitation: number(precipitationSums[index]),
        snowfall: number(snowfall[index]), wind: number(maximumWind[index]),
      })),
    }
  })
}

function csvRows(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const char = text[i]
    if (char === '"') {
      if (quoted && text[i + 1] === '"') { cell += '"'; i++ } else quoted = !quoted
    } else if (char === ';' && !quoted) {
      row.push(cell); cell = ''
    } else if ((char === '\n' || char === '\r') && !quoted) {
      if (char === '\r' && text[i + 1] === '\n') i++
      row.push(cell); cell = ''
      if (row.some(value => value !== '')) rows.push(row)
      row = []
    } else cell += char
  }
  if (quoted) throw new Error('Weather CSV contains an unterminated quoted field.')
  if (cell || row.length) rows.push([...row, cell])
  return rows
}

function csvRecords(text: string, required: string[]): Record<string, string>[] {
  const [header, ...rows] = csvRows(text)
  if (!header || required.some(name => !header.includes(name))) throw new Error('Weather CSV is missing required columns.')
  return rows.map(row => Object.fromEntries(header.map((name, index) => [name, row[index] ?? ''])))
}

function csvNumber(value: string | undefined): number | null {
  if (!value?.trim()) return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

export function parseStations(text: string): Station[] {
  const records = csvRecords(text, ['station_abbr', 'station_name', 'station_coordinates_wgs84_lat', 'station_coordinates_wgs84_lon', 'station_height_masl'])
  const stations = records.flatMap(row => {
    const latitude = csvNumber(row.station_coordinates_wgs84_lat)
    const longitude = csvNumber(row.station_coordinates_wgs84_lon)
    if (!/^[A-Z0-9]+$/.test(row.station_abbr) || !row.station_name || latitude === null || longitude === null ||
        Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return []
    return [{ id: row.station_abbr, name: row.station_name, latitude, longitude, elevation: csvNumber(row.station_height_masl) }]
  })
  if (!stations.length) throw new Error('No weather stations were found.')
  return stations
}

export function stationsNearJungfrau(stations: Station[]): Station[] {
  return [...stations]
    .sort((a, b) => surfaceDistance(JUNGFRAU, a) - surfaceDistance(JUNGFRAU, b))
    .slice(0, STATION_COUNT)
}

export function parseObservation(text: string, id: string): Observation {
  const records = csvRecords(text, ['station_abbr', 'reference_timestamp', 'tre200s0', 'rre150z0', 'fu3010z0', 'fu3010z1'])
  let latest: Observation | null = null
  for (const row of records) {
    if (row.station_abbr !== id) continue
    const match = /^(\d{2})\.(\d{2})\.(\d{4}) (\d{2}):(\d{2})$/.exec(row.reference_timestamp)
    if (!match) continue
    const time = Date.UTC(+match[3], +match[2] - 1, +match[1], +match[4], +match[5])
    if (!Number.isFinite(time) || (latest && time <= latest.time)) continue
    const direction = csvNumber(row.dkl010z0)
    latest = { time, temperature: csvNumber(row.tre200s0), precipitation: csvNumber(row.rre150z0),
      wind: csvNumber(row.fu3010z0), windDirection: direction !== null && direction >= 0 && direction <= 360 ? direction : null,
      gust: csvNumber(row.fu3010z1) }
  }
  if (!latest) throw new Error('No current station observations are available.')
  return latest
}

async function response(url: string, signal: AbortSignal): Promise<Response> {
  const result = await fetch(url, { signal })
  if (!result.ok) throw new Error(`Weather service returned HTTP ${result.status}.`)
  return result
}

async function csv(url: string, signal: AbortSignal): Promise<string> {
  const result = await response(url, signal)
  return new TextDecoder('windows-1252').decode(await result.arrayBuffer())
}

export async function fetchForecasts(signal: AbortSignal): Promise<Forecast[]> {
  const params = new URLSearchParams({
    latitude: PLACES.map(place => place.latitude).join(','),
    longitude: PLACES.map(place => place.longitude).join(','),
    current: 'temperature_2m,weather_code,wind_speed_10m,is_day',
    hourly: 'temperature_2m,precipitation_probability,wind_speed_10m,weather_code',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,snowfall_sum,wind_speed_10m_max',
    forecast_days: '10', timeformat: 'unixtime', timezone: 'Europe/Zurich',
  })
  return parseForecasts(await (await response(`https://api.open-meteo.com/v1/forecast?${params}`, signal)).json(), PLACES.length)
}

export async function fetchStations(signal: AbortSignal): Promise<Station[]> {
  return stationsNearJungfrau(parseStations(await csv(STATIONS_URL, signal)))
}

export async function fetchStationSkies(stations: Station[], signal: AbortSignal): Promise<Record<string, StationSky>> {
  const params = new URLSearchParams({
    latitude: stations.map(station => station.latitude).join(','),
    longitude: stations.map(station => station.longitude).join(','),
    current: 'cloud_cover,is_day',
    timeformat: 'unixtime',
  })
  const data: unknown = await (await response(`https://api.open-meteo.com/v1/forecast?${params}`, signal)).json()
  const items = Array.isArray(data) ? data : [data]
  if (items.length !== stations.length) throw new Error('Station cloud forecasts are incomplete.')
  return Object.fromEntries(items.map((item, index) => {
    const current = object(object(item).current)
    const cover = number(current.cloud_cover)
    return [stations[index].id, {
      time: epoch(current.time),
      cloudCover: cover !== null && cover >= 0 && cover <= 100 ? cover : null,
      isDay: current.is_day === 1 ? true : current.is_day === 0 ? false : null,
    }]
  }))
}

export function stationWeatherIcon(observation: Observation | null, sky: StationSky | null): WeatherIcon {
  if (observation?.precipitation != null && observation.precipitation > 0) {
    return observation.temperature != null && observation.temperature <= 1 ? 'snow' : 'rain'
  }
  if (!sky) return 'unknown'
  const cover = sky.cloudCover
  if (cover == null || !Number.isFinite(cover) || cover < 0 || cover > 100) return 'unknown'
  if (cover >= 80) return 'cloud'
  if (sky.isDay === null) return 'unknown'
  if (cover >= 20) return sky.isDay ? 'partly-cloudy-day' : 'partly-cloudy-night'
  return sky.isDay ? 'sun' : 'moon'
}

export function stationLabel(name: string, observation: Observation | null): string {
  const wind = observation?.wind
  if (wind == null || !Number.isFinite(wind) || wind < 0) return `${name}\nWind unavailable`
  const direction = wind > 0 && observation?.windDirection != null ? ` · from ${observation.windDirection}°` : ''
  return `${name}\n${wind} km/h${direction}`
}

export async function fetchObservation(id: string, signal: AbortSignal): Promise<Observation> {
  if (!/^[A-Z0-9]+$/.test(id)) throw new Error('Invalid weather station identifier.')
  const item = object(await (await response(`${STAC}/items/${id.toLowerCase()}`, signal)).json())
  const assets = object(item.assets)
  const asset = object(assets[`ogd-smn_${id.toLowerCase()}_t_now.csv`])
  if (typeof asset.href !== 'string' || !asset.href.startsWith('https://data.geo.admin.ch/ch.meteoschweiz.ogd-smn/')) {
    throw new Error('The station observation URL is unavailable.')
  }
  return parseObservation(await csv(asset.href, signal), id)
}

export function weatherDescription(code: number | null, isDay: boolean | null = true): { label: string; icon: WeatherIcon } {
  if (code === 0 || code === 1) return { label: 'Clear or mostly clear', icon: isDay === false ? 'moon' : isDay === true ? 'sun' : 'unknown' }
  if (code === 2 || code === 3 || code === 45 || code === 48) return { label: code >= 45 ? 'Fog' : 'Cloudy', icon: 'cloud' }
  if (code !== null && [56, 57, 66, 67].includes(code)) return { label: 'Freezing rain or drizzle', icon: 'rain' }
  if (code !== null && [51, 53, 55, 61, 63, 65, 80, 81, 82].includes(code)) return { label: 'Rain or drizzle', icon: 'rain' }
  if (code !== null && [71, 73, 75, 77, 85, 86].includes(code)) return { label: 'Snow', icon: 'snow' }
  if (code !== null && [95, 96, 99].includes(code)) return { label: 'Thunderstorm', icon: 'storm' }
  return { label: 'Conditions unavailable', icon: 'unknown' }
}
