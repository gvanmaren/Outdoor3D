import { watch } from '@arcgis/core/core/reactiveUtils.js'
import GeoJSONLayer from '@arcgis/core/layers/GeoJSONLayer.js'
import GroupLayer from '@arcgis/core/layers/GroupLayer.js'
import UniqueValueRenderer from '@arcgis/core/renderers/UniqueValueRenderer.js'
import WebStyleSymbol from '@arcgis/core/symbols/WebStyleSymbol.js'
import Symbol3DMaterial from '@arcgis/core/symbols/support/Symbol3DMaterial.js'
import type SceneView from '@arcgis/core/views/SceneView.js'
import type GeoJSONLayerView from '@arcgis/core/views/layers/GeoJSONLayerView.js'
import { TREE_RADIUS, treeDistance, treeRevealFraction, visibleTreeIds } from './treeSampling'
import type { TreeCenter, TreePoint } from './treeSampling'

const styleUrl = 'https://www.arcgis.com/sharing/rest/content/items/5dd5accbcd5d470483f34d033ced26a7/data'
const models = { spruce: 'Picea', larch: 'Larix', broadleaf: 'GenericDead' }
type Tile = { id: string; lon: number; lat: number; count: number }
type LoadedTile = {
  layer: GeoJSONLayer
  layerView?: GeoJSONLayerView
  points?: TreePoint[]
  center?: TreeCenter
  readyAt?: number
  stage?: number
  visibleCount: number
}

async function loadTrees(signal: AbortSignal) {
  const response = await fetch('/tree-points/index.json', { signal })
  if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) {
    throw new Error('Missing tree index. Run npm run trees:extract.')
  }
  const tiles: Tile[] = await response.json()
  const uniqueValueInfos = await Promise.all(Object.entries(models).map(async ([value, name]) => {
    const symbol = await new WebStyleSymbol(value === 'broadleaf'
      ? { styleName: 'EsriRealisticTreesStyle', name }
      : { styleUrl, name }).fetchSymbol({ signal })
    if (symbol.type !== 'point-3d') throw new Error(`Expected a 3D tree symbol for ${name}`)
    for (const layer of symbol.symbolLayers) {
      if (layer.type !== 'object') throw new Error(`Expected a 3D object layer for ${name}`)
      layer.material = new Symbol3DMaterial({ color: value === 'broadleaf' ? '#695f50' : '#526b4c' })
    }
    return { value, symbol }
  }))
  const renderer = new UniqueValueRenderer({
    field: 'kind',
    uniqueValueInfos,
    visualVariables: [
      { type: 'size', field: 'height', valueUnit: 'meters' },
      { type: 'rotation', axis: 'heading', rotationType: 'geographic', valueExpression: '($feature.__OBJECTID * 137.507764) % 360' },
    ],
  })
  return { tiles, renderer }
}

export function createTrees(view: SceneView, visible: boolean, status: (message: string) => void) {
  const group = new GroupLayer({ title: 'Local trees', visible })
  const controller = new AbortController()
  const { signal } = controller
  let source: ReturnType<typeof loadTrees> | undefined
  const loaded = new Map<string, LoadedTile>()
  const failed = new Map<string, string>()
  let pending = 0
  let timer: ReturnType<typeof setTimeout> | undefined

  function scheduleRefresh() {
    if (timer || signal.aborted) return
    timer = setTimeout(() => {
      timer = undefined
      void refresh()
    }, 250)
  }

  function center(): TreeCenter {
    const { longitude, latitude } = view.center
    if (longitude == null || latitude == null) throw new Error('Cannot locate the scene center.')
    return { longitude, latitude }
  }

  function filterTile(tile: LoadedTile, focus: TreeCenter) {
    if (!tile.points || !tile.layerView || tile.readyAt == null) return
    const stage = Math.min(4, 1 + Math.floor((performance.now() - tile.readyAt) / 250))
    if (tile.center && treeDistance(tile.center, focus) < 50 && tile.stage === stage) return
    const objectIds = visibleTreeIds(tile.points, focus)
      .filter(id => stage === 4 || treeRevealFraction(id) < stage / 4)
    tile.layerView.filter = objectIds.length ? { objectIds } : { where: '1=0' }
    tile.visibleCount = objectIds.length
    tile.center = focus
    tile.stage = stage
    tile.layer.visible = true
  }

  async function loadTile(tile: LoadedTile) {
    await tile.layer.load({ signal })
    const query = tile.layer.createQuery()
    query.outFields = [tile.layer.objectIdField]
    query.returnGeometry = true
    query.outSpatialReference = { wkid: 4326 }
    const result = await tile.layer.queryFeatures(query, { signal })
    const points = result.features.map(feature => {
      const id: unknown = feature.attributes[tile.layer.objectIdField]
      const point = feature.geometry
      if (typeof id !== 'number' || point?.type !== 'point' || point.longitude == null || point.latitude == null) {
        throw new Error(`Invalid tree point in ${tile.layer.id}`)
      }
      return { id, longitude: point.longitude, latitude: point.latitude }
    })
    const layerView = await view.whenLayerView(tile.layer)
    if (signal.aborted || loaded.get(tile.layer.id) !== tile) return
    tile.points = points
    tile.layerView = layerView
    tile.readyAt = performance.now()
    filterTile(tile, center())
  }

  async function refresh() {
    if (!group.visible || view.scale > 40000) {
      loaded.clear()
      failed.clear()
      for (const layer of group.removeAll()) layer.destroy()
      status(group.visible ? 'Zoom in or choose a place to see nearby trees.' : 'Enable to load nearby trees.')
      return
    }
    try {
      source ??= loadTrees(signal)
      const { tiles, renderer } = await source
      if (signal.aborted || !group.visible || view.scale > 40000) return
      const focus = center()
      const nearby = tiles
        .map(tile => ({ tile, distance: treeDistance({ longitude: tile.lon, latitude: tile.lat }, focus) }))
        .filter(({ distance }) => distance <= TREE_RADIUS + 750)
        .sort((a, b) => a.distance - b.distance)
      const wanted = new Set(nearby.map(({ tile }) => tile.id))
      for (const [id, tile] of loaded) {
        if (!wanted.has(id)) {
          loaded.delete(id)
          group.remove(tile.layer)
          tile.layer.destroy()
        }
      }
      for (const id of failed.keys()) if (!wanted.has(id)) failed.delete(id)
      for (const { tile: { id } } of nearby) {
        const existing = loaded.get(id)
        if (existing) {
          filterTile(existing, focus)
        } else if (pending < 4 && !failed.has(id)) {
          const layer = new GeoJSONLayer({
            id, title: `Trees ${id}`, url: `${location.origin}/tree-points/${id}.geojson`,
            definitionExpression: 'MOD(__OBJECTID, 2) = 0',
            renderer: renderer.clone(), elevationInfo: { mode: 'on-the-ground' },
            popupEnabled: false, outFields: ['*'], copyright: '© swisstopo', visible: false,
          })
          const tile: LoadedTile = { layer, visibleCount: 0 }
          loaded.set(id, tile)
          group.add(layer)
          pending++
          void loadTile(tile).catch((error: unknown) => {
            if (signal.aborted || loaded.get(id) !== tile) return
            loaded.delete(id)
            group.remove(layer)
            layer.destroy()
            failed.set(id, error instanceof Error ? error.message : String(error))
          }).finally(() => {
            pending--
            if (!signal.aborted && group.visible) void refresh()
          })
        }
      }
      const count = [...loaded.values()].reduce((total, tile) => total + tile.visibleCount, 0)
      const remaining = nearby.length - loaded.size - failed.size
      const failure = failed.values().next().value
      const revealing = [...loaded.values()].some(tile => tile.readyAt != null && tile.stage !== 4)
      if (revealing) scheduleRefresh()
      if (failure) status(`Some trees could not load: ${failure}`)
      else if (pending || remaining || revealing) status(`Loading trees progressively (${count.toLocaleString()} selected)…`)
      else status(count ? `${count.toLocaleString()} trees selected; density decreases with distance.` : 'No trees near the center of this view.')
    } catch (error) {
      if (signal.aborted || !group.visible) return
      source = undefined
      status(`Trees unavailable: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  group.addHandles(watch(
    () => [group.visible, view.stationary, view.scale, view.center?.longitude, view.center?.latitude],
    () => {
      if (!group.visible || view.scale > 40000) {
        if (timer) clearTimeout(timer)
        timer = undefined
        void refresh()
      } else scheduleRefresh()
    },
    { initial: true },
  ))
  group.addHandles({ remove: () => {
    if (timer) clearTimeout(timer)
    controller.abort()
  } })
  return group
}
