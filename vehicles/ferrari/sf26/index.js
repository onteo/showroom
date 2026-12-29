// Static display conversion of CaptainSlow's Monaco car. The original
// SF-26 atlas includes the white engine cover and unpainted carbon patches.
import { finishParts } from '../../../showroom/vehicle/finishes.js'

export default {
  id: 'sf26',
  order: 60,
  brand: 'Yarış',
  model: 'Pist Formula',
  label: 'Pist Formula',
  year: '',
  artist: 'Dave Love SketchFab',
  source: 'https://sketchfab.com/3d-models/2026-ferrari-sf-26-e5ca6cecdc42449283f4bed27360f2a7',
  license: 'CC BY 4.0',
  licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
  spec: {
    url: 'sf26.glb',
    aoUrl: 'sf26.ao',
    length: 5.526,
    wheels: [0.782, 1.497, 2.036],
    mirrorGlass: 'sf25_mirrorl',
    windows: ['glass'],
    windowTransmission: 0.84,
    paint: ['sf25_paints'],
    finishes: [
      ['Rosso', '#ad0405', 0.26, 0.34],
      ['Giallo', '#ffbf00', 0.24, 0.35],
      ['Nero', '#1b1b1c', 0.4, 0.32],
    ],
    lights: { 'rear_light.001': [0xff1805, 0.08, 2.3] },
    tune(root) {
      finishParts(root, (name) =>
        name.startsWith('tyre_') ? 'rubber' : name === 'discs.008' ? 'rotor' : undefined,
      )
      root.traverse(({ material: m }) => {
        if (!m?.isMeshStandardMaterial) return
        // The tyre and belt textures carry their makers' lettering, on the sidewall in relief as
        // well. Plain rubber and plain webbing replace them.
        if (m.name.startsWith('tyre_') || m.name.startsWith('gp21_cinture')) {
          m.map = null
          if (m.name === 'tyre_sides') m.normalMap = m.bumpMap = null
          m.color.set(0x161616)
        }
        if (m.name.startsWith('sf25_carbon')) {
          m.metalness = 0.3
          m.roughness = 0.4
        }
        if (m.transparent) {
          // Decals receive the same shadow as the panel beneath them. Their
          // transparent carrier sheets must never cast rectangular shadows.
          if (/decals|numbers/.test(m.name)) m.defines.SHADOW_DECAL = 1
          m.depthWrite = false
          m.polygonOffset = true
          m.polygonOffsetFactor = -1
          m.polygonOffsetUnits = -1
        }
      })
    },
  },
  adapt(preset) {
    const prepare = preset.prepare
    preset.prepare = (root, bake) => {
      const car = prepare(root, bake)
      // Only recolour the red regions. Sponsor decals are separate meshes.
      const paint = new Set()
      root.traverse(({ material }) => {
        if (material?.defines?.SHOWROOM_PAINT) paint.add(material)
      })
      for (const mat of paint) {
        const compile = mat.onBeforeCompile
        mat.defines.SF26_LIVERY = 1
        mat.onBeforeCompile = function (shader, renderer) {
          compile.call(this, shader, renderer)
          shader.fragmentShader = shader.fragmentShader.replace(
            '#include <map_fragment>',
            `
            vec3 atlas=texture2D(map,vMapUv).rgb;
            float red=smoothstep(.01,.39,atlas.r-max(atlas.g,atlas.b));
            diffuseColor.rgb=mix(atlas,diffuseColor.rgb,red);
          `,
          )
        }
      }
      return car
    }
  },
}
