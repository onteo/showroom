// Store dirt, foam and water in a voxel volume around the car. The volume is independent of the
// mesh layout, so every vehicle shares one shader patch and no asset needs wash-specific UVs.
import * as T from 'three'
import { tuning } from './tuning.js'

const DIRT = 0,
  FOAM = 1,
  WET = 2,
  // A coat of wax, ceramic or tyre dressing.
  SHINE = 3
// Water alone leaves a traffic film behind. Only soaped voxels rinse completely.
const FILM = 38
const REACHABLE = 0.94

function hash(x, y, z) {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295
}
function valueNoise(x, y, z) {
  const ix = Math.floor(x),
    iy = Math.floor(y),
    iz = Math.floor(z)
  const fx = x - ix,
    fy = y - iy,
    fz = z - iz
  const u = fx * fx * (3 - 2 * fx),
    v = fy * fy * (3 - 2 * fy),
    w = fz * fz * (3 - 2 * fz)
  const mix = (a, b, t) => a + (b - a) * t
  return mix(
    mix(
      mix(hash(ix, iy, iz), hash(ix + 1, iy, iz), u),
      mix(hash(ix, iy + 1, iz), hash(ix + 1, iy + 1, iz), u),
      v,
    ),
    mix(
      mix(hash(ix, iy, iz + 1), hash(ix + 1, iy, iz + 1), u),
      mix(hash(ix, iy + 1, iz + 1), hash(ix + 1, iy + 1, iz + 1), u),
      v,
    ),
    w,
  )
}

// Mark every voxel that a triangle of the car passes through.
function voxelize(root, min, h, nx, ny, nz) {
  const occupied = new Uint8Array(nx * ny * nz)
  const a = new T.Vector3(),
    b = new T.Vector3(),
    c = new T.Vector3()
  const mark = (x, y, z) => {
    const i = Math.floor((x - min.x) / h),
      j = Math.floor((y - min.y) / h),
      k = Math.floor((z - min.z) / h)
    if (i >= 0 && j >= 0 && k >= 0 && i < nx && j < ny && k < nz)
      occupied[i + nx * (j + ny * k)] = 1
  }
  root.traverse((node) => {
    if (!node.isMesh || !node.visible) return
    const material = [node.material].flat()
    // Painted shadows under the car are not a surface anyone can wash.
    if (material.every((m) => m.defines?.SHADOW_DECAL)) return
    const position = node.geometry.attributes.position
    const world = new Float32Array(position.count * 3)
    for (let i = 0; i < position.count; i++) {
      a.fromBufferAttribute(position, i).applyMatrix4(node.matrixWorld)
      world[i * 3] = a.x
      world[i * 3 + 1] = a.y
      world[i * 3 + 2] = a.z
    }
    const index = node.geometry.index
    const count = index ? index.count : position.count
    for (let t = 0; t < count; t += 3) {
      a.fromArray(world, (index ? index.getX(t) : t) * 3)
      b.fromArray(world, (index ? index.getX(t + 1) : t + 1) * 3)
      c.fromArray(world, (index ? index.getX(t + 2) : t + 2) * 3)
      const edge = Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a))
      // Sample at slightly under one voxel so a large panel leaves no holes.
      const n = Math.min(160, Math.ceil(edge / (h * 0.7)))
      for (let i = 0; i <= n; i++)
        for (let j = 0; j <= n - i; j++) {
          const u = i / n,
            v = j / n,
            w = 1 - u - v
          mark(
            a.x * u + b.x * v + c.x * w,
            a.y * u + b.y * v + c.y * w,
            a.z * u + b.z * v + c.z * w,
          )
        }
    }
  })
  return occupied
}

/**
 * Build the wash volume for a prepared vehicle. The returned grid outlives the viewer so a cached
 * car keeps its progress when the user switches models and comes back.
 */
export function createGrid(root) {
  const began = performance.now()
  root.updateMatrixWorld(true)
  const bounds = new T.Box3().setFromObject(root, true)
  const extent = bounds.getSize(new T.Vector3())
  const h = Math.max(0.02, Math.max(extent.x, extent.y, extent.z) / 250)
  bounds.expandByScalar(h * 3)
  const min = bounds.min.clone()
  const size = bounds.getSize(new T.Vector3())
  const nx = Math.ceil(size.x / h),
    ny = Math.ceil(size.y / h),
    nz = Math.ceil(size.z / h)
  size.set(nx * h, ny * h, nz * h)
  const count = nx * ny * nz
  const occupied = voxelize(root, min, h, nx, ny, nz)
  const at = (i, j, k) => i + nx * (j + ny * k)

  // The shell is what an observer outside the car can reach: the first surface met from each
  // side, from the front and rear, and from above. Progress is measured on these voxels only.
  const shell = new Uint8Array(count)
  const sweep = (na, nb, nc, cell, both) => {
    for (let p = 0; p < na; p++)
      for (let q = 0; q < nb; q++) {
        for (let r = 0; r < nc; r++) {
          const i = cell(p, q, r)
          if (occupied[i]) {
            shell[i] = 1
            break
          }
        }
        if (!both) continue
        for (let r = nc - 1; r >= 0; r--) {
          const i = cell(p, q, r)
          if (occupied[i]) {
            shell[i] = 1
            break
          }
        }
      }
  }
  sweep(ny, nz, nx, (j, k, i) => at(i, j, k), true)
  sweep(nx, ny, nz, (i, j, k) => at(i, j, k), true)
  // Top down only. Nobody washes the underside in a showroom.
  sweep(nx, nz, ny, (i, k, r) => at(i, ny - 1 - r, k), false)

  // Dirt lives a couple of voxels around the shell so trilinear sampling on the real surface
  // never reads an empty neighbour, while seats and engine bays stay clean.
  let region = shell
  for (let pass = 0; pass < 2; pass++) {
    const next = new Uint8Array(region)
    for (let k = 1; k < nz - 1; k++)
      for (let j = 1; j < ny - 1; j++)
        for (let i = 1; i < nx - 1; i++) {
          const c = at(i, j, k)
          if (region[c]) continue
          if (
            region[c - 1] ||
            region[c + 1] ||
            region[c - nx] ||
            region[c + nx] ||
            region[c - nx * ny] ||
            region[c + nx * ny]
          )
            next[c] = 1
        }
    region = next
  }
  const data = new Uint8Array(count * 4)
  // Which voxels have had real lather on them. Only those rinse completely.
  const soapy = new Uint8Array(count)
  const grid = { min, size, h, nx, ny, nz, occupied, shell, region, data, soapy, cells: 0 }
  for (let i = 0; i < count; i++) grid.cells += shell[i]
  soil(grid)
  grid.buildMs = Math.round(performance.now() - began)
  return grid
}

// Road film everywhere, heavier mud low on the body and in random patches.
export function soil(grid, grime = 1) {
  const { nx, ny, nz, h, region, shell, data, size } = grid
  let dirt = 0,
    film = 0
  for (let k = 0; k < nz; k++)
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const c = i + nx * (j + ny * k)
        const o = c * 4
        data[o] = data[o + 1] = data[o + 2] = data[o + 3] = 0
        if (!region[c]) continue
        const height = (j * h) / size.y
        const low = 1 - T.MathUtils.smoothstep(height, 0.12, 0.62)
        const patch = valueNoise(i * h * 3.1, j * h * 3.1, k * h * 3.1)
        const fine = valueNoise(i * h * 11, j * h * 11, k * h * 11)
        const level = 0.34 + 0.42 * low + 0.5 * (patch - 0.5) + 0.16 * (fine - 0.5)
        data[o] = Math.round(255 * T.MathUtils.clamp(level * grime, 0.12, 1))
        if (shell[c]) {
          dirt += data[o]
          film += Math.min(data[o], FILM)
        }
      }
  grid.initial = dirt
  grid.film = film
  grid.sums = [dirt, 0, 0, 0]
  grid.tyreShine = 0
  grid.soapy.fill(0)
  grid.soaped = 0
  grid.marks = undefined
  grid.stage = 0
  grid.lathered = false
  grid.floor?.fill(0)
}

// Walk the pointer ray through the occupancy grid. This replaces a triangle raycast, which
// would need an acceleration structure for cars with more than a million triangles.
const local = new T.Vector3()
export function trace(grid, origin, direction, out) {
  const { min, h, nx, ny, nz, occupied } = grid
  const n = [nx, ny, nz]
  local.copy(origin).sub(min).divideScalar(h)
  const o = [local.x, local.y, local.z],
    d = [direction.x, direction.y, direction.z]
  let t0 = 0,
    t1 = Infinity
  for (let a = 0; a < 3; a++) {
    if (Math.abs(d[a]) < 1e-9) {
      if (o[a] < 0 || o[a] >= n[a]) return false
      continue
    }
    const near = -o[a] / d[a],
      far = (n[a] - o[a]) / d[a]
    t0 = Math.max(t0, Math.min(near, far))
    t1 = Math.min(t1, Math.max(near, far))
  }
  if (t0 > t1) return false
  t0 += 1e-4
  const cell = [0, 0, 0],
    step = [0, 0, 0],
    next = [0, 0, 0],
    delta = [0, 0, 0]
  for (let a = 0; a < 3; a++) {
    const p = o[a] + d[a] * t0
    cell[a] = Math.min(n[a] - 1, Math.max(0, Math.floor(p)))
    step[a] = d[a] > 0 ? 1 : -1
    delta[a] = Math.abs(d[a]) < 1e-9 ? Infinity : Math.abs(1 / d[a])
    next[a] =
      Math.abs(d[a]) < 1e-9
        ? Infinity
        : t0 + (d[a] > 0 ? cell[a] + 1 - p : p - cell[a]) / Math.abs(d[a])
  }
  let t = t0
  for (let guard = nx + ny + nz + 3; guard > 0; guard--) {
    if (occupied[cell[0] + nx * (cell[1] + ny * cell[2])]) {
      out
        .copy(direction)
        .multiplyScalar(t * h)
        .add(origin)
      return true
    }
    const a = next[0] < next[1] ? (next[0] < next[2] ? 0 : 2) : next[1] < next[2] ? 1 : 2
    t = next[a]
    next[a] += delta[a]
    cell[a] += step[a]
    if (cell[a] < 0 || cell[a] >= n[a] || t > t1) return false
  }
  return false
}

// Estimate which way the surface faces at a point from the empty voxels around it.
export function facing(grid, point, out) {
  const { min, h, nx, ny, nz, occupied } = grid
  const ci = Math.floor((point.x - min.x) / h),
    cj = Math.floor((point.y - min.y) / h),
    ck = Math.floor((point.z - min.z) / h)
  out.set(0, 0, 0)
  for (let k = -3; k <= 3; k++)
    for (let j = -3; j <= 3; j++)
      for (let i = -3; i <= 3; i++) {
        const x = ci + i,
          y = cj + j,
          z = ck + k
        const solid =
          x >= 0 &&
          y >= 0 &&
          z >= 0 &&
          x < nx &&
          y < ny &&
          z < nz &&
          occupied[x + nx * (y + ny * z)]
        if (!solid) {
          out.x += i
          out.y += j
          out.z += k
        }
      }
  return out.lengthSq() > 0 ? out.normalize() : out.set(0, 1, 0)
}

/**
 * Apply one tool for one frame around a world-space point. Returns the touched voxel box, or
 * undefined when the brush lies outside the volume.
 */
export function brush(grid, point, radius, tool, amount) {
  const { min, h, nx, ny, nz, region, shell, data, sums, soapy } = grid
  const cx = (point.x - min.x) / h,
    cy = (point.y - min.y) / h,
    cz = (point.z - min.z) / h
  const r = radius / h
  // Water does not stop at the edge of the jet. It spreads a little to every side and sheets
  // down the panel, and it takes lather and loosened dirt with it all the way.
  const wide = tool === 'water' ? r * 1.6 : r,
    run = tool === 'water' ? 0.7 / h : 0
  const x0 = Math.max(0, Math.floor(cx - wide)),
    x1 = Math.min(nx - 1, Math.ceil(cx + wide))
  const y0 = Math.max(0, Math.floor(cy - wide - run)),
    y1 = Math.min(ny - 1, Math.ceil(cy + wide))
  const z0 = Math.max(0, Math.floor(cz - wide)),
    z1 = Math.min(nz - 1, Math.ceil(cz + wide))
  if (x0 > x1 || y0 > y1 || z0 > z1) return
  // Dirt and lather taken off in this call, so the caller can colour the run-off.
  let removed = 0,
    rinsed = 0
  for (let k = z0; k <= z1; k++)
    for (let j = y0; j <= y1; j++)
      for (let i = x0; i <= x1; i++) {
        const c = i + nx * (j + ny * k)
        if (!region[c]) continue
        const dx = i + 0.5 - cx,
          dy = j + 0.5 - cy,
          dz = k + 0.5 - cz
        const q = (dx * dx + dy * dy + dz * dz) / (r * r)
        if (q >= 1 && tool !== 'water') continue
        const o = c * 4
        const strength = amount * (1 - q) * 255
        const counted = shell[c]
        const set = (channel, value) => {
          value = Math.max(0, Math.min(255, Math.round(value)))
          if (counted) sums[channel] += value - data[o + channel]
          data[o + channel] = value
        }
        if (q >= 1) {
          // Outside the jet: the run-off. It is weaker, but it reaches much further down.
          const flat = (dx * dx + dz * dz) / (wide * wide),
            drop = dy > 0 ? dy / wide : -dy / (wide + run)
          if (flat >= 1 || drop >= 1) continue
          const flow = amount * (1 - flat) * (1 - drop) * 255
          const lather = data[o + FOAM]
          if (lather) {
            set(FOAM, lather - Math.max(1, flow * 6))
            rinsed += lather - data[o + FOAM]
          }
          // Loose dirt goes with the run-off too. Only the film waits for the lather.
          const before = data[o + DIRT],
            soaped = soapy[c] > 0,
            least = soaped ? 0 : Math.min(before, FILM)
          if (before > least) {
            set(DIRT, Math.max(least, before - Math.max(1, flow * (soaped ? 5 : 3.2))))
            removed += before - data[o + DIRT]
          }
          set(WET, 255)
        } else if (tool === 'water') {
          const soaped = soapy[c] > 0
          // Rinsing carries away the loosened dirt together with the foam.
          const floor = soaped ? 0 : Math.min(data[o + DIRT], FILM)
          const before = data[o + DIRT]
          // One pass at an easy pace clears the middle of its band.
          set(DIRT, Math.max(floor, before - strength * (soaped ? 11 : 7.5)))
          removed += before - data[o + DIRT]
          const lather = data[o + FOAM]
          set(FOAM, lather - strength * 9)
          rinsed += lather - data[o + FOAM]
          set(WET, 255)
        } else if (tool === 'foam') {
          set(FOAM, data[o + FOAM] + strength * 4.6)
          grid.lathered = true
          set(WET, 255)
          // A light mist of foam loosens nothing. The film lifts only under real lather.
          if (data[o + FOAM] >= 70 && !soapy[c]) {
            if (counted) grid.soaped++
            soapy[c] = 1
          }
        } else if (tool === 'wax' || tool === 'ceramic' || tool === 'tyre') {
          // Dressing goes on the tyres and nowhere else. Wax and ceramic go on everything
          // but the tyres. Neither takes on a dirty or lathered surface, and wax never
          // builds as deep a gloss as ceramic.
          const rubber = grid.tyres?.[c] === 1
          if ((tool === 'tyre') !== rubber || data[o + DIRT] > 70 || data[o + FOAM] > 30) continue
          const had = data[o + SHINE],
            most = tool === 'wax' ? 150 : 255
          const now = Math.max(had, Math.min(most, Math.round(had + strength * 16)))
          data[o + SHINE] = now
          if (counted) {
            if (rubber) grid.tyreShine += now - had
            else sums[SHINE] += now - had
          }
        } else if (tool === 'dry') {
          // Air moves foam poorly. Rinse first.
          set(WET, data[o + WET] - strength * 5)
        }
      }
  return { x0, y0, z0, x1, y1, z1, removed, rinsed }
}

// Work out where lather goes. The top of the car (bonnet, windscreen, roof) is treated as a
// skin: one value per column of voxels, flowing over the height map of the car. Anything below
// that skin is a wall, where lather drops from voxel to voxel. Storing the skin per voxel would
// show the voxel layers as bands wherever a shallow panel cuts through them.
function drainage(grid) {
  const { nx, ny, nz, region, occupied, h } = grid
  const layer = nx * ny
  // Height of the car's upper surface in every column, or -1 beside the car.
  const top = new Int16Array(nx * nz).fill(-1)
  for (let k = 0; k < nz; k++)
    for (let i = 0; i < nx; i++)
      for (let j = ny - 1; j >= 0; j--)
        if (occupied[i + nx * (j + ny * k)]) {
          top[i + nx * k] = j
          break
        }
  const columnAt = new Int32Array(nx * nz).fill(-1),
    skinned = new Uint8Array(nx * ny * nz)
  const place = [],
    members = [],
    start = [0]
  for (let k = 0; k < nz; k++)
    for (let i = 0; i < nx; i++) {
      const here = top[i + nx * k]
      if (here < 0) continue
      const from = members.length
      for (let j = Math.max(0, here - 2); j < Math.min(ny, here + 3); j++) {
        const c = i + nx * (j + ny * k)
        if (region[c]) {
          members.push(c)
          skinned[c] = 1
        }
      }
      if (members.length === from) continue
      columnAt[i + nx * k] = start.length - 1
      place.push(i, k)
      start.push(members.length)
    }
  const count = start.length - 1
  // Per column: the column it drains into, -1 for the floor, -2 for nowhere, or a wall voxel
  // c stored as -(c + 10).
  const into = new Int32Array(count).fill(-2),
    pace = new Float32Array(count)
  const inside = (x, z) => x >= 0 && z >= 0 && x < nx && z < nz
  for (let id = 0; id < count; id++) {
    const i = place[id * 2],
      k = place[id * 2 + 1],
      here = top[i + nx * k]
    // Lather runs a little faster in some places than in others.
    pace[id] = 0.7 + 0.6 * valueNoise(i * h * 4, 0, k * h * 4)
    // Read the slope over a hand's width, not from the next voxel, so a shallow windscreen
    // still knows which way is down. Then step to one of the eight neighbours, chosen by a
    // fixed dither so the average heading is the true one.
    const level = (x, z) => {
      const t = inside(x, z) ? top[x + nx * z] : -1
      return Math.max(here - 8, Math.min(here + 8, t < 0 ? here - 8 : t))
    }
    const gx = level(i - 5, k) - level(i + 5, k),
      gz = level(i, k - 5) - level(i, k + 5)
    const steep = Math.max(Math.abs(gx), Math.abs(gz))
    const under = here - 3 >= 0 ? i + nx * (here - 3 + ny * k) : -1
    const wall = under >= 0 && region[under] ? -(under + 10) : 0
    if (steep > 0) {
      let di = hash(i, 3, k) * steep < Math.abs(gx) ? Math.sign(gx) : 0,
        dk = hash(k, 11, i) * steep < Math.abs(gz) ? Math.sign(gz) : 0
      if (!di && !dk) {
        if (Math.abs(gx) > Math.abs(gz)) di = Math.sign(gx)
        else dk = Math.sign(gz)
      }
      const x = i + di,
        z = k + dk
      const low = inside(x, z) ? top[x + nx * z] : -1,
        next = low >= 0 ? columnAt[x + nx * z] : -1
      const fall = here - low
      if (next >= 0 && fall >= -1 && fall <= 3) into[id] = next
      // Over an edge: down the panel underneath, on to a lower part of the car, or off it.
      else if (wall) into[id] = wall
      else if (next >= 0 && fall > 3) into[id] = next
      else if (low < 0) into[id] = -1
    } else {
      // Dead level, as on a roof: spread towards the nearer edge of the car.
      const sx = i >= nx / 2 ? 1 : -1,
        sz = k >= nz / 2 ? 1 : -1
      const a = inside(i + sx, k) ? columnAt[i + sx + nx * k] : -1,
        b = inside(i, k + sz) ? columnAt[i + nx * (k + sz)] : -1
      into[id] = a >= 0 ? a : b >= 0 ? b : wall || -2
    }
  }
  // Wall voxels, listed from the sills up so one step moves lather one voxel.
  const cells = [],
    falls = [],
    lanes = []
  for (let j = 0; j < ny; j++)
    for (let k = 0; k < nz; k++)
      for (let i = 0; i < nx; i++) {
        const c = i + nx * (j + ny * k)
        if (!region[c] || skinned[c]) continue
        let to = -2
        if (j > 0 && region[c - nx]) to = c - nx
        else {
          let open = true
          for (let y = j - 1; y >= 0 && open; y--) if (occupied[c - nx * (j - y)]) open = false
          if (open) to = -1
          else if (j > 0) {
            const sides = [c - nx - 1, c - nx + 1, c - nx - layer, c - nx + layer]
            const first = (i * 7 + k * 13 + j) & 3
            for (let n = 0; n < 4; n++) {
              const side = sides[(first + n) & 3]
              if (i > 0 && i < nx - 1 && k > 0 && k < nz - 1 && region[side]) {
                to = side
                break
              }
            }
          }
        }
        cells.push(c)
        falls.push(to)
        lanes.push(0.7 + 0.6 * valueNoise(i * h * 4, j * h * 4, k * h * 4))
      }
  return {
    cells: Int32Array.from(cells),
    falls: Int32Array.from(falls),
    lanes: Float32Array.from(lanes),
    columnAt,
    top,
    place: Int32Array.from(place),
    members: Int32Array.from(members),
    start: Int32Array.from(start),
    into,
    pace,
    depth: new Uint8Array(count),
    next: new Int16Array(count),
  }
}

// Lather runs almost like water. Weight still drives it, so a heavy clump outruns the coat
// under it, and only a thin film (under 30) clings where it is.
const slide = (foam, pace) =>
  foam < 30 ? 0 : Math.round(pace * tuning.lather * (foam * 0.06 + (foam / 255) ** 2 * 50))

/**
 * Let the lather creep down one step. Returns the changed voxel box and the places where foam
 * left the body, as x, y, z, amount groups, or undefined when no foam moved.
 */
export function sag(grid) {
  if (!grid.lathered) return
  const { nx, ny, nz, min, h, data, shell, sums } = grid
  const drains = (grid.drains ??= drainage(grid))
  const { cells, falls, lanes, columnAt, place, members, start, into, pace, depth, next } = drains
  const layer = nx * ny
  let x0 = Infinity,
    y0 = Infinity,
    z0 = Infinity,
    x1 = -1,
    y1 = -1,
    z1 = -1,
    any = false
  const drips = []
  // Write one voxel, keeping the running totals and the changed box in step.
  const put = (c, value) => {
    const o = c * 4 + FOAM
    if (data[o] === value) return
    if (shell[c]) sums[FOAM] += value - data[o]
    data[o] = value
    if (value >= 70 && !grid.soapy[c]) {
      grid.soapy[c] = 1
      if (shell[c]) grid.soaped++
    }
    const i = c % nx,
      j = Math.floor(c / nx) % ny,
      k = Math.floor(c / layer)
    if (i < x0) x0 = i
    if (i > x1) x1 = i
    if (j < y0) y0 = j
    if (j > y1) y1 = j
    if (k < z0) z0 = k
    if (k > z1) z1 = k
  }
  const drip = (i, j, k, amount) =>
    drips.push(min.x + (i + 0.5) * h, min.y + j * h, min.z + (k + 0.5) * h, amount)

  // The skin. A column is as foamy as its foamiest voxel, which also evens out what the
  // brush left through the thickness of the skin.
  const count = into.length
  for (let id = 0; id < count; id++) {
    let most = 0
    for (let m = start[id]; m < start[id + 1]; m++)
      if (data[members[m] * 4 + FOAM] > most) most = data[members[m] * 4 + FOAM]
    depth[id] = next[id] = most
    if (most) any = true
  }
  for (let id = 0; id < count; id++) {
    let foam = depth[id]
    if (foam < 1) continue
    const i = place[id * 2],
      k = place[id * 2 + 1]
    // Lather is sticky. It closes a gap that has lather on its far side too, so a coat stays
    // in one piece without creeping outwards.
    if (foam >= 60)
      for (let side = 0; side < 4; side++) {
        const dx = side === 0 ? 1 : side === 1 ? -1 : 0,
          dz = side === 2 ? 1 : side === 3 ? -1 : 0
        const x = i + 2 * dx,
          z = k + 2 * dz
        if (x < 0 || z < 0 || x >= nx || z >= nz) continue
        const beside = columnAt[i + dx + nx * (k + dz)],
          far = columnAt[x + nx * z]
        if (beside < 0 || far < 0 || depth[far] < 60) continue
        const give = Math.round((foam - depth[beside]) * 0.1)
        if (give < 4) continue
        next[beside] += give
        next[id] -= give
        foam -= give
      }
    const to = into[id]
    let moved = to === -2 ? 0 : slide(foam, pace[id])
    if (moved < 1) continue
    if (to >= 0) moved = Math.min(moved, Math.max(0, 255 - next[to]))
    else if (to < -2) {
      const wall = -to - 10
      moved = Math.min(moved, 255 - data[wall * 4 + FOAM])
      if (moved > 0) put(wall, data[wall * 4 + FOAM] + moved)
    } else drip(i, drains.top[i + nx * k], k, moved)
    if (moved < 1) continue
    if (to >= 0) next[to] += moved
    next[id] -= moved
  }
  for (let id = 0; id < count; id++) {
    if (!depth[id] && next[id] <= 0) continue
    const value = Math.max(0, Math.min(255, next[id]))
    for (let m = start[id]; m < start[id + 1]; m++) put(members[m], value)
  }

  // The walls.
  for (let n = 0; n < cells.length; n++) {
    const c = cells[n],
      foam = data[c * 4 + FOAM]
    if (foam < 1) continue
    any = true
    const to = falls[n]
    let moved = to === -2 ? 0 : slide(foam, lanes[n])
    if (moved < 1) continue
    if (to >= 0) {
      moved = Math.min(moved, 255 - data[to * 4 + FOAM])
      if (moved < 1) continue
      put(to, data[to * 4 + FOAM] + moved)
    } else drip(c % nx, Math.floor(c / nx) % ny, Math.floor(c / layer), moved)
    put(c, foam - moved)
  }
  grid.lathered = any
  if (x1 < 0) return
  return { x0, y0, z0, x1, y1, z1: Math.min(nz - 1, z1), drips }
}

// Mark the voxels that belong to the tyres: close to an axle and out at the side of the car.
// track is how far the wheels sit from the centre line, front and rear where the axles are.
export function markTyres(grid, track, front, rear) {
  if (grid.tyres) return
  const { nx, ny, nz, min, h, region, shell } = grid
  const tyres = new Uint8Array(nx * ny * nz)
  let count = 0
  for (let k = 0; k < nz; k++) {
    const z = min.z + (k + 0.5) * h
    const axle = Math.min(Math.abs(z - front), Math.abs(z + rear))
    if (axle > 0.42) continue
    for (let j = 0; j < ny; j++) {
      const y = min.y + (j + 0.5) * h
      if (Math.hypot(axle, y - 0.35) > 0.42) continue
      for (let i = 0; i < nx; i++) {
        const c = i + nx * (j + ny * k)
        if (!region[c] || Math.abs(min.x + (i + 0.5) * h) < track - 0.2) continue
        tyres[c] = 1
        count += shell[c]
      }
    }
  }
  grid.tyres = tyres
  grid.tyreCells = count
}

export function progress(grid) {
  const { sums, initial, film, cells, soaped } = grid
  const tyreCells = grid.tyreCells ?? 0
  const full = 255 * Math.max(1, cells)
  return {
    // The orbit camera cannot see sills and recesses near the floor, so a few percent of the
    // shell stays out of reach. Scale the meter so a visibly spotless car reads as finished.
    clean: Math.min(1, (1 - sums[DIRT] / Math.max(1, initial)) / REACHABLE),
    soaped: soaped / Math.max(1, cells),
    // Share of the loose dirt, the part water can move without foam, that has gone.
    loose: (initial - sums[DIRT]) / Math.max(1, initial - film) / REACHABLE,
    foam: sums[FOAM] / full,
    wet: sums[WET] / full,
    // How much of the body carries a coat, and how much of the tyres carries dressing.
    shine: sums[SHINE] / (255 * Math.max(1, cells - tyreCells)),
    tyre: (grid.tyreShine ?? 0) / (255 * Math.max(1, tyreCells)),
  }
}

const noise = `
  uniform highp sampler3D washMap;
  uniform mat4 washMatrix;
  uniform float washOn;
  uniform vec4 washFlow;
  uniform float washTime;
  uniform float washSlide;
  varying vec3 washPoint;
  float washHash(vec3 p){
    p=fract(p*.3183099+.1);
    p*=17.;
    return fract(p.x*p.y*p.z*(p.x+p.y+p.z));
  }
  float washNoise(vec3 x){
    vec3 i=floor(x),f=fract(x);
    f=f*f*(3.-2.*f);
    vec2 e=vec2(0.,1.);
    return mix(
      mix(mix(washHash(i),washHash(i+e.yxx),f.x),mix(washHash(i+e.xyx),washHash(i+e.yyx),f.x),f.y),
      mix(mix(washHash(i+e.xxy),washHash(i+e.yxy),f.x),mix(washHash(i+e.xyy),washHash(i+e.yyy),f.x),f.y),
      f.z);
  }
`
const surface = `
  vec4 washState=texture(washMap,(washMatrix*vec4(washPoint,1.)).xyz)*washOn;
  float washCover=0.;
  float washShine=0.;
  vec3 washBead=vec3(0.);
  vec3 washGlow=vec3(0.);
  if(washState.r+washState.g+washState.b+washState.a>0.){
    float coarse=washNoise(washPoint*9.);
    float mid=washNoise(washPoint*47.);
    float fine=washNoise(washPoint*210.);
    float grain=coarse*.5+mid*.3+fine*.2;
    // A thin road film dulls the paint. Mud is opaque and collects in patches.
    float dust=smoothstep(.03,.4,washState.r*(.68+.64*grain));
    float mud=smoothstep(.5,.78,washState.r+(grain-.5)*.6);
    washCover=clamp(dust*(.46+.3*mid)+mud*.62,0.,1.);
    vec3 soil=mix(vec3(.30,.255,.19),vec3(.085,.06,.04),mud)*(.78+.44*fine);
    diffuseColor.rgb=mix(diffuseColor.rgb,soil,washCover);
    roughnessFactor=mix(roughnessFactor,.97,washCover);
    metalnessFactor*=1.-washCover;
    // Dried mud has a little relief of its own.
    vec3 lump=vec3(washNoise(washPoint*160.+7.),washNoise(washPoint*160.+19.),washNoise(washPoint*160.+31.))-.5;
    normal=normalize(normal+mat3(viewMatrix)*lump*.55*mud);

    // Lather builds up in clumps before it closes into a full blanket.
    vec3 slid=washPoint+vec3(0.,washSlide*.035,0.);
    float lather=washNoise(slid*14.)*.55+washNoise(slid*52.)*.3+washNoise(slid*150.)*.15;
    float foam=smoothstep(.16,.5,washState.g*(.42+1.2*lather));
    float bubbles=washNoise(slid*300.)*.5+washNoise(slid*820.)*.5;
    float body=smoothstep(.3,.95,washState.g*(.5+lather));
    vec3 suds=mix(vec3(.9,.93,.97),vec3(1.),body)*(.9+.1*bubbles);
    diffuseColor.rgb=mix(diffuseColor.rgb,suds,foam);
    roughnessFactor=mix(roughnessFactor,.62,foam);
    metalnessFactor*=1.-foam;
    vec3 froth=vec3(washNoise(slid*120.+3.),washNoise(slid*120.+13.),washNoise(slid*120.+23.))-.5;
    normal=normalize(normal+mat3(viewMatrix)*froth*.9*foam);
    washCover=max(washCover,foam);
    // Light scatters inside the lather and leaks out again, strongest along the silhouette.
    float rim=pow(1.-saturate(dot(normal,normalize(vViewPosition))),3.);
    washGlow=suds*foam*(.1+.16*rim);

    // Standing water darkens rough surfaces and beads on a clean clearcoat.
    float wet=washState.b*(1.-foam);
    vec3 q=washPoint*170.;
    vec3 cell=floor(q),inside=fract(q)-.5;
    float seed=washHash(cell);
    float bead=step(.84,seed)*smoothstep(.2,.02,dot(inside,inside)*(1.4-seed));
    washBead=mat3(viewMatrix)*inside*bead*wet*(1.-washCover)*1.25;
    normal=normalize(normal+washBead);
    diffuseColor.rgb*=1.-.22*wet*(1.-metalnessFactor);
    roughnessFactor=mix(roughnessFactor,min(roughnessFactor,.07),wet*(1.-.75*washCover));

    // A coat fills the pores of the surface: paint turns mirror-smooth, rubber goes deep black.
    washShine=washState.a*(1.-washCover);
    roughnessFactor=mix(roughnessFactor,roughnessFactor*.28,washShine);
    float dull=1.-smoothstep(.02,.14,dot(diffuseColor.rgb,vec3(.333)));
    diffuseColor.rgb*=1.-.45*washShine*dull*(1.-metalnessFactor);

    // Under the jet the water sheets down the panel and breaks into running streaks.
    if(washFlow.w>0.){
      vec3 away=washPoint-washFlow.xyz;
      float reach=smoothstep(.6,.12,length(away.xz))*smoothstep(.22,-.04,away.y)*smoothstep(-1.2,-.25,away.y);
      float lane=washNoise(vec3(washPoint.x*46.,2.,washPoint.z*46.));
      float run=washNoise(vec3(washPoint.x*46.,washPoint.y*6.+washTime*4.5,washPoint.z*46.));
      float streak=smoothstep(.5,.74,lane*.55+run*.6)*reach*washFlow.w*wet;
      normal=normalize(normal+mat3(viewMatrix)*vec3(lane-.5,0.,run-.5)*streak*1.5);
      roughnessFactor=mix(roughnessFactor,.03,streak);
      diffuseColor.rgb*=1.-.1*streak;
      washBead+=mat3(viewMatrix)*vec3(lane-.5,0.,run-.5)*streak*1.5;
    }
  }
`

/**
 * Add the wash layers to every standard material on the car. All materials read the same three
 * uniform holders, which a later viewer of the same cached vehicle simply refills.
 */
export function installWash(root, shared) {
  const seen = new Set()
  root.traverse(({ material }) => {
    for (const mat of [material].flat()) {
      if (!mat?.isMeshStandardMaterial || seen.has(mat) || mat.defines?.SHADOW_DECAL) continue
      seen.add(mat)
      if (mat.userData.washed) continue
      mat.userData.washed = true
      const compile = mat.onBeforeCompile
      mat.defines ??= {}
      mat.defines.WASH_SURFACE = 1
      if (mat.transparent) mat.defines.WASH_GLASS = 1
      mat.onBeforeCompile = function (s, renderer) {
        compile.call(this, s, renderer)
        Object.assign(s.uniforms, shared)
        s.vertexShader =
          'varying vec3 washPoint;\n' +
          s.vertexShader.replace(
            '#include <project_vertex>',
            'washPoint=(modelMatrix*vec4(transformed,1.)).xyz;\n#include <project_vertex>',
          )
        s.fragmentShader =
          noise +
          s.fragmentShader
            .replace(
              '#include <normal_fragment_maps>',
              '#include <normal_fragment_maps>\n' + surface,
            )
            .replace(
              '#include <clearcoat_normal_fragment_maps>',
              `#include <clearcoat_normal_fragment_maps>
              #ifdef USE_CLEARCOAT
                clearcoatNormal=normalize(clearcoatNormal+washBead);
              #endif`,
            )
            // Foam scatters light inside itself, so it never falls as dark as the panel under it.
            .replace(
              '#include <emissivemap_fragment>',
              '#include <emissivemap_fragment>\n totalEmissiveRadiance+=washGlow;',
            )
            .replace(
              '#include <lights_physical_fragment>',
              `#include <lights_physical_fragment>
              #ifdef USE_CLEARCOAT
                material.clearcoat*=1.-washCover;
                material.clearcoatRoughness=mix(material.clearcoatRoughness,.008,washShine);
              #endif`,
            )
            .replace(
              '#include <dithering_fragment>',
              `#include <dithering_fragment>
              #ifdef WASH_GLASS
                // Soil and suds block the view through a pane.
                gl_FragColor.a=mix(gl_FragColor.a,1.,washCover);
              #endif`,
            )
      }
      mat.needsUpdate = true
    }
  })
}

export function createVolume(grid) {
  const { nx, ny, nz, data, min, size } = grid
  const texture = new T.Data3DTexture(data, nx, ny, nz)
  texture.format = T.RGBAFormat
  texture.type = T.UnsignedByteType
  texture.minFilter = texture.magFilter = T.LinearFilter
  texture.wrapS = texture.wrapT = texture.wrapR = T.ClampToEdgeWrapping
  texture.unpackAlignment = 1
  texture.needsUpdate = true
  const matrix = new T.Matrix4()
    .makeScale(1 / size.x, 1 / size.y, 1 / size.z)
    .multiply(new T.Matrix4().makeTranslation(-min.x, -min.y, -min.z))
  // Three.js copies on the GPU when the source already has a GPU texture, which would read the
  // stale voxels back. A second texture that is never drawn keeps the copy on the CPU path.
  const source = new T.Data3DTexture(data, nx, ny, nz)
  const box = new T.Box3(),
    corner = new T.Vector3()
  return {
    texture,
    matrix,
    // Upload only the voxels a brush touched.
    upload(renderer, { x0, y0, z0, x1, y1, z1 }) {
      box.min.set(x0, y0, z0)
      box.max.set(x1 + 1, y1 + 1, z1 + 1)
      renderer.copyTextureToTexture(source, texture, box, corner.set(x0, y0, z0))
    },
    refresh() {
      texture.needsUpdate = true
    },
    dispose() {
      texture.dispose()
    },
  }
}

// Water that misses the car, or runs off it, pools on the floor. One byte per 5.5 cm.
export const FLOOR_SPAN = 14
const FLOOR_SIZE = 256
export function createPuddles(grid) {
  // Per cell, 0 to 255: depth of water, how much mud is in it, and foam lying on top. They are
  // kept as floats because a single frame adds far less than one byte.
  const n = FLOOR_SIZE,
    row = n * 4
  if (grid.floor?.length !== n * n * 4) grid.floor = new Float32Array(n * n * 4)
  const pool = grid.floor
  const next = new Float32Array(pool.length)
  const bytes = new Uint8Array(pool.length)
  const texture = new T.DataTexture(bytes, n, n, T.RGBAFormat)
  texture.minFilter = texture.magFilter = T.LinearFilter
  texture.unpackAlignment = 1
  function publish() {
    for (let i = 0; i < pool.length; i++) bytes[i] = pool[i]
    texture.needsUpdate = true
  }
  publish()
  // Seconds of flow left after the last splash, and time owed to the fixed simulation step.
  let lively = 0,
    owed = 0
  return {
    texture,
    // amount is signed. The dryer passes a negative value. mud is 0 to 1. foam is how much
    // lather arrives with the water, in the same unit as amount.
    splash(x, z, radius, amount, mud = 0, foam = 0) {
      const scale = n / FLOOR_SPAN
      const cx = (x / FLOOR_SPAN + 0.5) * n,
        cy = (z / FLOOR_SPAN + 0.5) * n,
        r = radius * scale
      const x0 = Math.max(1, Math.floor(cx - r)),
        x1 = Math.min(n - 2, Math.ceil(cx + r))
      const y0 = Math.max(1, Math.floor(cy - r)),
        y1 = Math.min(n - 2, Math.ceil(cy + r))
      for (let j = y0; j <= y1; j++)
        for (let i = x0; i <= x1; i++) {
          const q = ((i + 0.5 - cx) ** 2 + (j + 0.5 - cy) ** 2) / (r * r)
          if (q >= 1) continue
          const c = (i + n * j) * 4
          const gain = amount * (1 - q) * 255
          pool[c] = Math.max(0, Math.min(255, pool[c] + gain))
          // Dirty run-off stains the puddle. Mud can never exceed the water that carries it.
          if (gain > 0) pool[c + 1] += mud * gain
          pool[c + 1] = Math.max(0, Math.min(pool[c], pool[c + 1]))
          // Clean water and air break the suds up. Fresh lather piles on.
          pool[c + 2] = Math.max(
            0,
            Math.min(255, pool[c + 2] + (foam ? foam * (1 - q) * 255 : -Math.abs(gain) * 0.9)),
          )
        }
      lively = 5
    },
    // Let pooled water level out and creep away from the car. Returns true while it moves.
    flow(dt) {
      if (lively <= 0) return false
      lively -= dt
      owed += dt
      if (owed < 0.04) return true
      owed = 0
      next.set(pool)
      const half = n / 2
      for (let j = 1; j < n - 1; j++)
        for (let i = 1; i < n - 1; i++) {
          const c = (i + n * j) * 4
          const depth = pool[c]
          if (depth < 1) continue
          // Shallow water clings to the slab. Only what stands above the film can move.
          const loose = Math.max(0, depth - 26) * 0.2
          if (loose <= 0) continue
          const muddy = pool[c + 1] / depth,
            // Suds ride on the water but drag behind it.
            sudsy = (pool[c + 2] / depth) * 0.25
          // Most of it levels into the four neighbours. The rest runs outwards, as it would
          // on a floor that falls away from the wash bay.
          const dx = i + 0.5 - half,
            dz = j + 0.5 - half
          const length = Math.hypot(dx, dz) || 1
          const out = 0.45
          const share = [
            0.25 * (1 - out) + out * Math.max(0, dx / length) * 0.7,
            0.25 * (1 - out) + out * Math.max(0, -dx / length) * 0.7,
            0.25 * (1 - out) + out * Math.max(0, dz / length) * 0.7,
            0.25 * (1 - out) + out * Math.max(0, -dz / length) * 0.7,
          ]
          const target = [c + 4, c - 4, c + row, c - row]
          let moved = 0
          for (let k = 0; k < 4; k++) {
            // Water only runs downhill, towards a shallower cell.
            const amount = Math.min(loose * share[k], Math.max(0, (depth - pool[target[k]]) * 0.5))
            if (amount <= 0) continue
            next[target[k]] += amount
            next[target[k] + 1] += amount * muddy
            next[target[k] + 2] += amount * sudsy
            moved += amount
          }
          next[c] -= moved
          next[c + 1] -= moved * muddy
          next[c + 2] -= moved * sudsy
        }
      for (let i = 0; i < pool.length; i++) pool[i] = Math.min(255, Math.max(0, next[i]))
      publish()
      return true
    },
    refresh: publish,
    dispose() {
      texture.dispose()
    },
  }
}
