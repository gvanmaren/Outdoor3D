import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createArcadeExecutor, createArcadeProfile } from '@arcgis/core/arcade.js'
import Graphic from '@arcgis/core/Graphic.js'
import { createPlaceNames, LEVEL_SCALES, localPlaceNames, placeLevel } from './placeNames'

test('place-name labels are hidden when occluded by terrain', () => {
  const layer = createPlaceNames(true)
  const labelSymbol = layer.labelingInfo?.[0]?.symbol
  assert.ok(labelSymbol?.type === 'label-3d')
  const textSymbol = labelSymbol.symbolLayers.getItemAt(0)
  assert.ok(textSymbol?.type === 'text')
  assert.equal(textSymbol.occludedVisibility?.mode, 'hidden')
})

test('local summit labels display source elevation under the name', async () => {
  const layer = createPlaceNames(true)
  const expression = layer.labelingInfo?.[0]?.labelExpressionInfo?.expression
  assert.ok(expression)
  const executor = await createArcadeExecutor(expression, createArcadeProfile('labeling'))
  const label = (name: string | null, height: number | null) =>
    executor.executeAsync({ $feature: new Graphic({ attributes: { NAME: name, ELEVATION: height } }) })

  assert.equal(await label('Eiger', 3967), 'Eiger\n3967 m')
  assert.equal(await label('Summit', 2500.6), 'Summit\n2501 m')
  assert.equal(await label('Summit', null), 'Summit')
})

test('shows the most important names zoomed out and every name when zoomed in', () => {
  const names = localPlaceNames()
  const level = (kind: string, name: string) => placeLevel(names.find(point => point.kind === kind && point.name === name)!)
  for (const name of ['Eiger', 'Mönch', 'Jungfrau', 'Schilthorn', 'Finsteraarhorn']) assert.equal(level('peak', name), 0)
  assert.equal(level('town', 'Grindelwald'), 0)
  assert.equal(level('lake', 'Brienzersee'), 0)
  assert.equal(level('pass', 'Jungfraujoch'), 1)
  assert.equal(level('peak', 'Grosses Fiescherhorn'), 1)
  assert.equal(level('glacier', 'Eigergletscher'), 2)
  assert.equal(level('glacier', 'Grosser Aletschgletscher'), 1)
  const glaciers = names.filter(point => point.kind === 'glacier').map(point => point.name)
  assert.equal(glaciers.length, new Set(glaciers).size)
  assert.ok(glaciers.length <= 15 && !glaciers.includes('Gwächtengletscher'))
  assert.ok(names.filter(point => placeLevel(point) === 0).length <= 20)

  const layer = createPlaceNames(true)
  const levels = new Set(layer.source.toArray().map(graphic => graphic.attributes.LEVEL))
  const classes = layer.labelingInfo ?? []
  for (const value of levels) {
    const labelClass = classes.find(item => item.where === `LEVEL = ${value} AND KIND <> 'town'`)
    assert.ok(labelClass && labelClass.maxScale === 0 && (labelClass.minScale === 0 || labelClass.minScale >= LEVEL_SCALES[3]))
  }
})

test('town labels are styled differently from peak labels at every zoom', () => {
  const classes = createPlaceNames(true).labelingInfo ?? []
  const text = (where: string) => {
    const labelClass = classes.find(item => item.where === where)
    assert.ok(labelClass?.symbol?.type === 'label-3d')
    const layer = labelClass.symbol.symbolLayers.getItemAt(0)
    assert.ok(layer?.type === 'text')
    return { minScale: labelClass.minScale, layer }
  }
  const town = text("KIND = 'town'")
  const peak = text("LEVEL = 0 AND KIND <> 'town'")
  assert.equal(town.minScale, 0)
  assert.notEqual(town.layer.material?.color?.toHex(), peak.layer.material?.color?.toHex())
  assert.notEqual(town.layer.halo?.color?.toHex(), peak.layer.halo?.color?.toHex())
})

test('combines extracted names with curated places without duplicating towns', () => {
  const names = localPlaceNames()
  assert.ok(names.some(point => point.kind === 'peak' && point.name === 'Eiger' && point.ele === 3967))
  assert.ok(names.some(point => point.kind === 'river' && point.name === 'Aare'))
  assert.equal(names.filter(point => point.name === 'Interlaken').length, 1)
  assert.equal(names.filter(point => point.name === 'Jungfraujoch').length, 1)
  assert.ok(names.some(point => point.kind === 'pass' && point.name === 'Jungfraujoch'))
})
