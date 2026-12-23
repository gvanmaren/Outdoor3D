import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { createImageryLayer } from './imagery'
import type { ImageryConfig } from './layerConfig'

const config: ImageryConfig = {
  active: 'hosted',
  hosted: { url: 'https://example.com/MapServer' },
  local: { urlTemplate: '/tiles/relief/{level}/{col}/{row}.webp' },
}

describe('imagery configuration', () => {
  it('uses the configured hosted map service', () => {
    const layer = createImageryLayer(config, 'http://localhost:5173')
    assert.equal(layer.type, 'tile')
    if (layer.type !== 'tile') throw new Error('Expected a hosted tile layer')
    assert.equal(layer.url, config.hosted.url)
  })

  it('overrides service visibility limits for hosted imagery', () => {
    const layer = createImageryLayer(config, 'http://localhost:5173')
    if (layer.type !== 'tile') throw new Error('Expected a hosted tile layer')
    assert.equal(layer.minScale, 0)
    assert.equal(layer.maxScale, 0)
    assert.equal(layer.originOf('minScale'), 'user')
    assert.equal(layer.originOf('maxScale'), 'user')
  })

  it('retains the local backup template and tile levels', () => {
    const layer = createImageryLayer({ ...config, active: 'local' }, 'http://localhost:5173')
    assert.equal(layer.type, 'web-tile')
    if (layer.type !== 'web-tile') throw new Error('Expected a local web tile layer')
    assert.equal(layer.urlTemplate, 'http://localhost:5173/tiles/relief/{level}/{col}/{row}.webp')
    assert.deepEqual(layer.tileInfo.lods.map((lod) => lod.level), [8, 9, 10, 11, 12, 13, 14, 15, 16, 17])
    assert.equal(layer.fullExtent?.spatialReference.wkid, 3857)
  })
})
