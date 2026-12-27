import assert from 'node:assert/strict'
import test from 'node:test'
import { advanceLiftAnimation, cabinLoop, centreTrack, fitHeights, liftType, planLift, pointAt, track } from './liftGeometry'
import { distanceToCable, earthCentered, emphasizeLiftLine, liftVisibility, liftStatistics, LIFT_FILTERS, LIFT_SECTIONS } from './lifts'
import { extractLiftOpeningHours, getLiftDisplayName, getLiftOpeningHours, normalizeLiftName, normalizeLiftStatus } from './liftStatus'
import Graphic from '@arcgis/core/Graphic.js'
import SimpleLineSymbol from '@arcgis/core/symbols/SimpleLineSymbol.js'

test('hover and selection share line thickness without changing its color or dash style', () => {
  const symbol = new SimpleLineSymbol({ width: 3, color: '#ffd166', style: 'dash' })
  const graphic = new Graphic({ symbol })
  const hover = emphasizeLiftLine(graphic)
  const emphasized = graphic.symbol
  assert.ok(emphasized instanceof SimpleLineSymbol)
  assert.equal(emphasized.width, 5)
  assert.ok(emphasized.color && symbol.color)
  assert.deepEqual(emphasized.color.toJSON(), symbol.color.toJSON())
  assert.equal(emphasized.style, symbol.style)
  const selection = emphasizeLiftLine(graphic)
  assert.equal(graphic.symbol, emphasized)
  hover.remove()
  hover.remove()
  assert.equal(graphic.symbol, emphasized)
  selection.remove()
  assert.equal(graphic.symbol, symbol)
})

test('calculates terrain-based lift statistics over every route segment', () => {
  const stats = liftStatistics([[0, 0], [0.005, 0], [0.01, 0]], [1200, 1300, 1000])
  assert.equal(stats.bottom, 1000)
  assert.equal(stats.top, 1300)
  assert.equal(stats.vertical, 300)
  assert.ok(Math.abs(stats.length - 1111.95) < 0.01)
  assert.ok(Math.abs(stats.gradient - 26.9796) < 0.001)
  assert.deepEqual(liftStatistics([[0.01, 0], [0.005, 0], [0, 0]], [1000, 1300, 1200]), stats)
})

test('rejects missing terrain data and zero-length routes instead of inventing lift statistics', () => {
  assert.throws(() => liftStatistics([[8, 46], [8.01, 46]], [1000, NaN]), /valid route/)
  assert.throws(() => liftStatistics([[8, 46], [8.01, 46]], [1000]), /valid route/)
  assert.throws(() => liftStatistics([[8, 46], [8, 46]], [1000, 1100]), /nonzero/)
})

test('measures 3D camera distance to the nearest cable segment', () => {
  const line: [number, number, number][] = [[0, 0, 0], [1000, 0, 0]]
  assert.equal(distanceToCable(line, [500, 0, 749]), 749)
  assert.equal(distanceToCable(line, [500, 0, 750]), 750)
  assert.equal(distanceToCable(line, [500, 0, 751]), 751)
  assert.equal(distanceToCable(line, [1300, 400, 0]), 500)
  assert.equal(distanceToCable([[0, 0, 0], [0, 0, 0]], [3, 4, 12]), 13)
  assert.equal(distanceToCable([[0, 0, 0]], [0, 0, 0]), Infinity)
})

test('earth-centered coordinates preserve camera height differences', () => {
  const point = earthCentered([8, 46, 2000])
  const camera = earthCentered([8, 46, 2750])
  assert.ok(Math.abs(distanceToCable([point, point], camera) - 750) < 1e-8)
})

test('keeps overview visible during loading and overlaps ready detail from 400 to 750 metres', () => {
  assert.deepEqual(liftVisibility(100, false), { overview: true, detail: true })
  assert.deepEqual(liftVisibility(399.99, true), { overview: false, detail: true })
  assert.deepEqual(liftVisibility(400, true), { overview: true, detail: true })
  assert.deepEqual(liftVisibility(749.99, true), { overview: true, detail: true })
  assert.deepEqual(liftVisibility(750, true), { overview: true, detail: false })
})

test('every lift type belongs to exactly one switch', () => {
  const kinds = LIFT_FILTERS.flatMap(filter => filter.kinds)
  assert.equal(new Set(kinds).size, 6)
  assert.equal(kinds.length, 6)
  assert.equal(liftType('rack_railway', 'Railway'), null)
  assert.equal(liftType('gondola', 'Eiger Express'), 'gondola3s')
})

test('normalizes live lift names and operating statuses', () => {
  assert.equal(normalizeLiftName('Wengen – Männlichen'), 'wengen mannlichen')
  assert.equal(normalizeLiftName('Schreckfeld - First'), 'schreckfeld first')
  assert.equal(normalizeLiftStatus('open'), 'open')
  assert.equal(normalizeLiftStatus('closed'), 'closed')
  assert.equal(normalizeLiftStatus('IN_PREPARATION'), 'unknown')
  assert.equal(normalizeLiftStatus('maintenance'), 'unknown')
  assert.equal(normalizeLiftStatus(null), 'unknown')
})

test('extracts and formats opening hours from official lift information', () => {
  const hours = extractLiftOpeningHours(`**Saisonzeiten**\n[Pistendaten](https://example.test/)\n\n**Betriebszeiten**\nTäglich 09:00 - 16:15 Uhr\n\n**Anlagetyp**\n4er Sesselbahn`)
  assert.equal(hours, 'Täglich 09:00 - 16:15 Uhr')

  const ascentDescent = extractLiftOpeningHours(`Betriebszeiten:\nBergfahrt: Täglich 08:15-16:15 Uhr\nTalfahrt: Täglich 08:15-16:30 Uhr\n\nBeförderungskapazität:\n800 Pers./h`)
  assert.equal(ascentDescent, 'Bergfahrt: Täglich 08:15-16:15 Uhr · Talfahrt: Täglich 08:15-16:30 Uhr')
})

test('names unnamed Mürren cable segments and provides area timetable fallbacks', () => {
  const gimmelwald = LIFT_SECTIONS.find(section => section.id === 'tlm-24991')
  const muerrenBirg = LIFT_SECTIONS.find(section => section.id === 'tlm-24992')
  assert.ok(gimmelwald)
  assert.ok(muerrenBirg)
  assert.equal(getLiftDisplayName(gimmelwald), 'Gimmelwald–Mürren')
  assert.equal(getLiftDisplayName(muerrenBirg), 'Mürren–Birg')
  assert.match(getLiftOpeningHours(gimmelwald), /08:21/)
  assert.match(getLiftOpeningHours(muerrenBirg), /15:10/)
})

test('closed lifts stop independently and resume without jumping', () => {
  const closed = { elapsed: 0, lastTime: null as number | null }
  const open = { elapsed: 0, lastTime: null as number | null }
  assert.equal(advanceLiftAnimation(closed, 10, 'open'), 0)
  assert.equal(advanceLiftAnimation(open, 10, 'unknown'), 0)
  assert.equal(advanceLiftAnimation(closed, 12, 'open'), 2)
  assert.equal(advanceLiftAnimation(open, 12, 'unknown'), 2)
  assert.equal(advanceLiftAnimation(closed, 13, 'closed'), null)
  assert.equal(advanceLiftAnimation(open, 20, 'open'), 10)
  assert.equal(advanceLiftAnimation(closed, 20, 'open'), 2)
  assert.equal(advanceLiftAnimation(closed, 21, 'open'), 3)
  assert.equal(advanceLiftAnimation(closed, 22, 'open', false), null)
  assert.equal(advanceLiftAnimation(closed, 30, 'unknown'), 3)
})

test('constructs cables and a closed moving cabin route over sampled terrain', () => {
  const plan = planLift('chair', [[8, 46], [8.002, 46], [8.004, 46]], [1000, 1100, 1200])
  fitHeights(plan, plan.samples.map(sample => 1000 + sample.x / plan.supports[2].x * 200))
  const cable = track(plan, 1)
  const loop = cabinLoop(plan)
  assert.ok(cable.length > plan.supports.length)
  assert.ok(loop.at(-1)!.s > 0)
  assert.deepEqual([loop[0].x, loop[0].y, loop[0].h], [loop.at(-1)!.x, loop.at(-1)!.y, loop.at(-1)!.h])
  const point = pointAt(loop, loop.at(-1)!.s / 2, { x: 0, y: 0, h: 0, angle: 0, s: 0 })
  assert.ok(Number.isFinite(point.h))
})

test('overview cable follows the fitted 3D centre line between lift stations', () => {
  const plan = planLift('chair', [[8, 46], [8.002, 46], [8.004, 46]], [1000, 1100, 1200])
  fitHeights(plan, plan.samples.map(sample => 1000 + sample.x / plan.supports[2].x * 200))
  const points = centreTrack(plan)
  const cable = track(plan, 1, -plan.spec.gauge / 2)
  assert.ok(points.length > 3)
  assert.deepEqual(points[0], [8, 46, plan.supports[0].top])
  assert.deepEqual(points.at(-1), [8.004, 46, plan.supports.at(-1)!.top])
  assert.equal(points[Math.floor(points.length / 2)][2], cable[Math.floor(cable.length / 2)].h)
})
