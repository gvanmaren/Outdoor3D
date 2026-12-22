import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { compareProfiles, makePointMeasurements, makeProfile, pointStencil, stencil, type ProfilePoint } from './comparison'
import { surroundOpacity } from './surround'

describe('surrounding relief fade', () => {
  it('darkens smoothly away from the region and becomes opaque outside the surround', () => {
    const inside = surroundOpacity(46.61, 7.95)
    const near = surroundOpacity(46.8, 7.95)
    const far = surroundOpacity(47.1, 7.95)
    assert.ok(Math.abs(inside - 0.7024) < 1e-10)
    assert.ok(near > inside && far > near && far < 1)
    assert.equal(surroundOpacity(48, 7.95), 1)
  })
})

describe('terrain comparison', () => {
  it('calculates the original five-point slope and aspect', () => {
    const points: [number, number][] = [[8, 46.6]]
    assert.equal(stencil(points).length, 5)
    const [sample] = makeProfile(points, [100, 110, 90, 100, 100])
    assert.equal(sample.h, 100)
    assert.equal(sample.slope, 45)
    assert.equal(sample.aspect, 180)
  })

  it('rejects missing samples rather than treating them as zero', () => {
    assert.throws(() => makeProfile([[8, 46.6]], [100, 100, NaN, 100, 100]), /incomplete/)
    assert.throws(() => makePointMeasurements([[8, 46.6]], [100]), /incomplete/)
  })

  it('uses the original point measurement nine-point Horn stencil', () => {
    const points: [number, number][] = [[8, 46.6]]
    assert.equal(pointStencil(points).length, 9)
    const [sample] = makePointMeasurements(points, [110, 110, 110, 100, 100, 100, 90, 90, 90])
    assert.equal(sample.h, 100)
    assert.equal(sample.slope, 45)
    assert.equal(sample.aspect, 180)
  })

  it('reports slope class changes and wraps aspect differences', () => {
    const a: ProfilePoint = { lon: 8, lat: 46.6, h: 100, d: 0, slope: 29, aspect: 359 }
    const b: ProfilePoint = { ...a, h: 102, slope: 31, aspect: 1 }
    const result = compareProfiles([a], [b])
    assert.equal(result.classChanges, 1)
    assert.equal(result.height.max, 2)
    assert.equal(result.aspect.max, 2)
    assert.throws(() => compareProfiles([a], [{ ...b, lon: 9 }]), /coordinates/)
  })
})
