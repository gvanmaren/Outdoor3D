import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import Point from '@arcgis/core/geometry/Point.js'
import Graphic from '@arcgis/core/Graphic.js'
import GraphicsLayer from '@arcgis/core/layers/GraphicsLayer.js'
import type { SceneViewGraphicHit } from '@arcgis/core/views/types.js'
import { nearestObjectHit, nearestSurfacePoint, selectableObjectHit } from './surfaceHit'

test('uses the nearest building or tree intersection without adding ground elevation twice', () => {
  const ground = new Point({ longitude: 8.03, latitude: 46.62, z: 1000 })
  const roof = new Point({ longitude: 8.03, latitude: 46.62, z: 1012 })
  const tree = new Point({ longitude: 8.03, latitude: 46.62, z: 1018 })
  const point = nearestSurfacePoint([
    { mapPoint: ground, distance: 300 },
    { mapPoint: roof, distance: 285 },
    { mapPoint: tree, distance: 270 },
  ])
  assert.equal(point, tree)
  assert.equal(point?.z, 1018)
})

test('uses the ground when it is closer than an object and does not rely on result order', () => {
  const ground = new Point({ z: 1000 })
  const building = new Point({ z: 1012 })
  assert.equal(nearestSurfacePoint([
    { mapPoint: building, distance: 300 },
    { mapPoint: ground, distance: 280 },
  ]), ground)
})

test('uses a building against the sky when no ground intersection exists', () => {
  const roof = new Point({ z: 1012 })
  assert.equal(nearestSurfacePoint([
    { mapPoint: null, distance: 0 },
    { mapPoint: roof, distance: 285 },
  ]), roof)
})

test('clears the readout when neither terrain nor a rendered object is hit', () => {
  assert.equal(nearestSurfacePoint([{ mapPoint: null, distance: 0 }]), null)
})

test('selects only the frontmost object and not a building occluded by terrain', () => {
  const layer = new GraphicsLayer()
  const ground = { mapPoint: new Point({ z: 1000 }), distance: 300 }
  const back: SceneViewGraphicHit = {
    type: 'graphic', layer, graphic: new Graphic(), mapPoint: new Point({ z: 1012 }), distance: 310,
  }
  const front: SceneViewGraphicHit = {
    type: 'graphic', layer, graphic: new Graphic(), mapPoint: new Point({ z: 1020 }), distance: 280,
  }
  assert.equal(nearestObjectHit({ ground, results: [back, front] }), front)
  assert.equal(nearestObjectHit({ ground, results: [back] }), null)
})

test('selects a silhouetted object but clears selection on terrain or empty sky', () => {
  const layer = new GraphicsLayer()
  const sky = { mapPoint: null, distance: 0 }
  const object: SceneViewGraphicHit = {
    type: 'graphic', layer, graphic: new Graphic(), mapPoint: new Point({ z: 1012 }), distance: 280,
  }
  assert.equal(nearestObjectHit({ ground: sky, results: [object] }), object)
  assert.equal(nearestObjectHit({ ground: sky, results: [] }), null)
  assert.equal(nearestObjectHit({ ground: { mapPoint: new Point({ z: 1000 }), distance: 300 }, results: [] }), null)
})

test('picks a draped line tied with terrain even when the hit points are distinct', () => {
  const layer = new GraphicsLayer({ id: 'outdoor3d-lift-overview-railway' })
  const ground = { mapPoint: new Point({ z: 1000 }), distance: 300 }
  const line: SceneViewGraphicHit = {
    type: 'graphic', layer, graphic: new Graphic(), mapPoint: new Point({ z: 999.98 }), distance: 300,
  }
  assert.equal(nearestSurfacePoint([ground, line]), ground.mapPoint)
  assert.equal(nearestObjectHit({ ground, results: [line] }), line)
  assert.equal(nearestObjectHit({ ground, results: [{ ...line, distance: 300.1 }] }), null)
  assert.equal(nearestObjectHit({ ground, results: [{ ...line, mapPoint: null }] }), null)
})

test('selects a visible weather marker even when its ground anchor is slightly behind terrain', () => {
  const layer = new GraphicsLayer({ id: 'outdoor3d-weather-stations' })
  const ground = { mapPoint: new Point({ z: 1000 }), distance: 300 }
  const marker: SceneViewGraphicHit = {
    type: 'graphic', layer, graphic: new Graphic(), mapPoint: new Point({ z: 999 }), distance: 305,
  }
  assert.equal(nearestObjectHit({ ground, results: [marker] }), null)
  assert.equal(selectableObjectHit({ ground, results: [marker] }), marker)
})

test('does not let a weather marker override a closer building', () => {
  const weatherLayer = new GraphicsLayer({ id: 'outdoor3d-weather-places' })
  const buildingLayer = new GraphicsLayer({ id: 'outdoor3d-buildings' })
  const ground = { mapPoint: new Point({ z: 1000 }), distance: 300 }
  const weather: SceneViewGraphicHit = {
    type: 'graphic', layer: weatherLayer, graphic: new Graphic(), mapPoint: new Point({ z: 999 }), distance: 305,
  }
  const building: SceneViewGraphicHit = {
    type: 'graphic', layer: buildingLayer, graphic: new Graphic(), mapPoint: new Point({ z: 1012 }), distance: 280,
  }
  assert.equal(selectableObjectHit({ ground, results: [weather, building] }), building)
})
