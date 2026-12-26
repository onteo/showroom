// Disambiguate Model Y parts that share imported materials so trim and glazing can respond
// independently.
import {
  Box3,
  BufferGeometry,
  CanvasTexture,
  Float32BufferAttribute,
  Sphere,
  SRGBColorSpace,
  Vector3,
} from 'three'
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js'

// Separate by part before the vehicle adapter assigns its shared finishes.
// The original rim, roof trim and rear light recess share one grey plastic.
export function separateYParts(root) {
  root.traverse((mesh) => {
    if (!mesh.isMesh) return
    const name = mesh.name
    let role
    if (name === 'body_mesh_5') role = 'Y_Projector'
    if (/^wheels.*_mesh_2$/.test(name)) role = 'Y_Rim'
    if (/^wheels.*_mesh_7$/.test(name)) role = 'Y_Insert'
    if (name === 'boot_dummy_mesh_1') role = 'Y_Badge'
    if (name === 'boot_dummy_mesh_2') role = 'Y_Reflector'
    if (name.startsWith('tail_led_')) role = 'Y_Tail'
    if (!role) return
    mesh.material = mesh.material.clone()
    mesh.material.name = role
    if (role === 'Y_Reflector') reflector(mesh.material)
  })
}

// The export groups the windshield, B-pillars and quarter panes into one
// transparent draw. Its combined centre sorts behind the far door at shallow
// front angles. Give each pane its own bounds while sharing the vertex data.
export function separateYGlass(root) {
  const mesh = root.getObjectByName('body_mesh_3')
  if (!mesh?.material?.userData.pane) return
  mesh.updateWorldMatrix(true, false)
  const { attributes, index } = mesh.geometry
  const local = new Vector3(),
    world = new Vector3()
  const panes = new Map()
  for (let i = 0; i < index.count; i += 3) {
    const first = index.getX(i)
    world.fromBufferAttribute(attributes.position, first).applyMatrix4(mesh.matrixWorld)
    // These cuts fall in the empty gaps between disconnected surfaces.
    const side = world.x > 0 ? 'left' : 'right'
    const name = world.z > 0 ? 'windshield' : side + (world.z < -0.8 ? '_quarter' : '_pillar')
    if (!panes.has(name)) panes.set(name, { indices: [], bounds: new Box3() })
    const { indices, bounds } = panes.get(name)
    for (let j = i; j < i + 3; j++) {
      const vertex = index.getX(j)
      indices.push(vertex)
      bounds.expandByPoint(local.fromBufferAttribute(attributes.position, vertex))
    }
  }
  for (const [name, { indices, bounds }] of panes) {
    const part = name === 'windshield' ? mesh : mesh.clone(false)
    const geometry = new BufferGeometry()
    Object.assign(geometry.attributes, attributes)
    geometry.setIndex(indices)
    geometry.boundingBox = bounds
    geometry.boundingSphere = bounds.getBoundingSphere(new Sphere())
    part.geometry = geometry
    if (part !== mesh) {
      part.name = 'model_y_' + name
      mesh.parent.add(part)
    }
  }
}

function displayPlate(mesh) {
  const canvas = document.createElement('canvas')
  canvas.width = 1024
  canvas.height = 220
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#111419'
  ctx.fillRect(0, 0, 1024, 220)
  ctx.strokeStyle = '#697078'
  ctx.lineWidth = 4
  ctx.strokeRect(10, 10, 1004, 200)
  ctx.fillStyle = '#f2f4f6'
  ctx.font = '500 103px Arial'
  ctx.textAlign = 'center'
  ctx.fillText('A  K  I  M', 512, 147)
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.anisotropy = 8
  const g = mesh.geometry,
    p = g.attributes.position
  const uv = new Float32BufferAttribute(new Float32Array(p.count * 2), 2)
  const point = new Vector3()
  for (let i = 0; i < p.count; i++) {
    point.fromBufferAttribute(p, i).applyMatrix4(mesh.matrixWorld)
    // Both plates are in one mesh, with opposite reading directions.
    const front = point.z > 0
    uv.setXY(
      i,
      0.5 + (point.x + 0.002) / (front ? 0.5 : -0.45),
      (point.y - (front ? 0.493 : 0.48)) / 0.1,
    )
  }
  g.setAttribute('uv', uv)
  mesh.material.map = texture
  mesh.material.color.set(0xffffff)
  mesh.material.roughness = 0.48
}

export function finishYPart(mesh) {
  const m = mesh.material
  if (!m) return
  if (m.name === '04_-_Default') displayPlate(mesh)
  if (m.name === 'Y_Rim' || m.name === 'Y_Insert') {
    // Retain flat cut faces instead of averaging across the edges of the spokes.
    mesh.geometry = toCreasedNormals(mesh.geometry, 0.49)
    m.color.set(m.name === 'Y_Rim' ? 0x84878c : 0x27292d)
    m.roughness = m.name === 'Y_Rim' ? 0.32 : 0.4
  }
  if (m.name === 'front_white_light') {
    m.color.set(0x83878c)
    m.roughness = 0.27
  }
  if (m.name === 'Y_Tail' || m.name === 'red_plastic111') {
    m.color.set(0x810409)
    m.roughness = 0.22
  }
  if (m.name === 'Y_Badge') {
    // The Performance plaque has a dark enamel face and radial silver lines.
    const g = mesh.geometry,
      p = g.attributes.position
    const uv = new Float32BufferAttribute(new Float32Array(p.count * 2), 2)
    const v = new Vector3()
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(mesh.matrixWorld)
      uv.setXY(i, (-v.x - 0.433) / 0.112, (v.y - 0.776) / 0.049)
    }
    g.setAttribute('uv', uv)
    const canvas = document.createElement('canvas')
    canvas.width = 384
    canvas.height = 168
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#151923'
    ctx.fillRect(0, 0, 384, 168)
    ctx.save()
    ctx.translate(192, 84)
    for (let i = 0; i < 136; i++) {
      const angle = i * 2.39996323
      const r = 5 + 34 * (0.5 + 0.5 * Math.sin(13 * i))
      const length = i % 3 ? 235 : r + 40
      ctx.save()
      ctx.rotate(angle)
      ctx.fillStyle = i % 4 === 0 ? '#f6fafc' : '#a7b1be'
      const width = 0.55 + 2.4 * (0.5 + 0.5 * Math.sin(i * 23))
      ctx.beginPath()
      ctx.moveTo(r, 0)
      ctx.lineTo(length, -width)
      ctx.lineTo(length, width)
      ctx.fill()
      ctx.restore()
    }
    ctx.restore()
    ctx.lineWidth = 6
    ctx.strokeStyle = '#e9edf2'
    ctx.strokeRect(0, 0, 384, 168)
    m.map = new CanvasTexture(canvas)
    m.map.colorSpace = SRGBColorSpace
    m.color.set(0xffffff)
    m.metalness = 0.44
    m.roughness = 0.32
  }
}

function reflector(m) {
  m.color.set(0x25262b)
  m.roughness = 0.36
  m.metalness = 0.42
  // The rear strip faces down into the recessed reflector.
  m.defines.INDIRECT_TAIL = 1
  m.onBeforeCompile = (s) => {
    s.vertexShader =
      'varying vec3 recess;\n' +
      s.vertexShader.replace(
        '#include <project_vertex>',
        `
      recess=(modelMatrix*vec4(transformed,1.)).xyz;
      #include <project_vertex>
    `,
      )
    s.fragmentShader =
      'varying vec3 recess;\n' +
      s.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        `
      #include <emissivemap_fragment>
      float gap=max(0.,1.115-recess.y);
      totalEmissiveRadiance*=exp(-38.*gap)*(1.-smoothstep(.61,.71,abs(recess.x)));
    `,
      )
  }
}
