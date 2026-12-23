import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { treeRevealFraction, treeVisibilityRadius, visibleTreeIds } from './treeSampling'

test('preserves the full nearby sample while thinning trees with distance', () => {
  const points = Array.from({ length: 800 }, (_, i) => ({
    id: (i + 1) * 2, longitude: 0, latitude: 0,
  }))
  const countAt = (metres: number) => visibleTreeIds(points, { longitude: 0, latitude: metres / 111132 }).length
  assert.equal(countAt(0), 800)
  assert.equal(countAt(400), 800)
  assert.ok(countAt(1000) < countAt(400))
  assert.ok(countAt(2000) < countAt(1000))
  assert.ok(countAt(2500) > 0)
  assert.ok(countAt(2500) < countAt(2000))
  assert.equal(countAt(3001), 0)
})

test('assigns stable, varied distances to trees in the same cohort', () => {
  const radii = [16, 32, 48, 64].map(treeVisibilityRadius)
  assert.ok(radii.every(radius => radius >= 2100 && radius < 3000))
  assert.ok(new Set(radii).size > 1)
  assert.deepEqual([16, 32, 48, 64].map(treeVisibilityRadius), radii)
})

test('spreads tile arrivals over stable incremental subsets', () => {
  const ids = Array.from({ length: 800 }, (_, i) => (i + 1) * 2)
  const first = ids.filter(id => treeRevealFraction(id) < 0.25)
  const second = ids.filter(id => treeRevealFraction(id) < 0.5)
  assert.ok(first.length > 150 && first.length < 250)
  assert.ok(second.length > first.length && second.length < ids.length)
  assert.ok(first.every(id => second.includes(id)))
})

test('uses the original tree identifier for thinning and returns hosted object IDs', () => {
  const center = { longitude: 0, latitude: 0 }
  const points = [
    { id: 101, samplingId: 16, longitude: 0, latitude: 2000 / 111132 },
    { id: 102, samplingId: 2, longitude: 0, latitude: 2000 / 111132 },
  ]
  assert.deepEqual(visibleTreeIds(points, center), [101])
  const expected = points.filter(point => treeRevealFraction(point.samplingId) < 0.5).map(point => point.id)
  assert.deepEqual(visibleTreeIds(points.map(point => ({ ...point, latitude: 0 })), center, 0.5), expected)
})
