// Keep export-specific dimensions and material names beside the model credits.
import { finishes, tune } from '../shared.js'
import { fitRoadsterTrim, levelRoadster } from './roadster.js'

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
}
