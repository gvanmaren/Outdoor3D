import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import type Layer from '@arcgis/core/layers/Layer.js'
import SceneLayerView from '@arcgis/core/views/layers/SceneLayerView.js'
import GeoJSONLayerView from '@arcgis/core/views/layers/GeoJSONLayerView.js'
import FeatureLayerView from '@arcgis/core/views/layers/FeatureLayerView.js'
import { nearestObjectHit, nearestSurfacePoint } from './surfaceHit'
import { playShot } from './shotEffect'
import { PLACE_NAMES_LAYER_ID } from './placeNames'

type Attribute = { name: string; label: string; value: string }
type Selection = { title: string; attributes: Attribute[]; loading: boolean; error: string }
type Identity = { layer: Layer; objectId: number | string }

export function useObjectSelection(sceneRef: RefObject<HTMLArcgisSceneElement | null>, ready: boolean, scoped: boolean) {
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
        const hit = nearestObjectHit(result)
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
        const objectId = graphic.getObjectId()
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
      if (!scopedRef.current && event.detail.button === 0) void select({ x: event.detail.x, y: event.detail.y })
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
      scene.removeEventListener('sight-fire', sightFire)
      document.removeEventListener('pointerdown', fire, true)
    }
  }, [sceneRef, ready])

  return { selection, selectionError, shotRef, clearSelection }
}
