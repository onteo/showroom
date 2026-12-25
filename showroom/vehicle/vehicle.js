// Translate a model specification into a prepared vehicle. Keep asset-specific mesh names and
// corrections in the calling preset.
import { projectorLens } from './projector.js'
import { bevelPanels } from './bevel.js'
import { physicalBase } from './finishes.js'
import { studioReflections, applyBake, metallicPaint } from './materials.js'
import * as T from 'three'
import { glazing } from './glazing.js'

/**
 * Describe a vehicle from a glTF URL or a factory that returns a fresh Object3D.
 * Set yaw in radians to point the nose along +Z before measuring length in metres.
 * The lowest vertex rests on Y = 0, so exclude showroom floors from the export.
 *
 * Material names match the source asset exactly. Use windows for cabin panes
 * and glass for switchable lamp covers. Omitting windows enables detection,
 * while an empty array explicitly disables it.
 */
// Material names that mark a badge, a model script or a sponsor decal.
const marks = /^(badge|label)_|logo|decals|^numbers$|^CENTENARIO$/i

export function vehicle({
  url,
  create,
  yaw = 0,
  length = 4.7,
  mirrorGlass,
  paint = [],
  flakeDensity = 0,
  glass = [],
  windows: windowNames,
  windowTransmission = 0.65,
  finishes = [],
  defaultFinish,
  modelBytes,
  wheels,
  pose,
  lights = {},
  headlamps = [],
  projector,
  tune,
  aoUrl,
  bevel = false,
}) {
  if (!Number.isFinite(flakeDensity) || flakeDensity < 0 || flakeDensity > 1)
    throw Error('Expected flakeDensity between 0 and 1')
  if (!url && !create) throw Error('Provide a vehicle URL or create() factory')
  if (!Number.isFinite(length) || length <= 0) throw Error('Expected a positive display length')
  // Resolve by name so changing the default never reorders swatches or shared palettes.
  const initialFinish =
    defaultFinish === undefined ? 0 : finishes.findIndex(([name]) => name === defaultFinish)
  if (initialFinish < 0) throw Error('Unknown default finish: ' + defaultFinish)
  return {
    url,
    modelBytes,
    initialFinish,
    create,
    pose,
    mirrorGlass,
    headlamps,
    finishes,
    aoUrl,
    prepare(root, bake, signal) {
      const bounds = new T.Box3().setFromObject(root, true)
      const center = bounds.getCenter(new T.Vector3())
      const size = bounds.getSize(new T.Vector3())
      if (!size.z || !size.x || !size.y) throw Error('Vehicle has empty bounds')
      const scale = length / size.z
      root.scale.setScalar(scale)
      root.position.set(-center.x, -bounds.min.y, -center.z).multiplyScalar(scale)
      size.multiplyScalar(scale)
      const paints = new Map(),
        cabin = new Map(),
        windows = new Map(),
        lamps = new Set()
      function replace(mat, node) {
        const label = node.name + ' ' + mat.name
        const isWindow = windowNames
          ? windowNames.includes(mat.name)
          : !glass.includes(mat.name) &&
            !paint.includes(mat.name) &&
            !/light|lamp|mirror|lens|trim|frame|seal|wiper|rubber/i.test(label) &&
            (/windscreen|windshield|side.?glass|rear.?glass|sunroof.?glass/i.test(label) ||
              (/window|glass/i.test(label) && (mat.transparent || mat.transmission > 0)))
        if (isWindow) {
          // Cabin glazing stays visible when the lamp cover control is off.
          if (!cabin.has(mat)) cabin.set(mat, glazing(windowTransmission, 1.52, 0.9, true, 0.005))
          return cabin.get(mat)
        }
        if (glass.includes(mat.name)) {
          if (!windows.has(mat)) windows.set(mat, glazing(0.86))
          return windows.get(mat)
        }
        if (mat.emissive && Object.prototype.hasOwnProperty.call(lights, mat.name)) lamps.add(mat)
        if (!paint.includes(mat.name)) return mat
        if (!paints.has(mat)) {
          const body = physicalBase(mat)
          body.clearcoat = 1
          body.clearcoatRoughness = 0.028
          paints.set(mat, body)
        }
        return paints.get(mat)
      }
      root.traverse((node) => {
        if (node.isMesh)
          node.material = Array.isArray(node.material)
            ? node.material.map((m) => replace(m, node))
            : replace(node.material, node)
      })
      if (finishes.length && !paints.size)
        throw Error('No paint material matched the vehicle finishes')
      // Match the offline baker's vertex order. Apply model-specific subdivisions
      // before attaching AO, then let bevel expansion duplicate the AO attributes.
      // Async presets must finish rebuilding geometry before AO is attached.
      // The game carries no manufacturer marks. Badges, lettering and sponsor decals are
      // separate pieces in these models, so they can simply be left out.
      root.traverse((node) => {
        if (!node.isMesh) return
        if ([node.material].flat().every((m) => marks.test(m.name))) node.visible = false
      })
      const pending = tune?.(root, signal)
      return pending?.then ? pending.then(finish) : finish()
      function finish() {
        let coatEnabled = true,
          coatLevel = 1
        const strength = { value: 1 }
        for (const paint of paints.values()) metallicPaint(paint, size.y, flakeDensity)
        for (const m of lamps)
          if (m.name === projector && headlamps.length) projectorLens(m, headlamps)
        if (bake) applyBake(root, bake, strength)
        if (bevel) bevelPanels(root, new Set(paints.values()))
        studioReflections(root)
        return {
          optics(night, lenses, emit) {
            for (const mat of lamps) {
              const [hex, day, power] = lights[mat.name]
              mat.emissive.set(hex)
              mat.emissiveIntensity = emit ? (night ? power : day) : 0
            }
            for (const mat of windows.values()) mat.visible = lenses
          },
          lowProfile: size.y / length < 0.29,
          // Floor shader layout in metres: shadow half-width, half-length, half-track,
          // front axle distance and optional rear axle distance from the centre.
          footprint: [size.x * 0.34, length * 0.37, ...(wheels ?? [size.x * 0.41, length * 0.29])],
          pose: defaultPose(size, wheels),
          color(i, animate = false) {
            const [, hex, metal = 0.85, rough = 0.36, optics] = finishes[i]
            // All body panels share a finish. Snapshot the visible values, even
            // when a new swatch interrupts the previous transition.
            const body = paints.values().next().value
            const base = body.color.clone()
            const tint = body.specularColor.clone()
            const fromMetal = body.metalness
            const fromRough = body.roughness
            const fromIor = body.ior
            const fromCoat = coatLevel
            const pigment = new T.Color(hex)
            const specular = new T.Color(optics?.specular ?? 0xffffff)
            function apply(t) {
              coatLevel = T.MathUtils.lerp(fromCoat, optics?.coat ?? 1, t)
              for (const m of paints.values()) {
                m.clearcoat = coatEnabled ? coatLevel : 0
                m.color.lerpColors(base, pigment, t)
                m.specularColor.lerpColors(tint, specular, t)
                m.metalness = T.MathUtils.lerp(fromMetal, metal, t)
                m.roughness = T.MathUtils.lerp(fromRough, rough, t)
                m.ior = T.MathUtils.lerp(fromIor, optics?.ior ?? 1.5, t)
              }
            }
            if (animate) return apply
            apply(1)
          },
          effects(coat, ao) {
            strength.value = Number(ao)
            coatEnabled = coat
            for (const m of paints.values()) {
              m.clearcoat = coat ? coatLevel : 0
              m.needsUpdate = true
            }
          },
        }
      }
    },
    yaw,
  }
}

function defaultPose({ x: w, y: h, z: l }, wheels) {
  return (id, aspect, open) => {
    const target = new T.Vector3(0, h * 0.5, 0)
    const pos = new T.Vector3()
    // Fit close-ups to axle locations in metres. The same fallback proportions
    // are used for contact shadows on imported cars without wheel measurements.
    if (id === 'wheel') {
      const [track, axle] = wheels ?? [w * 0.41, l * 0.29]
      target.set(track, 0.375, axle)
      pos.copy(target).add(new T.Vector3(1.65, 0.2, 0.72))
      const fov = T.MathUtils.radToDeg(2 * Math.atan(0.305 / Math.min(1, aspect)))
      return { pos, target, fov, minDistance: 0.48 }
    }
    if (id === 'front' || id === 'back' || id === 'high') {
      // Fit the nearest end of the car, leaving space around the mirrors.
      const high = id === 'high'
      const halfHeight = high
        ? Math.max(2.14, l * 0.42, (l * 0.56) / aspect)
        : Math.max(h * 0.74, (w * (open ? 1.05 : 0.68)) / aspect)
      if (high) {
        // A tall viewport also sees the ceiling. Stay below the roof beams.
        pos.set(-4.3, aspect < 1 ? 3.8 : 4.95, 4.4)
        target.z = l * 0.045
      } else pos.set(0, h * 0.57 + 0.15, (id === 'front' ? 1 : -1) * (l / 2 + 4))
      const fov = T.MathUtils.radToDeg(2 * Math.atan(halfHeight / (high ? 6.55 : 4)))
      return { pos, target, fov, minDistance: l * 0.55 }
    }
    if (id === 'roof') {
      const distance =
        2.35 * Math.max(l / Math.max(1, aspect), ((open ? 2 : 1) * w) / Math.min(1, aspect)) + h
      // A tiny horizontal offset fixes the azimuth at the pole so the roof view
      // has a predictable orientation in portrait and landscape.
      pos.set(aspect < 1 ? 0 : 0.0001, distance, aspect < 1 ? -0.0001 : 0)
    } else if (id === 'detail') {
      target.set(w * 0.2, h * 0.48, l * 0.44)
      pos.copy(target).add(new T.Vector3(0, 0.12, (l * 0.3) / Math.min(1, aspect)))
    } else {
      const angle = { overview: 0.78, profile: Math.PI / 2, opposite: -Math.PI / 2, rear: 2.39 }[id]
      const radius = Math.max(2.1 * h + l * 0.6, 1.7 * l, (2.25 * Math.hypot(w, l)) / aspect)
      pos.set(Math.sin(angle) * radius, h * 0.92, Math.cos(angle) * radius)
    }
    return { pos, target, minDistance: id === 'detail' ? 0.5 : Math.min(l * 0.55, 2.6) }
  }
}
