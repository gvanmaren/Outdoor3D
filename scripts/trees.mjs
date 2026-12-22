import fs from 'node:fs'
import path from 'node:path'
import { ROOT, toWGS84 } from './relief/common.mjs'

const input = path.join(ROOT, 'public', 'tiles', 'trees')
const output = path.join(ROOT, 'public', 'tree-points')
const index = []
fs.mkdirSync(output, { recursive: true })

// Firn skips empty species in each GLB. Identify them by their shared far-model
// position offsets, not the order of the nodes that happen to be present.
const species = new Map([[0, 'spruce'], [6600, 'larch'], [11520, 'broadleaf']])

for (const file of fs.readdirSync(input).sort()) {
  const match = /^(\d+)-(\d+)\.glb$/.exec(file)
  if (!match) continue
  const id = path.basename(file, '.glb')
  const { lon, lat } = toWGS84(Number(match[1]) * 1000 + 500, Number(match[2]) * 1000 + 500)
  const bytes = fs.readFileSync(path.join(input, file))
  const end = 20 + bytes.readUInt32LE(12)
  const gltf = JSON.parse(bytes.toString('utf8', 20, end))
  if (gltf.asset.generator !== 'firn trees' || gltf.buffers[1].uri !== 'models-far.bin') {
    throw new Error(`Unexpected tree format in ${file}`)
  }
  function vectors(i) {
    const a = gltf.accessors[i]
    const view = gltf.bufferViews[a.bufferView]
    if (view.buffer !== 0 || a.componentType !== 5126 || a.type !== 'VEC3' || view.byteStride || a.byteOffset || view.byteLength !== a.count * 12) {
      throw new Error(`Unexpected instance data in ${file}`)
    }
    return new Float32Array(bytes.buffer, bytes.byteOffset + end + 8 + view.byteOffset, a.count * 3)
  }
  // Invert the local east/up/-north coordinates from Firn's tile builder.
  const p = lat * Math.PI / 180
  const kx = 111412.84 * Math.cos(p) - 93.5 * Math.cos(3 * p)
  const ky = 111132.954 - 559.822 * Math.cos(2 * p) + 1.175 * Math.cos(4 * p)
  const features = []
  for (const node of gltf.nodes) {
    const position = gltf.meshes[node.mesh].primitives[0].attributes.POSITION
    const model = gltf.bufferViews[gltf.accessors[position].bufferView]
    const kind = species.get(model.byteOffset)
    if (!kind || model.buffer !== 1) throw new Error(`Unknown tree model in ${file}`)
    const attrs = node.extensions.EXT_mesh_gpu_instancing.attributes
    const t = vectors(attrs.TRANSLATION)
    const scale = vectors(attrs.SCALE)
    if (t.length !== scale.length) throw new Error(`Mismatched instance counts in ${file}`)
    for (let i = 0; i < t.length; i += 3) {
      const coordinates = [lon + t[i] / kx, lat - t[i + 2] / ky].map(v => Number(v.toFixed(7)))
      const height = Number(scale[i + 1].toFixed(1))
      if (!coordinates.every(Number.isFinite) || !Number.isFinite(height) || height <= 0) throw new Error(`Invalid tree in ${file}`)
      features.push({ type: 'Feature', geometry: { type: 'Point', coordinates }, properties: { kind, height } })
    }
  }
  fs.writeFileSync(path.join(output, `${id}.geojson`), JSON.stringify({ type: 'FeatureCollection', features }))
  index.push({ id, lon, lat, count: features.length })
}
if (!index.length) throw new Error('No Firn tree tiles found')
fs.writeFileSync(path.join(output, 'index.json'), JSON.stringify(index))
console.log(`Extracted ${index.reduce((sum, tile) => sum + tile.count, 0)} trees in ${index.length} tiles`)
