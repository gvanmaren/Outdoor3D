import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { collectTreePages, pointInTreeCell, treeCells } from './treeSource'

test('covers the tree radius without assigning boundary points to two cells', () => {
  const center = { longitude: 8.03, latitude: 46.62 }
  const cells = treeCells(center, { xmin: 7.7, ymin: 46.5, xmax: 8.2, ymax: 46.75 })
  for (let angle = 0; angle < 2 * Math.PI; angle += Math.PI / 8) {
    const latitude = center.latitude + 3000 * Math.sin(angle) / 111132
    const longitude = center.longitude + 3000 * Math.cos(angle) / (111320 * Math.cos(center.latitude * Math.PI / 180))
    assert.equal(cells.filter(cell => pointInTreeCell(cell, longitude, latitude)).length, 1)
  }
  assert.equal(cells.filter(cell => pointInTreeCell(cell, 8.03, 46.62)).length, 1)
  assert.deepEqual(treeCells({ longitude: 0, latitude: 0 }, { xmin: 7.7, ymin: 46.5, xmax: 8.2, ymax: 46.75 }), [])
})

test('collects every page and reports an incomplete empty page', async () => {
  const starts: number[] = []
  const result = await collectTreePages(async start => {
    starts.push(start)
    return start === 0
      ? { features: [1, 2], exceededTransferLimit: true }
      : { features: [3], exceededTransferLimit: false }
  })
  assert.deepEqual(result, [1, 2, 3])
  assert.deepEqual(starts, [0, 2])
  await assert.rejects(collectTreePages(async () => ({ features: [], exceededTransferLimit: true })), /empty page/)
})
