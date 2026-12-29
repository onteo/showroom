import { fitHeadlights } from './headlights.js'
// The SDC model uses the Aurelion meshopt export, with doors closed and
// axles levelled before baking. Rebuild the AO if the vertex order changes.
import { finishes } from '../shared.js'
import { finishParts } from '../../../showroom/vehicle/finishes.js'

import { fitSidewalls } from '../../../showroom/vehicle/sidewalls.js'
import { afterPrepare, level } from '../../../showroom/vehicle/debrand.js'
import { Box3, Vector3 } from 'three'

const roles = new Map([
  ['tyre', 'rubber'],
  ['wheel_rim', 'alloy'],
  ['brake_disc', 'rotor'],
  ['brake_caliper', 'enamel'],
])
export default {
  id: 'aventador',
  order: 30,
  brand: 'Süper Spor',
  model: 'Kama',
  trim: 'V12',
  compactLabel: 'Kama',
  year: '',
  artist: 'SDC Performance',
  source:
    'https://sketchfab.com/3d-models/free-lamborghini-aventador-lp-700-4-df69d51ba10146f79c8c765810ca2132',
  license: 'CC BY 4.0',
  licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
  spec: {
    url: 'aventador-lp700.glb',
    aoUrl: 'aventador-lp700.ao',
    length: 4.78,
    wheels: [0.865, 1.262, 1.457],
    mirrorGlass: 'mirror_glass_door',
    flakeDensity: 0.72,
    paint: ['paint_body'],
    windows: ['glass', 'glass_door'],
    glass: ['lamp_front_lens', 'lamp_rear_lens'],
    // Arancio Argos (8B8B) is a pearl finish. A warm reflection under
    // the neutral clearcoat keeps bright panels orange under a cool skylight.
    finishes: [
      ['Arancio Argos', '#ff4104', 0.08, 0.34, { specular: '#ff9824', ior: 1.94, coat: 0.45 }],
      ...finishes
        .slice(1)
        .map((finish) =>
          finish[0] === 'Rosso'
            ? ['Rosso Mars', '#f51208', 0.04, 0.33, { specular: '#ff7156', coat: 0.5 }]
            : finish,
        ),
    ],
    defaultFinish: 'Arancio Argos',
    projector: 'lamp_front_reflector',
    headlamps: [{ origin: [0.719, 0.591, 1.86], width: 0.29, power: 1, radii: [0.038, 0.038] }],
    lights: {
      lamp_front_reflector: [0xe1efff, 5, 8],
      lamp_front_emitter: [0xe3f3ff, 1.05, 2.2],
      lamp_rear_emitter: [0xff1305, 0.65, 4],
      high_brake: [0xff1305, 0.25, 2.8],
    },
    tune(root) {
      fitHeadlights(root)
      root.traverse((mesh) => {
        if (mesh.material?.name === 'brake_caliper') mesh.material.color.set(0xe55309)
      })
      finishParts(root, (name) => roles.get(name))
    },
  },
  adapt(preset) {
    // Separate the centre brake strip before the optics pass registers
    // emitters so it responds to the same lighting switches as the tail lamps.
    const prepare = preset.prepare
    preset.prepare = (root, bake) => {
      const strip = root.getObjectByName('Object_68')
      if (strip?.material?.name === 'lamp_front_emitter') {
        strip.material = strip.material.clone()
        strip.material.name = 'high_brake'
        strip.material.color.set(0x820800)
      }
      const car = prepare(root, bake)
      fitSidewalls(root, [1.262, 0.335], [-1.457, 0.356])
      return car
    }
    // The model files its emblem and the spokes of the steering wheel under one material.
    // The spokes come back. The emblem on the nose stays out, and the pocket it sat in is
    // filled so the bonnet runs through smoothly.
    afterPrepare(preset, (root) => {
      const box = new Box3(),
        size = new Vector3(),
        pockets = [],
        panels = []
      root.traverse((mesh) => {
        if (!mesh.isMesh) return
        if (mesh.material.name === 'paint_body') panels.push(mesh)
        if (mesh.material.name !== 'badge_dark') return
        box.setFromObject(mesh).getSize(size)
        if (Math.max(size.x, size.y, size.z) > 0.2) mesh.visible = true
        else pockets.push(box.getCenter(new Vector3()))
      })
      for (const pocket of pockets) {
        pocket.x = 0
        for (const panel of panels) if (panel.name === 'body_main') level(panel, pocket, 0.07)
      }
    })
  },
}
