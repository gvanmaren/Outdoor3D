import { strict as assert } from 'node:assert'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { test } from 'node:test'
import { createBuildingsProxy } from './buildingsProxy'
import { resolveBuildingSource } from '../src/buildingSource'

const sceneUrl = 'https://tiles.arcgis.com/tiles/example/arcgis/rest/services/buildings/SceneServer'

async function serve(settings: Parameters<typeof createBuildingsProxy>[0], mock: typeof fetch) {
  const handler = createBuildingsProxy(settings, mock)
  const server = createServer((request, response) => void handler(request, response))
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Could not bind test server.')
  const origin = `http://127.0.0.1:${address.port}`
  return { origin, close: () => new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())) }
}

test('proxies only local requests and keeps credentials and tokens server-side', async () => {
  let tokenRequests = 0
  const mock: typeof fetch = async (input, init) => {
    const url = String(input)
    if (url.includes('/oauth2/token')) {
      tokenRequests++
      assert.equal(init?.method, 'POST')
      return Response.json({ access_token: 'test-token', expires_in: 3600 })
    }
    assert.ok(url.startsWith('https://tiles.arcgis.com/'))
    assert.ok(!url.includes('test-token'))
    assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer test-token')
    return Response.json({ layerType: '3DObject' })
  }
  const server = await serve({ sceneUrl, clientId: 'test-id', clientSecret: 'test-secret' }, mock)
  try {
    const headers = { referer: `${server.origin}/` }
    const responses = await Promise.all([
      fetch(`${server.origin}/layers/0?f=json`, { headers }),
      fetch(`${server.origin}/layers/0/nodepages/0?f=json`, { headers }),
    ])
    assert.equal(tokenRequests, 1)
    for (const response of responses) {
      assert.equal(response.status, 200)
      const body = await response.text()
      assert.equal(body.includes('test-token'), false)
      assert.equal(body.includes('test-secret'), false)
    }
    assert.equal((await fetch(`${server.origin}/layers/0`)).status, 403)
    assert.equal((await fetch(`${server.origin}/layers/0?token=other`, { headers })).status, 400)
    assert.equal((await fetch(`${server.origin}/layers/0`, { method: 'POST', headers })).status, 405)
  } finally {
    await server.close()
  }
})

test('refreshes a rejected cached token once and reports persistent ArcGIS errors safely', async () => {
  let tokens = 0
  let requests = 0
  const mock: typeof fetch = async (input) => {
    if (String(input).includes('/oauth2/token')) {
      return Response.json({ access_token: `token-${++tokens}`, expires_in: 3600 })
    }
    requests++
    if (requests === 1 || requests === 3) return Response.json({ layerType: '3DObject' })
    return Response.json({ error: { code: 498, message: 'token-sensitive' } })
  }
  const server = await serve({ sceneUrl, clientId: 'test-id', clientSecret: 'test-secret' }, mock)
  try {
    const load = () => fetch(`${server.origin}/layers/0?f=json`, { headers: { referer: `${server.origin}/` } })
    assert.equal((await load()).status, 200)
    assert.equal((await load()).status, 200)
    assert.equal(tokens, 2)
    const failed = await load()
    assert.equal(failed.status, 502)
    const body = await failed.text()
    assert.match(body, /498/)
    assert.doesNotMatch(body, /token-sensitive/)
    assert.equal(tokens, 3)
    assert.equal(requests, 5)
  } finally {
    await server.close()
  }
})

test('reports missing or rejected credentials without exposing their values', async () => {
  const mock: typeof fetch = async () => Response.json({ error: { message: 'test-secret' } }, { status: 401 })
  const server = await serve({ sceneUrl, clientId: 'test-id', clientSecret: 'test-secret' }, mock)
  const missing = await serve({ sceneUrl }, mock)
  try {
    const response = await fetch(`${server.origin}/layers/0`, { headers: { referer: `${server.origin}/` } })
    assert.equal(response.status, 502)
    assert.equal((await response.text()).includes('test-secret'), false)
    const unconfigured = await fetch(`${missing.origin}/layers/0`, { headers: { referer: `${missing.origin}/` } })
    assert.equal(unconfigured.status, 503)
  } finally {
    await server.close()
    await missing.close()
  }
})

test('routes a changed configured service and layer number to that upstream', async () => {
  const configured = resolveBuildingSource('https://services3.arcgis.com/example/arcgis/rest/services/Other/SceneServer/layers/7')
  assert.equal(configured.proxyLayerPath, '/arcgis/rest/services/buildings/SceneServer/layers/7')
  let upstream = ''
  const mock: typeof fetch = async (input) => {
    if (String(input).includes('/oauth2/token')) return Response.json({ access_token: 'test-token', expires_in: 3600 })
    upstream = String(input)
    return Response.json({ layerType: '3DObject' })
  }
  const server = await serve({ sceneUrl: configured.sceneUrl, clientId: 'test-id', clientSecret: 'test-secret' }, mock)
  try {
    const response = await fetch(`${server.origin}/layers/7/nodepages/1?f=json`, { headers: { referer: `${server.origin}/` } })
    assert.equal(response.status, 200)
    assert.equal(upstream, 'https://services3.arcgis.com/example/arcgis/rest/services/Other/SceneServer/layers/7/nodepages/1?f=json')
  } finally {
    await server.close()
  }
})

test('rejects building URLs that could send the app token outside supported ArcGIS Online hosts', () => {
  for (const url of [
    'https://example.com/arcgis/rest/services/Other/SceneServer/layers/0',
    'http://tiles.arcgis.com/tiles/example/SceneServer/layers/0',
    'https://tiles.arcgis.com.evil.example/tiles/example/SceneServer/layers/0',
    'https://user@tiles.arcgis.com/tiles/example/SceneServer/layers/0',
    'https://tiles.arcgis.com/tiles/example/SceneServer/layers/0?token=secret',
    'https://tiles.arcgis.com/tiles/example/SceneServer',
  ]) {
    assert.throws(() => resolveBuildingSource(url), /Building layer URL/)
  }
})
