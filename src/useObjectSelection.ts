import { useEffect, useRef, useState, type RefObject } from 'react'
import type Layer from '@arcgis/core/layers/Layer.js'
import SceneLayerView from '@arcgis/core/views/layers/SceneLayerView.js'
import GeoJSONLayerView from '@arcgis/core/views/layers/GeoJSONLayerView.js'
import { nearestObjectHit, nearestSurfacePoint } from './surfaceHit'
import { playShot } from './shotEffect'

type Attribute = { name: string; label: string; value: string }
type Selection = { title: string; attributes: Attribute[]; loading: boolean; error: string }
type Identity = { layer: Layer; objectId: number | string }

export function useObjectSelection(sceneRef: RefObject<HTMLArcgisSceneElement | null>, ready: boolean) {
  const selected = useRef<Identity | null>(null)
  const shotRef = useRef<HTMLDivElement>(null)
  const [selection, setSelection] = useState<Selection | null>(null)
  const [selectionError, setSelectionError] = useState('')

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

    const select = async (event: HTMLArcgisSceneElement['arcgisViewClick']) => {
      if (event.detail.button !== 0) return
      const requestRevision = ++revision
      controller?.abort()
      controller = new AbortController()
      const { signal } = controller
      setSelectionError('')
      try {
        const result = await scene.hitTest({ x: event.detail.x, y: event.detail.y }, { excludeLabels: true })
        if (!active || revision !== requestRevision) return
        const hit = nearestObjectHit(result)
        const surface = nearestSurfacePoint([result.ground, ...result.results])
        if (!shotRef.current) throw new Error('The shot effect is unavailable.')
        await playShot(shotRef.current, event.detail, surface !== null, signal)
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
        if (!(layerView instanceof SceneLayerView) && !(layerView instanceof GeoJSONLayerView)) {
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
    const click = (event: HTMLArcgisSceneElement['arcgisViewClick']) => { void select(event) }
    scene.addEventListener('arcgisViewClick', click)
    return () => {
      active = false
      revision++
      controller?.abort()
      highlight?.remove()
      selected.current = null
      scene.removeEventListener('arcgisViewClick', click)
    }
  }, [sceneRef, ready])

  return { selection, selectionError, shotRef }
}
