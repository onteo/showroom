// Keep export-specific dimensions and material names beside the model credits.
import { finishes, tune } from '../shared.js'
import { fitRoadsterTrim, levelRoadster } from './roadster.js'
import { afterPrepare, cap } from '../../../showroom/vehicle/debrand.js'

export default {
  id: 'centenario',
  order: 40,
  brand: 'Süper Spor',
  model: 'Poyraz',
  compactLabel: 'Poyraz',
  trim: 'Roadster',
  year: '',
  artist: 'SDC Performance',
  source:
    'https://sketchfab.com/3d-models/lamborghini-centenario-roadster-sdc-938d3e3642cf4ea895c62c2a4bf6fc08',
  license: 'CC BY 4.0',
  licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
  spec: {
    bevel: true,
    url: 'roadster.glb',
    aoUrl: 'roadster.ao',
    length: 4.98,
    mirrorGlass: 'material_31',
    wheels: [0.851, 1.23, 1.47],
    flakeDensity: 0.72,
    paint: ['Carbon_R', 'Material'],
    windows: ['material_32'],
    glass: ['Glass'],
    finishes: [finishes[1], finishes[0], ...finishes.slice(2)],
    tune(root) {
      fitRoadsterTrim(root)
      levelRoadster(root)
      tune(root)
    },
    projector: 'LIGT_BLC',
    headlamps: [{ origin: [0.768, 0.537, 1.897], width: 0.32, power: 1, radii: [0.039, 0.024] }],
    lights: { LIGT_BLC: [0xf5faff, 0.64, 8], LIGT_RED: [0xff1808, 0.5, 4] },
  },
  adapt(preset) {
    afterPrepare(preset, (root) => {
      root.traverse((mesh) => {
        if (!mesh.isMesh) return
        // The maker's crest is a picture on two materials: small discs in the wheel hubs, and
        // shields on the nose and the flanks. The discs turn plain, the shields go.
        if (/^Material\.0(03|10)$/.test(mesh.material.name)) {
          mesh.material.map = null
          mesh.material.color.set(0x15171a)
          if (['Object_12', 'Object_25'].includes(mesh.name)) mesh.visible = false
        }
        // The lettering across the tail is a part of its own.
        if (mesh.name === 'Object_110') mesh.visible = false
      })
      // The crest in the steering wheel is moulded into the hub, so a plain cap covers it.
      cap(root, [0.36, 0.72, 0.113], [0, 0.35, -0.94], 0.037)
    })
  },
}
