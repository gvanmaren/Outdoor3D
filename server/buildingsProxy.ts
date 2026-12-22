import type { IncomingMessage, ServerResponse } from 'node:http'
import { once } from 'node:events'

const TOKEN_URL = 'https://www.arcgis.com/sharing/rest/oauth2/token'
const SCENE_URL = 'https://tiles.arcgis.com/tiles/oPre3pOfRfefL8y0/arcgis/rest/services/swissbuildings3D/SceneServer'

type Settings = { clientId?: string; clientSecret?: string }
type Fetch = typeof fetch
class BuildingServiceError extends Error {}

export function createBuildingsProxy(settings: Settings, request: Fetch = fetch) {
  let token: { value: string; expiresAt: number } | undefined
  let pendingToken: Promise<string> | undefined

  async function getToken(): Promise<string> {
    if (token && token.expiresAt > Date.now()) return token.value
    if (!pendingToken) {
      pendingToken = (async () => {
        const response = await request(TOKEN_URL, {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            client_id: settings.clientId!,
            client_secret: settings.clientSecret!,
            grant_type: 'client_credentials',
            f: 'json',
          }),
          redirect: 'error',
        })
        if (!response.ok) throw new Error('ArcGIS authentication failed.')
        const value: unknown = await response.json()
        if (typeof value !== 'object' || value === null || !('access_token' in value) ||
            typeof value.access_token !== 'string' || !('expires_in' in value) ||
            typeof value.expires_in !== 'number' || value.expires_in <= 60) {
          throw new Error('ArcGIS authentication failed. Check the credentials and account permissions.')
        }
        token = { value: value.access_token, expiresAt: Date.now() + (value.expires_in - 60) * 1000 }
        return token.value
      })().finally(() => { pendingToken = undefined })
    }
    return pendingToken
  }

  function fail(res: ServerResponse, status: number, message: string) {
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' })
    res.end(JSON.stringify({ error: message }))
  }

  async function fetchScene(url: string, referer: string, retry = true): Promise<Response> {
    const cached = token
    const accessToken = await getToken()
    const issued = token
    const response = await request(url, {
      headers: { authorization: `Bearer ${accessToken}`, referer },
      redirect: 'error',
    })
    let code = response.status
    if (response.ok && response.headers.get('content-type')?.includes('application/json')) {
      // ArcGIS can return a token error with HTTP 200, even for binary tile requests.
      const value: unknown = await response.clone().json()
      if (typeof value === 'object' && value !== null && 'error' in value) {
        const error = value.error
        code = typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'number'
          ? error.code : 502
      }
    }
    if (code === 498 || code === 499) {
      await response.body?.cancel()
      if (token === issued) token = undefined
      if (retry && cached === issued) return fetchScene(url, referer, false)
      throw new BuildingServiceError(`ArcGIS rejected the building app token (${code}). Check app referrers and service permissions.`)
    }
    if (!response.ok || code >= 400) {
      await response.body?.cancel()
      throw new BuildingServiceError(`Building service request failed (${code}).`)
    }
    return response
  }

  return async (req: IncomingMessage, res: ServerResponse) => {
    if (req.method !== 'GET') return fail(res, 405, 'Only GET requests are supported.')
    if (!settings.clientId || !settings.clientSecret) {
      return fail(res, 503, 'ArcGIS building credentials are not configured on the local server.')
    }
    const host = req.headers.host ?? ''
    const referrer = req.headers.referer
    if (!/^127\.0\.0\.1:\d+$/.test(host) || !referrer) return fail(res, 403, 'Local app requests only.')
    let referrerUrl: URL
    let resource: URL
    try {
      referrerUrl = new URL(referrer)
      resource = new URL(req.url ?? '/', 'http://127.0.0.1')
    } catch {
      return fail(res, 400, 'Invalid request URL.')
    }
    if (referrerUrl.origin !== `http://${host}`) return fail(res, 403, 'Local app requests only.')
    if (!/^\/(?:[a-zA-Z0-9_-]+(?:\/|$))*$/.test(resource.pathname) ||
        [...resource.searchParams.keys()].some((key) => /^(token|apikey|access_token)$/i.test(key))) {
      return fail(res, 400, 'Invalid building resource.')
    }

    try {
      const upstream = await fetchScene(`${SCENE_URL}${resource.pathname}${resource.search}`, `${referrerUrl.origin}/`)
      const headers: Record<string, string> = { 'cache-control': 'no-store' }
      const contentType = upstream.headers.get('content-type')
      if (contentType) headers['content-type'] = contentType
      res.writeHead(200, headers)
      if (upstream.body) {
        for await (const chunk of upstream.body) {
          if (!res.write(chunk)) await once(res, 'drain')
        }
      }
      res.end()
    } catch (error) {
      if (res.headersSent) res.destroy()
      else if (error instanceof BuildingServiceError) fail(res, 502, error.message)
      else fail(res, 502, 'ArcGIS building access failed. Check server credentials, permissions, and network access.')
    }
  }
}
