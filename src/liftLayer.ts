import Graphic from '@arcgis/core/Graphic.js'
import * as reactiveUtils from '@arcgis/core/core/reactiveUtils.js'
import Multipoint from '@arcgis/core/geometry/Multipoint.js'
import Point from '@arcgis/core/geometry/Point.js'
import Polyline from '@arcgis/core/geometry/Polyline.js'
import type ElevationLayer from '@arcgis/core/layers/ElevationLayer.js'
import GraphicsLayer from '@arcgis/core/layers/GraphicsLayer.js'
import GroupLayer from '@arcgis/core/layers/GroupLayer.js'
import ObjectSymbol3DLayer from '@arcgis/core/symbols/ObjectSymbol3DLayer.js'
import PointSymbol3D from '@arcgis/core/symbols/PointSymbol3D.js'
import SimpleLineSymbol from '@arcgis/core/symbols/SimpleLineSymbol.js'
import type SceneView from '@arcgis/core/views/SceneView.js'
import { advanceLiftAnimation, cabinLoop, centreTrack, fitHeights, liftType, planLift, pointAt, track, type LiftAnimationClock, type LiftPlan, type PathPoint } from './liftGeometry'
import { distanceToCable, earthCentered, liftStatusColor, liftVisibility, LIFT_FILTERS, LIFT_SECTIONS as sections, type LiftFilter, type LiftSection } from './lifts'
import { getLiftDisplayName, getLiftOperatingStatus, getLiftStatusSnapshot, startLiftStatusPolling, type LiftStatusSnapshot } from './liftStatus'

const modelUrls = import.meta.glob<string>('./assets/lift-models/*.glb', { eager: true, query: '?url', import: 'default' })
const modelHeights: Record<string, number> = {
  chair: 3.45, gondola: 4.17, 'gondola-m10': 4.59, 'gondola-f6': 4.04,
  'gondola-3s': 7.02, cablecar: 7.35, tbar: 5.72,
  'head-chair': 2.25, 'head-gondola': 2.25, 'head-gondola-f': 2.25,
  'head-3s': 7.16, 'head-cablecar': 2.25, 'head-drag': 1.23,
}
const MAX_DETAILED_LIFTS = 4

type Cabin = { graphic: Graphic; symbol: ObjectSymbol3DLayer; offset: number }
type Detail = {
  layer: GraphicsLayer
  section: LiftSection
  plan: LiftPlan
  cabins: Cabin[]
  clock: LiftAnimationClock
  ready: boolean
  loop?: PathPoint[]
  tracks?: [PathPoint[], PathPoint[]]
}

function modelSymbol(name: string, heading = 0): ObjectSymbol3DLayer {
  const href = modelUrls[`./assets/lift-models/${name}.glb`]
  const height = modelHeights[name]
  if (!href || !height) throw new Error(`Missing lift model: ${name}`)
  return new ObjectSymbol3DLayer({ resource: { href }, height, heading, castShadows: true })
}

function localPoint(plan: LiftPlan, p: { x: number; y: number; h: number }): Point {
  const [longitude, latitude] = plan.plane.toLonLat(p.x, p.y)
  return new Point({ longitude, latitude, z: p.h, spatialReference: { wkid: 4326 } })
}

function heading(angle: number): number {
  return -angle * 180 / Math.PI
}

function pointGraphic(plan: LiftPlan, position: { x: number; y: number; h: number }, symbol: ObjectSymbol3DLayer, attributes: object): Graphic {
  return new Graphic({
    geometry: localPoint(plan, position),
    symbol: new PointSymbol3D({ symbolLayers: [symbol] }),
    attributes,
  })
}

async function buildPlan(section: LiftSection, terrain: ElevationLayer, signal: AbortSignal): Promise<LiftPlan> {
  const type = liftType(section.kind, section.name)
  if (!type) throw new Error(`Unsupported 3D lift: ${section.id}`)
  const query = async (coords: [number, number][]) => {
    if (!coords.length) return []
    const result = await terrain.queryElevation(new Multipoint({ points: coords, spatialReference: { wkid: 4326 } }), {
      demResolution: 10,
      noDataValue: NaN,
      signal,
    })
    return result.geometry.points.map(point => {
      if (!Number.isFinite(point[2])) throw new Error(`Terrain elevation missing for ${section.name ?? section.id}`)
      return point[2]
    })
  }
  await terrain.load({ signal })
  const heights = await query(section.coords)
  const reverse = heights[0] > heights[heights.length - 1]
  const plan = planLift(type, reverse ? [...section.coords].reverse() : section.coords, reverse ? heights.reverse() : heights)
  const samples = plan.samples.map(sample => plan.plane.toLonLat(sample.x, sample.y))
  fitHeights(plan, await query(samples))
  if (signal.aborted) throw new DOMException('Aborted', 'AbortError')
  return plan
}

async function buildDetail(section: LiftSection, plan: LiftPlan, signal: AbortSignal): Promise<Detail> {
  signal.throwIfAborted()
  const layer = new GraphicsLayer({
    id: `outdoor3d-lift-detail-${section.id}`,
    title: section.name ?? 'Lift',
    elevationInfo: { mode: 'absolute-height' },
    listMode: 'hide',
  })
  const attributes = { OBJECTID: section.id, Name: getLiftDisplayName(section), Type: section.kind.replaceAll('_', ' ') }
  const graphics: Graphic[] = []
  for (const support of plan.supports) {
    if (support.station) continue
    const height = support.top - support.ground - 0.5
    const tubeUrl = modelUrls[`./assets/lift-models/${plan.spec.tower ?? 'pylon-tube'}.glb`]
    if (!tubeUrl) throw new Error(`Missing pylon model for ${section.name ?? section.id}`)
    const tube = new ObjectSymbol3DLayer({
      resource: { href: tubeUrl },
      height: plan.spec.tower ? Math.max(5, height - 3.2) : height,
      width: plan.spec.tower ? 8.4 : plan.spec.tube * 2.36,
      depth: plan.spec.tower ? 8.4 : plan.spec.tube * 2.06,
      heading: heading(support.angle),
      castShadows: true,
    })
    graphics.push(pointGraphic(plan, { ...support, h: support.ground }, tube, attributes))
    graphics.push(pointGraphic(plan, { ...support, h: support.top - 0.5 }, modelSymbol(plan.spec.head, heading(support.angle)), attributes))
  }
  for (const side of [1, -1] as const) {
    const offsets = plan.spec.trackRopes ? [-plan.spec.trackRopes, plan.spec.trackRopes, 0] : [0]
    for (const offset of offsets) {
      const path = track(plan, side, offset).map(p => {
        const [lon, lat] = plan.plane.toLonLat(p.x, p.y)
        return [lon, lat, p.h - (plan.spec.trackRopes && offset === 0 ? 0.32 : 0)]
      })
      graphics.push(new Graphic({
        geometry: new Polyline({ paths: [path], spatialReference: { wkid: 4326 }, hasZ: true }),
        symbol: { type: 'simple-line', color: '#20252a', width: 1.5 },
        attributes,
      }))
    }
  }
  const loop = plan.spec.reversible ? undefined : cabinLoop(plan)
  const tracks: [PathPoint[], PathPoint[]] | undefined = plan.spec.reversible ? [track(plan, 1), track(plan, -1)] : undefined
  const total = loop?.at(-1)?.s ?? 0
  const count = tracks ? 2 : Math.max(2, Math.min(16, plan.spec.cabins ?? Math.round(total / plan.spec.interval)))
  const cabins: Cabin[] = []
  for (let i = 0; i < count; i++) {
    const symbol = modelSymbol(plan.spec.model)
    const start = tracks ? tracks[i][0] : loop![0]
    const graphic = pointGraphic(plan, start, symbol, attributes)
    cabins.push({ graphic, symbol, offset: i / count })
    graphics.push(graphic)
  }
  layer.addMany(graphics)
  return { layer, section, plan, cabins, loop, tracks, clock: { elapsed: 0, lastTime: null }, ready: false }
}

function animate(detail: Detail, seconds: number) {
  const { plan, cabins, loop, tracks } = detail
  const point: PathPoint = { x: 0, y: 0, h: 0, angle: 0, s: 0 }
  for (let i = 0; i < cabins.length; i++) {
    const cabin = cabins[i]
    if (tracks) {
      const path = tracks[i]
      const length = path.at(-1)!.s
      const travel = length / plan.spec.speed
      const dwell = plan.spec.dwell ?? 0
      const cycle = 2 * (travel + dwell)
      const t = (seconds + (i ? travel + dwell : 0)) % cycle
      const distance = t < dwell ? 0 : t < dwell + travel ? (t - dwell) * plan.spec.speed
        : t < 2 * dwell + travel ? length : length - (t - 2 * dwell - travel) * plan.spec.speed
      pointAt(path, distance, point)
    } else if (loop) {
      const total = loop.at(-1)!.s
      if (total <= 0) continue
      pointAt(loop, (seconds + cabin.offset * total) % total, point)
    }
    cabin.graphic.geometry = localPoint(plan, point)
    cabin.symbol.heading = heading(point.angle)
  }
}

export function createLiftLayer(view: SceneView, terrain: ElevationLayer, status: (message: string) => void) {
  const root = new GroupLayer({ title: 'Lifts and railways', visible: true })
  const groups = new Map<LiftFilter, GroupLayer>()
  const elevatedLayers: GraphicsLayer[] = []
  const overviewEntries: { section: LiftSection; graphic: Graphic; ground: GraphicsLayer; elevated: GraphicsLayer }[] = []
  const liftGraphics = new Map<string, Graphic>()
  const statusGraphics = new Map<string, { graphic: Graphic; section: LiftSection; fallbackColor: string }>()
  const overviewFailed = new Map<string, string>()
  const planCache = new Map<string, Promise<LiftPlan>>()
  const cablePaths = new Map<string, [number, number, number][]>()
  const overviewController = new AbortController()
  const details = new Map<string, Detail>()
  const pending = new Map<string, AbortController>()
  const failed = new Map<string, string>()
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
  let detailEnabled = true
  let destroyed = false
  let loadingOverview = false
  let retryOverview = false
  let frame: number | undefined
  let stopLiftStatusPolling: (() => void) | undefined

  function applyLiftStatus(snapshot: LiftStatusSnapshot) {
    for (const { graphic, section, fallbackColor } of statusGraphics.values()) {
      const liveStatus = getLiftOperatingStatus(section)
      const loading = snapshot.updatedAt === null && snapshot.statuses.size === 0 && snapshot.error === ''
      const status = loading ? 'unknown' : liveStatus
      const color = loading ? fallbackColor : liftStatusColor(status)
      if (graphic.symbol instanceof SimpleLineSymbol) {
        const symbol = graphic.symbol.clone()
        symbol.color = color
        graphic.symbol = symbol
      }
      graphic.attributes.LiveStatus = status
    }
    for (const detail of details.values()) {
      if (getLiftOperatingStatus(detail.section) === 'closed') advanceLiftAnimation(detail.clock, 0, 'closed')
    }
    updateAnimation()
  }

  for (const filter of LIFT_FILTERS) {
    const group = new GroupLayer({ title: filter.label, visible: true })
    const overview = new GraphicsLayer({
      id: `outdoor3d-lift-overview-${filter.id}`,
      title: filter.label,
      elevationInfo: { mode: 'on-the-ground' },
    })
    const elevated = new GraphicsLayer({
      id: `outdoor3d-lift-overview-3d-${filter.id}`,
      title: filter.label,
      elevationInfo: { mode: 'absolute-height' },
    })
    elevatedLayers.push(elevated)
    for (const section of sections.filter(section => filter.kinds.includes(section.kind) && !section.tunnel && section.coords.length >= 2)) {
      const graphic = new Graphic({
        geometry: new Polyline({ paths: [section.coords], spatialReference: { wkid: 4326 } }),
        symbol: { type: 'simple-line', color: filter.color, width: 3, style: section.kind === 'drag_lift' ? 'dash' : 'solid' },
        attributes: { OBJECTID: section.id, Name: getLiftDisplayName(section), Type: section.kind.replaceAll('_', ' '), LiveStatus: 'unknown' },
      })
      overview.add(graphic)
      statusGraphics.set(section.id, { graphic, section, fallbackColor: filter.color })
      if (liftType(section.kind, section.name)) liftGraphics.set(section.id, graphic)
      if (section.kind === 'cable_car' || section.kind === 'gondola' || section.kind === 'chair_lift') {
        overviewEntries.push({ section, graphic, ground: overview, elevated })
      }
    }
    group.addMany([overview, elevated])
    groups.set(filter.id, group)
    root.add(group)
  }

  function updateStatus() {
    status(overviewFailed.values().next().value ?? failed.values().next().value ?? '')
  }

  function getPlan(section: LiftSection): Promise<LiftPlan> {
    let plan = planCache.get(section.id)
    if (!plan) {
      plan = buildPlan(section, terrain, overviewController.signal).then(result => {
        if (!destroyed) {
          cablePaths.set(section.id, centreTrack(result).map(earthCentered))
          refresh()
        }
        return result
      }).catch((error: unknown) => {
        planCache.delete(section.id)
        throw error
      })
      planCache.set(section.id, plan)
    }
    return plan
  }

  async function loadOverview() {
    if (loadingOverview || destroyed) return
    loadingOverview = true
    retryOverview = false
    const remaining = [
      ...overviewEntries.filter(entry => entry.graphic.layer === entry.ground).map(entry => ({ section: entry.section, entry })),
      ...sections.filter(section => section.kind === 'drag_lift' && !section.tunnel &&
        section.coords.length >= 2 && !cablePaths.has(section.id)).map(section => ({ section, entry: undefined })),
    ]
    overviewFailed.clear()
    updateStatus()
    let next = 0
    const worker = async () => {
      while (next < remaining.length && !destroyed) {
        const { section, entry } = remaining[next++]
        try {
          const plan = await getPlan(section)
          if (destroyed) return
          if (entry) {
            entry.graphic.geometry = new Polyline({ paths: [centreTrack(plan)], spatialReference: { wkid: 4326 }, hasZ: true })
            entry.ground.remove(entry.graphic)
            entry.elevated.add(entry.graphic)
          }
        } catch (error) {
          if (destroyed || overviewController.signal.aborted) return
          const feature = entry ? 'Elevated lift line' : '3D lift'
          overviewFailed.set(section.id, `${feature} unavailable (${section.name ?? section.id}): ${error instanceof Error ? error.message : String(error)}`)
          updateStatus()
        }
      }
    }
    try {
      await Promise.all(Array.from({ length: Math.min(4, remaining.length) }, worker))
    } finally {
      loadingOverview = false
      if (retryOverview && !destroyed && root.visible) {
        retryOverview = false
        void loadOverview()
      }
    }
  }

  function updateAnimation() {
    const active = !destroyed && !document.hidden && !reducedMotion.matches && root.visible &&
      detailEnabled && [...details.values()].some(detail => detail.ready && getLiftOperatingStatus(detail.section) !== 'closed')
    if (active && frame === undefined) {
      frame = requestAnimationFrame(time => {
        frame = undefined
        for (const detail of details.values()) {
          const seconds = advanceLiftAnimation(detail.clock, time / 1000, getLiftOperatingStatus(detail.section), detail.ready)
          if (seconds !== null) animate(detail, seconds)
        }
        updateAnimation()
      })
    } else if (!active && frame !== undefined) {
      cancelAnimationFrame(frame)
      frame = undefined
    }
    if (!active) for (const detail of details.values()) advanceLiftAnimation(detail.clock, 0, 'unknown', false)
  }

  function refresh() {
    if (destroyed) return
    const position = view.camera?.position
    const camera = position?.longitude != null && position.latitude != null && typeof position.z === 'number' && Number.isFinite(position.z)
      ? earthCentered([position.longitude, position.latitude, position.z]) : null
    const distances = new Map<string, number>()
    if (root.visible && detailEnabled && camera) {
      for (const [id, path] of cablePaths) distances.set(id, distanceToCable(path, camera))
    }
    const nearby = root.visible && detailEnabled && camera
      ? sections.filter(section => !section.tunnel && section.coords.length >= 2 && liftType(section.kind, section.name) &&
          distances.has(section.id) && LIFT_FILTERS.some(filter => filter.kinds.includes(section.kind) && groups.get(filter.id)?.visible))
        .map(section => ({ section, distance: distances.get(section.id)! }))
        .filter(item => liftVisibility(item.distance).detail)
        .sort((a, b) => a.distance - b.distance).slice(0, MAX_DETAILED_LIFTS).map(item => item.section)
      : []
    const wanted = new Set(nearby.map(section => section.id))
    for (const [id, controller] of pending) if (!wanted.has(id)) { controller.abort(); pending.delete(id) }
    for (const [id, detail] of details) if (!wanted.has(id)) {
      if (detail.layer.parent instanceof GroupLayer) detail.layer.parent.remove(detail.layer)
      detail.layer.destroy()
      details.delete(id)
    }
    for (const [id, graphic] of liftGraphics) {
      const distance = distances.get(id)
      graphic.visible = distance === undefined || liftVisibility(distance, details.get(id)?.ready).overview
    }
    for (const id of failed.keys()) if (!wanted.has(id)) failed.delete(id)
    updateStatus()
    for (const section of nearby) {
      if (!view.stationary) break
      if (details.has(section.id) || pending.has(section.id) || failed.has(section.id)) continue
      const controller = new AbortController()
      let created: Detail | undefined
      pending.set(section.id, controller)
      void getPlan(section).then(plan => buildDetail(section, plan, controller.signal)).then(async detail => {
        if (destroyed || controller.signal.aborted) { detail.layer.destroy(); return }
        created = detail
        const filter = LIFT_FILTERS.find(item => item.kinds.includes(section.kind))!
        groups.get(filter.id)!.add(detail.layer)
        details.set(section.id, detail)
        animate(detail, 0)
        const layerView = await view.whenLayerView(detail.layer)
        controller.signal.throwIfAborted()
        await reactiveUtils.whenOnce(() => !layerView.updating && !layerView.suspended, { signal: controller.signal })
        if (destroyed || controller.signal.aborted) return
        detail.ready = true
        refresh()
      }).catch((error: unknown) => {
        if (created && details.get(section.id) === created) {
          if (created.layer.parent instanceof GroupLayer) created.layer.parent.remove(created.layer)
          created.layer.destroy()
          details.delete(section.id)
        }
        if (controller.signal.aborted || destroyed) return
        const message = `3D lift unavailable (${section.name ?? section.id}): ${error instanceof Error ? error.message : String(error)}`
        failed.set(section.id, message)
        updateStatus()
        refresh()
      }).finally(() => {
        if (pending.get(section.id) === controller) pending.delete(section.id)
      })
    }
    updateAnimation()
  }

  document.addEventListener('visibilitychange', updateAnimation)
  reducedMotion.addEventListener('change', updateAnimation)
  root.addHandles(reactiveUtils.watch(
    () => [view.stationary, view.camera?.position.x, view.camera?.position.y, view.camera?.position.z, root.visible, ...[...groups.values()].map(group => group.visible)],
    refresh,
    { initial: true },
  ))
  root.addHandles(reactiveUtils.watch(() => root.visible, visible => {
    if (!visible || !overviewFailed.size) return
    if (loadingOverview) retryOverview = true
    else void loadOverview()
  }))
  void loadOverview()
  applyLiftStatus(getLiftStatusSnapshot())
  stopLiftStatusPolling = startLiftStatusPolling(snapshot => {
    applyLiftStatus(snapshot)
    if (snapshot.error) {
      status(snapshot.error)
    } else if (snapshot.updatedAt) {
      status(`Live lift status updated ${snapshot.updatedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · Source: LiftRadar/Jungfrau reports`)
    }
  })
  return {
    root,
    setFilterVisible(filter: LiftFilter, visible: boolean) {
      const group = groups.get(filter)
      if (!group) throw new Error(`Unknown lift filter: ${filter}`)
      group.visible = visible
      refresh()
    },
    setDetailEnabled(enabled: boolean) {
      detailEnabled = enabled
      for (const layer of elevatedLayers) layer.elevationInfo = { mode: enabled ? 'absolute-height' : 'on-the-ground' }
      refresh()
    },
    destroy() {
      destroyed = true
      overviewController.abort()
      stopLiftStatusPolling?.()
      for (const controller of pending.values()) controller.abort()
      document.removeEventListener('visibilitychange', updateAnimation)
      reducedMotion.removeEventListener('change', updateAnimation)
      if (frame !== undefined) cancelAnimationFrame(frame)
      root.destroy()
    },
  }
}
