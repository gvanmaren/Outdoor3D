import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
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
