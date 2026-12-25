// Store dirt, foam and water in a voxel volume around the car. The volume is independent of the
// mesh layout, so every vehicle shares one shader patch and no asset needs wash-specific UVs.
import * as T from 'three'

const DIRT = 0,
  FOAM = 1,
  WET = 2,
  SOAPED = 3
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
  const grid = { min, size, h, nx, ny, nz, occupied, shell, region, data, cells: 0 }
  for (let i = 0; i < count; i++) grid.cells += shell[i]
  soil(grid)
  grid.buildMs = Math.round(performance.now() - began)
  return grid
}

// Road film everywhere, heavier mud low on the body and in random patches.
export function soil(grid) {
  const { nx, ny, nz, h, region, shell, data, size } = grid
  let dirt = 0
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
        data[o] = Math.round(255 * T.MathUtils.clamp(level, 0.22, 1))
        if (shell[c]) dirt += data[o]
      }
  grid.initial = dirt
  grid.sums = [dirt, 0, 0, 0]
  grid.soaped = 0
  grid.rinsed = 0
  grid.stage = 0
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

/**
 * Apply one tool for one frame around a world-space point. Returns the touched voxel box, or
 * undefined when the brush lies outside the volume.
 */
export function brush(grid, point, radius, tool, amount) {
  const { min, h, nx, ny, nz, region, shell, data, sums } = grid
  const cx = (point.x - min.x) / h,
    cy = (point.y - min.y) / h,
    cz = (point.z - min.z) / h
  const r = radius / h
  const x0 = Math.max(0, Math.floor(cx - r)),
    x1 = Math.min(nx - 1, Math.ceil(cx + r))
  const y0 = Math.max(0, Math.floor(cy - r)),
    y1 = Math.min(ny - 1, Math.ceil(cy + r))
  const z0 = Math.max(0, Math.floor(cz - r)),
    z1 = Math.min(nz - 1, Math.ceil(cz + r))
  if (x0 > x1 || y0 > y1 || z0 > z1) return
  for (let k = z0; k <= z1; k++)
    for (let j = y0; j <= y1; j++)
      for (let i = x0; i <= x1; i++) {
        const c = i + nx * (j + ny * k)
        if (!region[c]) continue
        const q = ((i + 0.5 - cx) ** 2 + (j + 0.5 - cy) ** 2 + (k + 0.5 - cz) ** 2) / (r * r)
        if (q >= 1) continue
        const o = c * 4
        const strength = amount * (1 - q) * 255
        const counted = shell[c]
        const set = (channel, value) => {
          value = Math.max(0, Math.min(255, Math.round(value)))
          if (counted) sums[channel] += value - data[o + channel]
          data[o + channel] = value
        }
        if (tool === 'water') {
          const soaped = data[o + SOAPED] > 200
          // Rinsing carries away the loosened dirt together with the foam.
          const floor = soaped ? 0 : Math.min(data[o + DIRT], FILM)
          set(DIRT, Math.max(floor, data[o + DIRT] - strength * (soaped ? 9 : 5)))
          set(FOAM, data[o + FOAM] - strength * 8)
          set(WET, 255)
          if (!data[o + SOAPED]) {
            // Half value: rinsed once, not yet soaped.
            if (counted) grid.rinsed++
            data[o + SOAPED] = 128
          }
        } else if (tool === 'foam') {
          set(FOAM, data[o + FOAM] + strength * 7)
          set(WET, 255)
          if (data[o + SOAPED] < 200) {
            if (counted) {
              grid.soaped++
              if (!data[o + SOAPED]) grid.rinsed++
            }
            data[o + SOAPED] = 255
          }
        } else if (tool === 'dry') {
          // Air moves foam poorly. Rinse first.
          set(WET, data[o + WET] - strength * 6)
        }
      }
  return { x0, y0, z0, x1, y1, z1 }
}

export function progress(grid) {
  const { sums, initial, cells, soaped, rinsed } = grid
  const full = 255 * Math.max(1, cells)
  return {
    // The orbit camera cannot see sills and recesses near the floor, so a few percent of the
    // shell stays out of reach. Scale the meter so a visibly spotless car reads as finished.
    clean: Math.min(1, (1 - sums[DIRT] / Math.max(1, initial)) / REACHABLE),
    soaped: soaped / Math.max(1, cells),
    rinsed: rinsed / Math.max(1, cells),
    foam: sums[FOAM] / full,
    wet: sums[WET] / full,
  }
}

const noise = `
  uniform highp sampler3D washMap;
  uniform mat4 washMatrix;
  uniform float washOn;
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
  vec3 washBead=vec3(0.);
  vec3 washGlow=vec3(0.);
  if(washState.r+washState.g+washState.b>0.){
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
    float lather=washNoise(washPoint*14.)*.55+washNoise(washPoint*52.)*.3+washNoise(washPoint*150.)*.15;
    float foam=smoothstep(.16,.5,washState.g*(.42+1.2*lather));
    float bubbles=washNoise(washPoint*300.)*.5+washNoise(washPoint*820.)*.5;
    float body=smoothstep(.3,.95,washState.g*(.5+lather));
    vec3 suds=mix(vec3(.82,.87,.93),vec3(1.),body)*(.86+.14*bubbles);
    diffuseColor.rgb=mix(diffuseColor.rgb,suds,foam);
    roughnessFactor=mix(roughnessFactor,.62,foam);
    metalnessFactor*=1.-foam;
    vec3 froth=vec3(washNoise(washPoint*120.+3.),washNoise(washPoint*120.+13.),washNoise(washPoint*120.+23.))-.5;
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
  const data = (grid.floor ??= new Uint8Array(FLOOR_SIZE * FLOOR_SIZE))
  const texture = new T.DataTexture(data, FLOOR_SIZE, FLOOR_SIZE, T.RedFormat)
  texture.minFilter = texture.magFilter = T.LinearFilter
  texture.unpackAlignment = 1
  texture.needsUpdate = true
  return {
    texture,
    // amount is signed. The dryer passes a negative value.
    splash(x, z, radius, amount) {
      const scale = FLOOR_SIZE / FLOOR_SPAN
      const cx = (x / FLOOR_SPAN + 0.5) * FLOOR_SIZE,
        cy = (z / FLOOR_SPAN + 0.5) * FLOOR_SIZE,
        r = radius * scale
      const x0 = Math.max(0, Math.floor(cx - r)),
        x1 = Math.min(FLOOR_SIZE - 1, Math.ceil(cx + r))
      const y0 = Math.max(0, Math.floor(cy - r)),
        y1 = Math.min(FLOOR_SIZE - 1, Math.ceil(cy + r))
      for (let j = y0; j <= y1; j++)
        for (let i = x0; i <= x1; i++) {
          const q = ((i + 0.5 - cx) ** 2 + (j + 0.5 - cy) ** 2) / (r * r)
          if (q >= 1) continue
          const c = i + FLOOR_SIZE * j
          data[c] = Math.max(0, Math.min(255, data[c] + amount * (1 - q) * 255))
        }
      texture.needsUpdate = true
    },
    refresh() {
      texture.needsUpdate = true
    },
    dispose() {
      texture.dispose()
    },
  }
}
