export const PLACES = [
  { name: 'Interlaken', longitude: 7.86445, latitude: 46.68687 },
  { name: 'Grindelwald', longitude: 8.0336, latitude: 46.6243 },
  { name: 'Lauterbrunnen', longitude: 7.90959, latitude: 46.5925 },
  { name: 'Wengen', longitude: 7.92071, latitude: 46.60559 },
  { name: 'Mürren', longitude: 7.89175, latitude: 46.55962 },
  { name: 'Schilthorn', longitude: 7.834915, latitude: 46.557282 },
  { name: 'First', longitude: 8.05374, latitude: 46.65955 },
  { name: 'Eiger', longitude: 8.00529, latitude: 46.57761 },
  { name: 'Jungfrau', longitude: 7.96257, latitude: 46.53678 },
] as const

export function forecastStatusUrl(name: string): string | null {
  if (name === 'Schilthorn') return 'https://status.live/ski/muerren-schilthorn'
  if (name === 'First') return 'https://status.live/ski/grindelwald-first'
  return null
}
