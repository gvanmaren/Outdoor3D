import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import type Layer from '@arcgis/core/layers/Layer.js'
import SceneLayerView from '@arcgis/core/views/layers/SceneLayerView.js'
import GeoJSONLayerView from '@arcgis/core/views/layers/GeoJSONLayerView.js'
import FeatureLayerView from '@arcgis/core/views/layers/FeatureLayerView.js'
import Multipoint from '@arcgis/core/geometry/Multipoint.js'
import Polyline from '@arcgis/core/geometry/Polyline.js'
import type Ground from '@arcgis/core/Ground.js'
import { nearestSurfacePoint, selectableObjectHit } from './surfaceHit'
import { playShot } from './shotEffect'
import { PLACE_NAMES_LAYER_ID } from './placeNames'
import { emphasizeLiftLine, liftStatistics, LIFT_SECTIONS, LIFT_FILTERS, type LiftStatistics } from './lifts'
import { getLiftDisplayName, getLiftOperatingStatus, getLiftOpeningHours, type LiftOperatingStatus } from './liftStatus'
import { isNavigationAbort } from './navigation'
import { WEATHER_PLACES_LAYER, WEATHER_STATIONS_LAYER, type WeatherSelection } from './weather'

type Attribute = { name: string; label: string; value: string }
export type LiftDetails = { stats: LiftStatistics; geometry: Polyline; color: string; railway: boolean; status: LiftOperatingStatus; openingHours: string }
type Selection = { title: string; attributes: Attribute[]; loading: boolean; error: string; lift?: LiftDetails }
type Identity = { layer: Layer; objectId: number | string }

export async function queryLiftDetails(ground: Ground, id: string, signal: AbortSignal): Promise<LiftDetails> {
  const section = LIFT_SECTIONS.find(item => item.id === id)
  if (!section) throw new Error('The selected lift route is unavailable.')
  if (ground.layers.length === 0) throw new Error('Enable terrain to calculate lift elevations.')
  const result = await ground.queryElevation(new Multipoint({
    points: section.coords, spatialReference: { wkid: 4326 },
  }), { signal, noDataValue: NaN })
  signal.throwIfAborted()
  const heights = result.geometry.points.map(point => point[2])
  return {
    stats: liftStatistics(section.coords, heights),
    geometry: new Polyline({
      paths: [section.coords.map(([lon, lat], i) => [lon, lat, heights[i]])],
      hasZ: true, spatialReference: { wkid: 4326 },
    }),
    color: LIFT_FILTERS.find(filter => filter.kinds.includes(section.kind))!.color,
    railway: section.kind === 'funicular' || section.kind === 'rack_railway',
    status: getLiftOperatingStatus(section),
    openingHours: getLiftOpeningHours(section),
  }
}

export function useObjectSelection(sceneRef: RefObject<HTMLArcgisSceneElement | null>, ready: boolean, scoped: boolean, mobile: boolean, onWeatherSelection: (selection: WeatherSelection) => void) {
  const selected = useRef<Identity | null>(null)
  const shotRef = useRef<HTMLDivElement>(null)
  const [selection, setSelection] = useState<Selection | null>(null)
  const [selectionError, setSelectionError] = useState('')
  const clearSelection = useRef<() => void>(() => {})
  const scopedRef = useRef(scoped)
  useLayoutEffect(() => { scopedRef.current = scoped }, [scoped])

  useEffect(() => {
    const scene = sceneRef.current
    if (!scene || !ready) return
    let active = true
    let revision = 0
    let highlight: { remove(): void } | undefined
    let controller: AbortController | undefined
    const liftCache = new Map<string, LiftDetails>()
    const pointers = new Set<number>()
    let tap: { id: number; x: number; y: number } | null = null

    function clear() {
      highlight?.remove()
      highlight = undefined
      selected.current = null
      setSelection(null)
    }
    clearSelection.current = () => {
      revision++
      controller?.abort()
      clear()
      setSelectionError('')
    }

    const select = async (point: { x: number; y: number }) => {
      const requestRevision = ++revision
      controller?.abort()
      controller = new AbortController()
      const { signal } = controller
      setSelectionError('')
      try {
        const result = await scene.hitTest(point, { excludeLabels: true, exclude: scene.map?.findLayerById(PLACE_NAMES_LAYER_ID) ?? [] })
        if (!active || revision !== requestRevision) return
        const hit = selectableObjectHit(result)
        const surface = nearestSurfacePoint([result.ground, ...result.results])
        if (!shotRef.current) throw new Error('The shot effect is unavailable.')
        await playShot(shotRef.current, point, surface !== null, signal)
        if (!active || revision !== requestRevision) return
        if (!hit) {
          clear()
          return
        }
        const { graphic } = hit
        const layer = hit.layer
        if (layer.id === WEATHER_PLACES_LAYER || layer.id === WEATHER_STATIONS_LAYER) {
          const id: unknown = graphic.attributes?.weatherId
          if (typeof id !== 'string') throw new Error('The selected weather location is unavailable.')
          clear()
          onWeatherSelection({ kind: layer.id === WEATHER_PLACES_LAYER ? 'place' : 'station', id })
          return
        }
        const isLift = layer.id.startsWith('outdoor3d-lift-')
        const objectId = isLift ? graphic.attributes?.OBJECTID : graphic.getObjectId()
        if (typeof objectId !== 'number' && typeof objectId !== 'string') {
          throw new Error('The clicked object has no layer or object identifier.')
        }
        if (selected.current?.layer === layer && String(selected.current.objectId) === String(objectId)) {
          clear()
          return
        }
        clear()
        selected.current = { layer, objectId }
        const title = layer.title || 'Selected object'
        if (isLift) {
          if (layer.id.startsWith('outdoor3d-lift-overview-')) highlight = emphasizeLiftLine(graphic)
          const section = LIFT_SECTIONS.find(item => item.id === String(objectId))
          const liftSelection: Selection = {
            title: section ? getLiftDisplayName(section) : String(graphic.attributes.Name ?? title),
            attributes: ['Name', 'Type'].map(name => ({
              name,
              label: name,
              value: name === 'Name' && section ? getLiftDisplayName(section) : String(graphic.attributes[name] ?? '—'),
            })),
            loading: true,
            error: '',
          }
          setSelection(liftSelection)
          let lift = liftCache.get(String(objectId))
          if (!lift) {
            const ground = scene.map?.ground
            if (!ground) throw new Error('The scene ground is unavailable.')
            lift = await queryLiftDetails(ground, String(objectId), signal)
            if (!active || revision !== requestRevision) return
            liftCache.set(String(objectId), lift)
          }
          setSelection({ ...liftSelection, loading: false, lift })
          return
        }
        setSelection({ title, attributes: [], loading: true, error: '' })
        const layerView = await scene.whenLayerView(layer)
        if (!active || revision !== requestRevision) return
        if (!(layerView instanceof SceneLayerView) && !(layerView instanceof GeoJSONLayerView) &&
            !(layerView instanceof FeatureLayerView)) {
          throw new Error('Attribute selection is not supported for this layer type.')
        }
        highlight = layerView.highlight(graphic)
        const query = layerView.createQuery()
        query.objectIds = [objectId]
        query.outFields = ['*']
        query.returnGeometry = false
        const features = await layerView.queryFeatures(query, { signal })
        if (!active || revision !== requestRevision) return
        const feature = features.features.find(item => String(item.getObjectId()) === String(objectId))
        if (!feature) throw new Error('The selected object is no longer available in the view.')
        const values: Record<string, unknown> = feature.attributes
        const attributes = Object.entries(values).map(([name, value]) => ({
          name,
          label: layerView.layer.fields.find(field => field.name === name)?.alias || name,
          value: value == null ? '—' : typeof value === 'object' ? JSON.stringify(value) : String(value),
        }))
        setSelection({ title, attributes, loading: false, error: '' })
      } catch (error) {
        if (!active || revision !== requestRevision || signal.aborted) return
        const message = `Object attributes unavailable: ${error instanceof Error ? error.message : String(error)}`
        if (selected.current) {
          setSelection(current => current ? { ...current, loading: false, error: message } : null)
        } else {
          clear()
          setSelectionError(message)
        }
      }
    }
    const click = (event: HTMLArcgisSceneElement['arcgisViewClick']) => {
      if (!mobile && !scopedRef.current && event.detail.button === 0) void select({ x: event.detail.x, y: event.detail.y })
    }
    const tapStart = (event: PointerEvent) => {
      if (!mobile || scopedRef.current) return
      pointers.add(event.pointerId)
      if (pointers.size !== 1 || event.button !== 0 || event.composedPath().some(target =>
        target instanceof Element && target.matches('button, input, select, textarea, a, calcite-button, calcite-action'))) {
        tap = null
        return
      }
      tap = { id: event.pointerId, x: event.clientX, y: event.clientY }
    }
    const tapMove = (event: PointerEvent) => {
      if (tap?.id === event.pointerId && Math.hypot(event.clientX - tap.x, event.clientY - tap.y) > 6) tap = null
    }
    const tapEnd = (event: PointerEvent) => {
      pointers.delete(event.pointerId)
      if (tap?.id !== event.pointerId) return
      const pressed = tap
      tap = null
      const bounds = scene.getBoundingClientRect()
      if (event.type !== 'pointercancel' && !scopedRef.current &&
          Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) <= 6 &&
          event.clientX >= bounds.left && event.clientX <= bounds.right &&
          event.clientY >= bounds.top && event.clientY <= bounds.bottom) {
        void select({ x: scene.clientWidth / 2, y: scene.clientHeight / 2 })
      }
    }
    const fire = (event: PointerEvent) => {
      if (scopedRef.current && document.pointerLockElement === scene && event.button === 0) {
        void select({ x: scene.clientWidth / 2, y: scene.clientHeight / 2 })
      }
    }
    const sightFire = () => {
      if (scopedRef.current) void select({ x: scene.clientWidth / 2, y: scene.clientHeight / 2 })
    }
    scene.addEventListener('arcgisViewClick', click)
    scene.addEventListener('pointerdown', tapStart, true)
    document.addEventListener('pointermove', tapMove, true)
    document.addEventListener('pointerup', tapEnd, true)
    document.addEventListener('pointercancel', tapEnd, true)
    scene.addEventListener('sight-fire', sightFire)
    document.addEventListener('pointerdown', fire, true)
    return () => {
      active = false
      revision++
      controller?.abort()
      highlight?.remove()
      selected.current = null
      clearSelection.current = () => {}
      scene.removeEventListener('arcgisViewClick', click)
      scene.removeEventListener('pointerdown', tapStart, true)
      document.removeEventListener('pointermove', tapMove, true)
      document.removeEventListener('pointerup', tapEnd, true)
      document.removeEventListener('pointercancel', tapEnd, true)
      scene.removeEventListener('sight-fire', sightFire)
      document.removeEventListener('pointerdown', fire, true)
    }
  }, [sceneRef, sceneRef.current, ready, mobile, onWeatherSelection])

  async function zoomToLift() {
    const scene = sceneRef.current
    if (!scene || !selection?.lift) return
    const current = selection
    setSelection(value => value === current ? { ...value, error: '' } : value)
    try {
      await scene.goTo({ target: selection.lift.geometry, tilt: 55 })
    } catch (error) {
      if (isNavigationAbort(error)) return
      const message = `Lift navigation unavailable: ${error instanceof Error ? error.message : String(error)}`
      setSelection(value => value && value.lift === current.lift ? { ...value, error: message } : value)
    }
  }

  return { selection, selectionError, shotRef, clearSelection, zoomToLift }
}
