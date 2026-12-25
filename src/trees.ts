import { watch } from '@arcgis/core/core/reactiveUtils.js'
import GroupLayer from '@arcgis/core/layers/GroupLayer.js'
import SceneLayer from '@arcgis/core/layers/SceneLayer.js'
import UniqueValueRenderer from '@arcgis/core/renderers/UniqueValueRenderer.js'
import WebStyleSymbol from '@arcgis/core/symbols/WebStyleSymbol.js'
import Symbol3DMaterial from '@arcgis/core/symbols/support/Symbol3DMaterial.js'
import type SceneView from '@arcgis/core/views/SceneView.js'
import { layerConfig } from './layerConfig'

const styleUrl = 'https://www.arcgis.com/sharing/rest/content/items/5dd5accbcd5d470483f34d033ced26a7/data'
const models = { spruce: 'Picea', larch: 'Larix', broadleaf: 'GenericDead' }
const minScale = 40000

export function createTrees(view: SceneView, visible: boolean, status: (message: string) => void) {
  const group = new GroupLayer({ title: 'Trees (hosted)', visible })
  const controller = new AbortController()
  const { signal } = controller
  let layer: SceneLayer | undefined
  let loading = false
  let failure = ''
  let statusMessagesEnabled = false
  let previousStatus = ''

  function updateStatus() {
    if (signal.aborted) return
    let message = ''
    if (group.visible && failure) message = `Trees unavailable: ${failure}`
    else if (statusMessagesEnabled) {
      if (!group.visible) message = 'Enable to load hosted trees.'
      else if (view.scale > minScale) message = 'Zoom in or choose a place to see trees.'
      else if (loading || !layer) message = 'Loading hosted trees…'
      else message = 'Hosted tree scene layer initialized; detail changes with the view.'
    }
    if (message !== previousStatus) {
      previousStatus = message
      status(message)
    }
  }

  function setStatusMessagesEnabled(enabled: boolean) {
    statusMessagesEnabled = enabled
    group.removeHandles('tree-status')
    if (enabled) group.addHandles(watch(() => view.scale, updateStatus), 'tree-status')
    updateStatus()
  }

  async function loadTrees() {
    const candidate = new SceneLayer({
      url: layerConfig.trees.url,
      title: 'Trees (hosted)',
      minScale,
      elevationInfo: { mode: 'on-the-ground' },
      popupEnabled: false,
      outFields: ['*'],
      copyright: '© swisstopo',
    })
    try {
      const [, uniqueValueInfos] = await Promise.all([
        candidate.load({ signal }),
        Promise.all(Object.entries(models).map(async ([value, name]) => {
          const symbol = await new WebStyleSymbol(value === 'broadleaf'
            ? { styleName: 'EsriRealisticTreesStyle', name }
            : { styleUrl, name }).fetchSymbol({ signal })
          if (symbol.type !== 'point-3d') throw new Error(`Expected a 3D tree symbol for ${name}`)
          for (const symbolLayer of symbol.symbolLayers) {
            if (symbolLayer.type !== 'object') throw new Error(`Expected a 3D object layer for ${name}`)
            symbolLayer.material = new Symbol3DMaterial({ color: value === 'broadleaf' ? '#92897b' : '#819977' })
          }
          return { value, symbol }
        })),
      ])
      const required = ['F__OBJECTID', 'kind', 'height']
      if (candidate.geometryType !== 'point' || required.some(name => !candidate.fields.some(field => field.name === name))) {
        throw new Error('The tree scene layer must contain points with F__OBJECTID, kind and height fields.')
      }
      candidate.renderer = new UniqueValueRenderer({
        field: 'kind',
        uniqueValueInfos,
        visualVariables: [
          { type: 'size', field: 'height', valueUnit: 'meters' },
          { type: 'rotation', axis: 'heading', rotationType: 'geographic', valueExpression: '($feature.F__OBJECTID * 137.507764) % 360' },
        ],
      })
      if (signal.aborted) {
        candidate.destroy()
        return
      }
      group.add(candidate)
      await view.whenLayerView(candidate)
      if (signal.aborted) return
      layer = candidate
    } catch (error) {
      group.remove(candidate)
      candidate.destroy()
      if (!signal.aborted && group.visible) failure = error instanceof Error ? error.message : String(error)
    } finally {
      loading = false
      updateStatus()
    }
  }

  group.addHandles(watch(
    () => group.visible,
    () => {
      if (!group.visible) failure = ''
      else if (!layer && !loading && !failure) {
        loading = true
        void loadTrees()
      }
      updateStatus()
    },
    { initial: true },
  ))
  group.addHandles({ remove: () => controller.abort() })
  return { group, setStatusMessagesEnabled }
}
