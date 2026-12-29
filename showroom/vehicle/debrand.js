// Take a maker's mark off a car where simply hiding a part is not enough: an emblem pressed
// into a panel, lettering modelled into a larger mesh, a crest moulded into a steering wheel.
import {
  BufferAttribute,
  CylinderGeometry,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  Vector3,
} from 'three'

// Run extra work on a car once it stands in its final place, so positions can be given in
// metres from the middle of the car: x to the side, y up, z towards the nose.
export function afterPrepare(preset, work) {
  const prepare = preset.prepare
  preset.prepare = async (root, bake, signal) => {
    const car = await prepare(root, bake, signal)
    root.updateMatrixWorld(true)
    work(root)
    return car
  }
}

// The baked shading keeps the shadow an emblem cast on the panel. Give the points inside the
// region the shading of the panel around it.
export function relight(mesh, inside, around) {
  const { position, studioAO } = mesh.geometry.attributes
  if (!studioAO) return
  const point = new Vector3(),
    spots = [],
    ring = []
  for (let i = 0; i < position.count; i++) {
    point.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld)
    if (inside(point)) spots.push(i)
    else if (around(point)) ring.push(studioAO.getX(i))
  }
  if (!ring.length) return
  const usual = ring.sort((a, b) => a - b)[ring.length >> 1]
  for (const i of spots) studioAO.setX(i, usual)
  studioAO.needsUpdate = true
}

// Solve a small set of linear equations by elimination. rows holds the matrix with the right
// hand side as its last column.
function solve(rows) {
  const n = rows.length
  for (let c = 0; c < n; c++) {
    let best = c
    for (let r = c + 1; r < n; r++) if (Math.abs(rows[r][c]) > Math.abs(rows[best][c])) best = r
    ;[rows[c], rows[best]] = [rows[best], rows[c]]
    for (let r = 0; r < n; r++) {
      if (r === c) continue
      const f = rows[r][c] / rows[c][c]
      for (let k = c; k <= n; k++) rows[r][k] -= f * rows[c][k]
    }
  }
  return rows.map((row, i) => row[n] / row[i])
}

// Fill the pocket an emblem was set into. The panel around it is fitted with a smooth sheet,
// folded along the middle of the car like the bonnet itself, and every point of the pocket is
// lifted on to that sheet. centre is in car coordinates, radius covers the whole pocket.
export function level(mesh, centre, radius) {
  const geometry = mesh.geometry,
    { position, normal } = geometry.attributes
  const point = new Vector3(),
    facing = new Vector3()
  const terms = (x, z) => {
    const u = Math.abs(x - centre.x) * 10,
      w = (z - centre.z) * 10
    return [1, u, w, u * u, u * w, w * w]
  }
  const near = []
  for (let i = 0; i < position.count; i++) {
    point.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld)
    const away = Math.hypot(point.x - centre.x, point.z - centre.z)
    if (away > radius * 1.5 || Math.abs(point.y - centre.y) > 0.12) continue
    facing.fromBufferAttribute(normal, i).transformDirection(mesh.matrixWorld)
    near.push({ i, away, up: facing.y, x: point.x, y: point.y, z: point.z })
  }
  // Fit, drop the points that lie off the sheet, and fit again. The pocket falls out first.
  let sheet,
    used = near.filter((v) => v.away > radius && v.up > 0.5)
  for (let pass = 0; pass < 4 && used.length > 12; pass++) {
    const rows = Array.from({ length: 6 }, () => new Array(7).fill(0))
    for (const v of used) {
      const t = terms(v.x, v.z)
      for (let r = 0; r < 6; r++) {
        for (let c = 0; c < 6; c++) rows[r][c] += t[r] * t[c]
        rows[r][6] += t[r] * v.y
      }
    }
    sheet = solve(rows)
    used = used.filter((v) => Math.abs(height(v.x, v.z) - v.y) < 0.004 / (pass + 1))
  }
  function height(x, z) {
    return terms(x, z).reduce((sum, t, k) => sum + t * sheet[k], 0)
  }
  if (!sheet) return
  // Compressed attributes are too coarse for a smooth highlight, so work on full precision.
  const plain = (attribute) => {
    const out = new Float32Array(attribute.count * 3)
    for (let i = 0; i < attribute.count; i++)
      point.fromBufferAttribute(attribute, i).toArray(out, i * 3)
    return out
  }
  const positions = plain(position),
    normals = plain(normal)
  const back = mesh.matrixWorld.clone().invert()
  const sunk = new Set()
  const e = 0.002
  const slope = (x, z) =>
    facing.set(
      -(height(x + e, z) - height(x - e, z)) / (2 * e),
      1,
      -(height(x, z + e) - height(x, z - e)) / (2 * e),
    )
  for (const { i, away, x, y, z } of near) {
    if (away > radius) continue
    // Full strength over the pocket, fading out towards the edge of the region.
    const share = 1 - smooth((away / radius - 0.8) / 0.2)
    if (away < radius * 0.7 && height(x, z) - y > 0.0015) sunk.add(i)
    point.set(x, y + (height(x, z) - y) * share, z)
    point.applyMatrix4(back).toArray(positions, i * 3)
    slope(x, z).transformDirection(back)
    point
      .fromArray(normals, i * 3)
      .lerp(facing, share)
      .normalize()
      .toArray(normals, i * 3)
  }
  // The emblem was the floor of its pocket, so there is a hole now. Close it with a patch of
  // the same sheet, a hair below the panel so the two never fight over a pixel.
  const rings = 14,
    turns = 48,
    first = position.count,
    extra = 1 + rings * turns
  const grown = (values) => {
    const out = new values.constructor(values.length + (extra * values.length) / first)
    out.set(values)
    return out
  }
  const allPositions = grown(positions),
    allNormals = grown(normals)
  const triangles = []
  for (let v = 0; v < extra; v++) {
    const ring = v ? 1 + Math.floor((v - 1) / turns) : 0,
      turn = v ? (v - 1) % turns : 0
    const r = (radius * 0.75 * ring) / rings,
      angle = (turn / turns) * Math.PI * 2
    const x = centre.x + Math.cos(angle) * r,
      z = centre.z + Math.sin(angle) * r
    point.set(x, height(x, z) - 0.0004, z).applyMatrix4(back)
    point.toArray(allPositions, (first + v) * 3)
    slope(x, z)
      .transformDirection(back)
      .toArray(allNormals, (first + v) * 3)
    if (!v) continue
    const beside = first + 1 + (ring - 1) * turns + ((turn + 1) % turns)
    if (ring === 1) triangles.push(first, beside, first + v)
    else
      triangles.push(
        first + v - turns,
        beside,
        first + v,
        first + v - turns,
        beside - turns,
        beside,
      )
  }
  // Every other attribute grows along, so the patch is shaded like the rest of the panel.
  for (const [name, attribute] of Object.entries(geometry.attributes)) {
    if (name === 'position' || name === 'normal') continue
    const size = attribute.itemSize,
      values = new attribute.array.constructor((first + extra) * size)
    for (let i = 0; i < first; i++)
      for (let k = 0; k < size; k++)
        values[i * size + k] =
          attribute.array[
            attribute.isInterleavedBufferAttribute
              ? i * attribute.data.stride + attribute.offset + k
              : i * size + k
          ]
    geometry.setAttribute(name, new BufferAttribute(values, size, attribute.normalized))
  }
  // The walls of the pocket would lie folded in the panel. The patch covers them, so drop them.
  const keep = [],
    { array } = geometry.index
  for (let t = 0; t < array.length; t += 3)
    if (!sunk.has(array[t]) && !sunk.has(array[t + 1]) && !sunk.has(array[t + 2]))
      keep.push(array[t], array[t + 1], array[t + 2])
  geometry.setIndex([...keep, ...triangles])
  geometry.setAttribute('position', new BufferAttribute(allPositions, 3))
  geometry.setAttribute('normal', new BufferAttribute(allNormals, 3))
  geometry.computeBoundingBox()
  geometry.computeBoundingSphere()
  relight(
    mesh,
    (p) => p.distanceTo(centre) < radius,
    (p) => p.distanceTo(centre) < radius * 1.5,
  )
}
const smooth = (t) => {
  t = Math.min(1, Math.max(0, t))
  return t * t * (3 - 2 * t)
}

// Remove the triangles of a mesh that lie wholly inside a region given in car coordinates.
export function cut(mesh, inside) {
  const geometry = mesh.geometry,
    position = geometry.attributes.position,
    index = geometry.index
  const point = new Vector3()
  const within = (i) =>
    inside(point.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld))
  const keep = []
  for (let t = 0; t < index.count; t += 3) {
    const a = index.getX(t),
      b = index.getX(t + 1),
      c = index.getX(t + 2)
    if (!(within(a) && within(b) && within(c))) keep.push(a, b, c)
  }
  geometry.setIndex(keep)
}

// Lay a plain dark cap over a crest that is moulded into a part. at and normal are in car
// coordinates, radius in metres.
export function cap(root, at, normal, radius) {
  const disc = new Mesh(
    new CylinderGeometry(radius, radius * 1.06, 0.006, 48),
    new MeshStandardMaterial({ color: 0x15171a, roughness: 0.62 }),
  )
  disc.name = 'plain_cap'
  const facing = new Vector3(...normal).normalize()
  disc.position.set(...at)
  disc.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), facing)
  // The cap is given in car coordinates. Carry it into the frame of the model.
  root.updateMatrixWorld(true)
  const scale = new Vector3().setFromMatrixScale(root.matrixWorld)
  const turn = new Quaternion().setFromRotationMatrix(root.matrixWorld).invert()
  root.worldToLocal(disc.position)
  disc.quaternion.premultiply(turn)
  disc.scale.setScalar(1 / scale.x)
  disc.castShadow = disc.receiveShadow = true
  root.add(disc)
  return disc
}
