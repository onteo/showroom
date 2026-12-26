// Reshape the body into a design of its own: a squared-off tail, a taller nose, wider arches
// and dark cladding round the sills. Every change is a smooth field over the whole car, so
// panels keep their surfacing and only the proportions move.
import { BufferAttribute, Matrix3, Vector3 } from 'three'

const ease = (from, to, x) => {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)))
  return t * t * (3 - 2 * t)
}
const axles = [1.48, -1.42]

// Move one point of the car. x is to the side, y up and z towards the nose, in metres.
function shape(p) {
  // Carry the roof back level instead of letting it fall away, and stand the tail up.
  p.y += 0.24 * ease(-0.6, -2.1, p.z) * ease(0.95, 1.3, p.y)
  p.z -= 0.09 * ease(-1.5, -2.3, p.z) * ease(1.0, 1.45, p.y)
  // Lift the leading edge of the bonnet for a blunter, more upright face.
  p.y += 0.09 * ease(1.0, 2.0, p.z) * ease(0.62, 0.9, p.y)
  // Swell the body over each wheel.
  for (const axle of axles) {
    const near = Math.exp(-(((p.z - axle) / 0.5) ** 2))
    p.x *= 1 + 0.04 * near * ease(0.98, 0.55, p.y) * ease(0.6, 0.85, Math.abs(p.x))
  }
  return p
}

export function reshape(root) {
  root.updateMatrixWorld(true)
  const point = new Vector3(),
    moved = new Vector3(),
    probe = new Vector3(),
    normal = new Vector3(),
    bend = new Matrix3(),
    turn = new Matrix3()
  const step = 0.004
  root.traverse((mesh) => {
    if (!mesh.isMesh || mesh.name.startsWith('wheels')) return
    const geometry = mesh.geometry,
      from = geometry.attributes.position,
      facing = geometry.attributes.normal
    const back = mesh.matrixWorld.clone().invert()
    turn.setFromMatrix4(mesh.matrixWorld)
    const toWorld = turn.clone().invert().transpose(),
      toLocal = turn.clone().transpose()
    const positions = new Float32Array(from.count * 3),
      normals = facing && new Float32Array(from.count * 3)
    for (let i = 0; i < from.count; i++) {
      point.fromBufferAttribute(from, i).applyMatrix4(mesh.matrixWorld)
      shape(moved.copy(point))
      if (normals) {
        // A normal turns with the inverse transpose of how the field stretches space here.
        const e = bend.elements
        for (let axis = 0; axis < 3; axis++) {
          probe.copy(point).setComponent(axis, point.getComponent(axis) + step)
          shape(probe).sub(moved).divideScalar(step)
          probe.toArray(e, axis * 3)
        }
        normal
          .fromBufferAttribute(facing, i)
          .applyMatrix3(toWorld)
          .applyMatrix3(bend.invert().transpose())
          .applyMatrix3(toLocal)
          .normalize()
          .toArray(normals, i * 3)
      }
      moved.applyMatrix4(back).toArray(positions, i * 3)
    }
    geometry.setAttribute('position', new BufferAttribute(positions, 3))
    if (normals) geometry.setAttribute('normal', new BufferAttribute(normals, 3))
    geometry.computeBoundingBox()
    geometry.computeBoundingSphere()
  })
}

// Paint the sills and the rims of the wheel arches as unpainted dark plastic.
export function clad(material) {
  const compile = material.onBeforeCompile
  material.onBeforeCompile = function (shader, renderer) {
    compile.call(this, shader, renderer)
    shader.vertexShader =
      'varying vec3 cladPoint;\n' +
      shader.vertexShader.replace(
        '#include <project_vertex>',
        'cladPoint=(modelMatrix*vec4(transformed,1.)).xyz;\n#include <project_vertex>',
      )
    shader.fragmentShader =
      `varying vec3 cladPoint;
      float cladding(){
        float sill=1.-smoothstep(.405,.415,cladPoint.y);
        float front=length(vec2(cladPoint.z-${axles[0].toFixed(2)},cladPoint.y-.36));
        float rear=length(vec2(cladPoint.z+${(-axles[1]).toFixed(2)},cladPoint.y-.36));
        float arch=(1.-smoothstep(.475,.485,min(front,rear)))*step(.6,abs(cladPoint.x));
        return max(sill,arch);
      }
      ` +
      shader.fragmentShader
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          float clad=cladding();
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.026,.028,.031),clad);`,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          '#include <roughnessmap_fragment>\n roughnessFactor=mix(roughnessFactor,.72,clad);',
        )
        .replace(
          '#include <metalnessmap_fragment>',
          '#include <metalnessmap_fragment>\n metalnessFactor*=1.-clad;',
        )
        .replace(
          '#include <lights_physical_fragment>',
          `#include <lights_physical_fragment>
          #ifdef USE_CLEARCOAT
            material.clearcoat*=1.-clad;
          #endif`,
        )
  }
  material.needsUpdate = true
}
