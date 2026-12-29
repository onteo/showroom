// Split shared Tesla materials before generic preparation, then tune individual parts after their
// final materials exist.
import { finishYPart, separateYGlass, separateYParts } from './parts.js'
import { runWorker } from '../../../showroom/core/worker-task.js'
import { refineModelY } from './panel-normals.js'
import { finishParts } from '../../../showroom/vehicle/finishes.js'
import { cut, relight } from '../../../showroom/vehicle/debrand.js'

const finishes = [
  ['Gümüş', '#969da6', 0.84, 0.34],
  ['Kırmızı', '#a50c19', 0.73, 0.33],
  ['Mavi', '#123c8a', 0.77, 0.33],
  ['İnci Beyazı', '#f4f3ee', 0.16, 0.36],
  ['Füme', '#434951', 0.83, 0.36],
  ['Siyah', '#121319', 0.48, 0.32],
]

async function tune(root, signal) {
  await refineModelY(root, (panels) =>
    runWorker(
      () => new Worker(new URL('./panels.worker.js', import.meta.url), { type: 'module' }),
      panels,
      signal,
    ),
  )
  const roles = new Map([
    ['Rubber_Rough', 'rubber'],
    ['Y_Rim', 'alloy'],
    ['Y_Insert', 'alloy'],
    ['black222', 'alloy'],
    ['Iron_Clean_Distorted', 'rotor'],
  ])
  finishParts(root, (name) => roles.get(name))
  const seen = new Set()
  root.traverse(({ material: m }) => {
    if (!m?.isMeshStandardMaterial || seen.has(m)) return
    seen.add(m)
    if (m.name === 'black_refl') {
      m.roughness = 0.2
      m.metalness = 0.45
    }
    if (m.name === 'black222') m.color.set(0x47494c)
    if (m.name === 'red_plastic') {
      m.color.set(0xb71b12)
      m.roughness = 0.3
    }
  })
}

export default {
  id: 'model-y',
  order: 10,
  brand: 'Elektrikli',
  model: 'Akım',
  trim: 'SUV',
  year: '',
  label: 'Akım SUV',
  source:
    'https://sketchfab.com/3d-models/2026-tesla-model-y-performance-8a0bc252f9da4015a02a7bd99efd4847',
  artist: 'BloxBloger',
  license: 'CC BY-NC 4.0',
  licenseUrl: 'https://creativecommons.org/licenses/by-nc/4.0/',
  spec: {
    url: 'model-y.glb',
    aoUrl: 'model-y.ao',
    finishes,
    defaultFinish: 'İnci Beyazı',
    yaw: Math.PI,
    length: 4.79,
    mirrorGlass: 'mirror',
    wheels: [0.82, 1.48, 1.42],
    paint: ['paint'],
    windows: ['glass_base', 'Material_2125773440'],
    windowTransmission: 0.26,
    glass: ['glass_headlight', 'glass_headlight77'],
    projector: 'Y_Projector',
    headlamps: [{ origin: [0.778, 0.641, 2.075], width: 0.38, power: 1, radii: [0.04, 0.024] }],
    lights: {
      Y_Projector: [0xe1efff, 5, 8],
      front_white_light: [0xf6fbff, 0.68, 2.6],
      back_red_Light: [0xff1204, 1.3, 4],
      Y_Tail: [0xff0802, 1.1, 3],
      Y_Reflector: [0xff0701, 1.35, 3.2],
    },
    tune,
  },
  adapt(preset) {
    const prepare = preset.prepare
    preset.prepare = async (root, bake, signal) => {
      separateYParts(root)
      const car = await prepare(root, bake, signal)
      separateYGlass(root)
      root.updateMatrixWorld(true)
      root.traverse((mesh) => {
        if (!mesh.isMesh) return
        finishYPart(mesh)
        // The small badge on the tailgate goes together with the shadow it left in the baked
        // shading, and so do the letters modelled into the black trim across the tail lamp.
        if (mesh.material.name === 'Y_Badge') mesh.visible = false
        if (mesh.material.name === 'paint' && mesh.name.startsWith('boot_dummy')) {
          const by = (m) => (p) =>
            p.z < -2 && Math.abs(p.x + 0.489) < 0.056 + m && Math.abs(p.y - 0.801) < 0.025 + m
          relight(mesh, by(0.03), by(0.06))
        }
        if (mesh.material.name === 'black_base' && mesh.name.startsWith('boot_dummy'))
          cut(mesh, (p) => Math.abs(p.x) < 0.3 && p.y > 1 && p.y < 1.13 && p.z < -2.05)
      })
      return car
    }
  },
}
