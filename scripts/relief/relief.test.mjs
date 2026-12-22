import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { writeArrayBuffer } from 'geotiff'
import sharp from 'sharp'
import { toLV95 } from './common.mjs'
import { tileRange } from './tiles.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
sharp.cache(false)

test('renders relief and bakes photo detail without touching existing tiles', { timeout: 120_000 }, async () => {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'firn-relief-test-'))
  try {
    fs.symlinkSync(path.join(root, 'node_modules'), path.join(project, 'node_modules'), 'junction')
    const scripts = path.join(project, 'scripts', 'relief')
    fs.mkdirSync(scripts, { recursive: true })
    for (const name of ['common.mjs', 'compose.mjs', 'photo.mjs', 'styles.mjs', 'terrain.mjs', 'tiles.mjs']) {
      fs.copyFileSync(path.join(root, 'scripts', 'relief', name), path.join(scripts, name))
    }

    const range = tileRange(16)
    const x = range.x0 + 1
    const y = range.y0 + 1
    const lon = (x + 0.5) / 2 ** 16 * 360 - 180
    const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + 0.5) / 2 ** 16))) * 180 / Math.PI
    const point = toLV95(lat, lon)
    const demDir = path.join(project, 'data', 'raw', 'alti2')
    fs.mkdirSync(demDir, { recursive: true })
    fs.mkdirSync(path.join(project, 'data', 'raw', 'vt'), { recursive: true })
    const heights = new Uint16Array(500 * 500)
    for (let i = 0; i < heights.length; i++) heights[i] = 1000 + Math.floor(i / 500) + i % 500
    const dem = Buffer.from(await writeArrayBuffer(heights, { width: 500, height: 500 }))
    for (let e = Math.floor(point.e / 1000) - 2; e <= Math.floor(point.e / 1000) + 2; e++) {
      for (let n = Math.floor(point.n / 1000) - 2; n <= Math.floor(point.n / 1000) + 2; n++) {
        fs.writeFileSync(path.join(demDir, `${e}-${n}.tif`), dem)
      }
    }
    const env = { ...process.env, RES: '2' }
    delete env.TILES_OUT
    const run = (script, args) => execFileSync(process.execPath, [path.join(scripts, script), ...args], {
      cwd: project,
      encoding: 'utf8',
      timeout: 90_000,
      stdio: ['ignore', 'pipe', 'pipe'],
      env,
    })
    run('tiles.mjs', ['--res', '2', '--styles', 'night', '--only', `${x},${y},${x},${y}`])
    const tile = path.join(project, 'public', 'tiles', 'relief-winter', '16', String(x), `${y}.webp`)
    assert.equal((await sharp(tile).metadata()).width, 256)
    assert.ok(fs.existsSync(path.join(project, 'public', 'tiles', 'relief-winter', '15', String(Math.floor(x / 2)), `${Math.floor(y / 2)}.webp`)))

    const r17 = tileRange(17)
    const x17 = r17.x0 + 1
    const y17 = r17.y0 + 1
    const base = path.join(project, 'public', 'tiles', 'relief-winter', '17', String(x17), `${y17}.webp`)
    fs.mkdirSync(path.dirname(base), { recursive: true })
    fs.copyFileSync(tile, base)
    const mapDir = path.join(project, 'public', 'data')
    fs.mkdirSync(mapDir, { recursive: true })
    await sharp(Buffer.alloc(16, 1), { raw: { width: 4, height: 4, channels: 1 } }).png().toFile(path.join(mapDir, 'terrain-cover.png'))
    await sharp(Buffer.alloc(48, 128), { raw: { width: 4, height: 4, channels: 3 } }).png().toFile(path.join(mapDir, 'terrain-shape.png'))
    const photoDir = path.join(project, 'data', 'raw', 'photo17', String(x17))
    fs.mkdirSync(photoDir, { recursive: true })
    const photo = Buffer.alloc(256 * 256 * 3)
    for (let i = 0; i < 256 * 256; i++) photo.fill((i + Math.floor(i / 256)) % 2 ? 80 : 180, i * 3, i * 3 + 3)
    await sharp(photo, { raw: { width: 256, height: 256, channels: 3 } }).jpeg({ quality: 95 }).toFile(path.join(photoDir, `${y17}.jpg`))
    const original = fs.readFileSync(base)
    const args = ['bake', '--styles', 'night', '--only', `${x17},${y17},${x17},${y17}`]
    run('photo.mjs', args)
    const baked = fs.readFileSync(base)
    assert.notDeepEqual(baked, original)
    run('photo.mjs', args)
    assert.deepEqual(fs.readFileSync(base), baked)
    run('tiles.mjs', ['--res', '2', '--styles', 'night', '--only', `${x},${y},${x},${y}`])
    assert.throws(() => run('photo.mjs', args), /plain relief cache is outdated/)
  } finally {
    fs.rmSync(project, { recursive: true, force: true, maxRetries: 8, retryDelay: 500 })
  }
})
