import assert from 'node:assert/strict'
import { test } from 'node:test'
import { SlopeOverlay, slopeTileInCoverage } from './slopeOverlay'

test('limits slope requests to the Swiss source coverage and supported levels', () => {
  assert.equal(slopeTileInCoverage(12, 1440, 2139), true)
  assert.equal(slopeTileInCoverage(6, 21, 33), false)
  assert.equal(slopeTileInCoverage(12, -1, 2139), false)
  assert.equal(slopeTileInCoverage(18, 92160, 136896), false)
})

test('starts the slope overlay hidden at the original opacity', () => {
  const layer = new SlopeOverlay(() => {})
  assert.equal(layer.visible, false)
  assert.equal(layer.opacity, 0.65)
  assert.equal(layer.tileInfo.lods.at(-1)?.level, 17)
})
