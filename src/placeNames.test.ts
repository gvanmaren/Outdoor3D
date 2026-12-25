import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createArcadeExecutor, createArcadeProfile } from '@arcgis/core/arcade.js'
import Graphic from '@arcgis/core/Graphic.js'
import { createPlaceNames, localPlaceNames } from './placeNames'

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

test('combines extracted names with curated places without duplicating towns', () => {
  const names = localPlaceNames()
  assert.ok(names.some(point => point.kind === 'peak' && point.name === 'Eiger' && point.ele === 3967))
  assert.ok(names.some(point => point.kind === 'river' && point.name === 'Aare'))
  assert.equal(names.filter(point => point.name === 'Interlaken').length, 1)
  assert.equal(names.filter(point => point.name === 'Jungfraujoch').length, 1)
  assert.ok(names.some(point => point.kind === 'pass' && point.name === 'Jungfraujoch'))
})
