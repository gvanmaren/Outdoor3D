import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { aimDirection, zoomFieldOfView } from './sightAim'

test('mouse-look turns right and up, wrapping compass headings', () => {
  const result = aimDirection({ heading: 350, tilt: 90, fov: 90 }, 20, -5, 360 / Math.PI)
  assert.ok(Math.abs(result.heading - 10) < 0.000001)
  assert.ok(Math.abs(result.tilt - 95) < 0.000001)
})

test('aiming clamps vertical rotation and reduces sensitivity at higher magnification', () => {
  const camera = { heading: 0, tilt: 90, fov: 55 }
  const normal = aimDirection(camera, 100, 0, 1000)
  const scoped = aimDirection({ ...camera, fov: 15 }, 100, 0, 1000)
  assert.ok(scoped.heading > 0 && scoped.heading < normal.heading)
  assert.equal(aimDirection(camera, 0, 100000, 1000).tilt, 1)
  assert.equal(aimDirection(camera, 0, -100000, 1000).tilt, 179)
})

test('reports unusable sight viewports instead of generating invalid camera angles', () => {
  assert.throws(() => aimDirection({ heading: 0, tilt: 90, fov: 55 }, 1, 1, 0), /viewport/)
})

test('scope wheel zoom changes field of view in both directions within optical limits', () => {
  assert.ok(zoomFieldOfView(15, -100, 55) < 15)
  assert.ok(zoomFieldOfView(15, 100, 55) > 15)
  assert.equal(zoomFieldOfView(1, -10000, 55), 1)
  assert.equal(zoomFieldOfView(55, 10000, 55), 55)
})
