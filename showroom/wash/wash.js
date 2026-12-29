// Turn the viewer into a wash bay. The hand-held gun is drawn over the finished scene with its
// own lens, so it keeps one size on screen while the showroom camera zooms.
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js'
import {
  createGrid,
  createVolume,
  createPuddles,
  installWash,
  trace,
  brush,
  progress,
  soil,
  sag,
  facing,
  markTyres,
} from './dirt.js'
import { createSpray, speedOf } from './spray.js'
import { tuning } from './tuning.js'
import { supply } from './supply.js'

export const tools = ['water', 'foam', 'dry', 'tyre', 'wax', 'ceramic']
// The finishing products. They are sprayed on as a mist and stay where they land.
const cares = ['tyre', 'wax', 'ceramic']
// A wash always runs in this order. Each stage fixes its tool and unlocks the next one.
export const stages = [
  { id: 'prewash', tool: 'water' },
  { id: 'foam', tool: 'foam' },
  { id: 'rinse', tool: 'water' },
  { id: 'dry', tool: 'dry' },
  // Optional: dress the tyres and coat the paint for a better price.
  { id: 'care', tool: 'wax' },
]
// How thick the lather must lie, averaged over the body, before the foam stage counts as done.
const LATHER = 0.72
// Brush radius in metres and strength per second.
const reachOf = {
  water: [0.18, 1],
  foam: [0.18, 1],
  dry: [0.2, 1],
  tyre: [0.13, 1],
  wax: [0.2, 1],
  ceramic: [0.2, 1],
}
// Where the grip rests in front of the gun camera, and each nozzle in its model's own frame.
const REST = new T.Vector3(0.25, -0.135, -0.7)
const WASHER = new T.Vector3(0, 0.026, -0.765),
  FOAMER = new T.Vector3(0, 0.026, -0.367)
const BLOWER = new T.Vector3(0, 0.046, -0.328)
const nozzleOf = {
  water: WASHER,
  foam: FOAMER,
  dry: BLOWER,
  tyre: FOAMER,
  wax: FOAMER,
  ceramic: FOAMER,
}
const FORWARD = new T.Vector3(0, 0, -1)
// Clip-space z' = 0.02 z - 0.98 w keeps x, y and w, so the picture itself is unchanged.
const SQUEEZE = new T.Matrix4().set(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0.02, -0.98, 0, 0, 0, 1)
// How the gloved hand closes round the pistol grip: the wrist in the gun's frame, and how far
// each finger travels from the model's open pose to its fist.
const GRIP = {
  at: [0.03, -0.04, 0.105],
  turn: [-100, 0, 0],
  scale: 0.026,
  curl: { thumb: 0.5, index: 0.35, middle: 0.6, ring: 0.6, pink: 0.6 },
}
const models = new Map()

function load(url) {
  if (!models.has(url)) models.set(url, new GLTFLoader().loadAsync(url))
  return models.get(url)
}
// The export carries flat colours only. Give every part the small irregularities a real tool
// has: moulding grain and smudges on plastic and rubber, fine scratches along turned metal.
const gunNoise = `
  varying vec3 gunPoint;
  float gunHash(vec3 p){
    p=fract(p*.3183099+.1);
    p*=17.;
    return fract(p.x*p.y*p.z*(p.x+p.y+p.z));
  }
  float gunGrain(vec3 x){
    vec3 i=floor(x),f=fract(x);
    f=f*f*(3.-2.*f);
    vec2 e=vec2(0.,1.);
    return mix(
      mix(mix(gunHash(i),gunHash(i+e.yxx),f.x),mix(gunHash(i+e.xyx),gunHash(i+e.yyx),f.x),f.y),
      mix(mix(gunHash(i+e.xxy),gunHash(i+e.yxy),f.x),mix(gunHash(i+e.xyy),gunHash(i+e.yyy),f.x),f.y),
      f.z);
  }
`
const gunSurface = `
  float gunBroad=gunGrain(gunPoint*16.);
  float gunMid=gunGrain(gunPoint*95.);
  #ifdef GUN_METAL
    // Machining marks run round the part, so they are long across the barrel axis.
    float gunScratch=gunGrain(vec3(gunPoint.x*1400.,gunPoint.y*1400.,gunPoint.z*26.));
    roughnessFactor=clamp(roughnessFactor*(.55+.9*gunScratch)+.14*(gunBroad-.3),.04,1.);
    normal=normalize(normal+mat3(viewMatrix)*vec3(0.,0.,gunScratch-.5)*.09);
    diffuseColor.rgb*=.86+.2*gunMid;
  #else
    vec3 gunPit=vec3(gunGrain(gunPoint*1300.),gunGrain(gunPoint*1300.+9.),gunGrain(gunPoint*1300.+21.))-.5;
    normal=normalize(normal+mat3(viewMatrix)*gunPit*GUN_GRAIN);
    // Handling leaves glossier patches and a little dust in between.
    roughnessFactor=clamp(roughnessFactor+.26*(gunBroad-.5)+.12*(gunMid-.5),.1,1.);
    diffuseColor.rgb*=.88+.24*gunBroad;
  #endif
`
function weather(material) {
  if (material.userData.weathered) return
  material.userData.weathered = true
  material.defines ??= {}
  if (material.metalness > 0.5) material.defines.GUN_METAL = 1
  else material.defines.GUN_GRAIN = material.roughness > 0.6 ? '0.5' : '0.16'
  material.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'varying vec3 gunPoint;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n gunPoint=position;',
      )
    shader.fragmentShader =
      gunNoise +
      shader.fragmentShader.replace(
        '#include <normal_fragment_maps>',
        '#include <normal_fragment_maps>\n' + gunSurface,
      )
  }
}
function buildGun({ scene }) {
  const gun = scene.clone()
  // The export carries the studio lights and camera of the source script.
  const extra = []
  gun.traverse((node) => {
    if (node.isLight || node.isCamera) extra.push(node)
    if (node.isMesh) {
      node.castShadow = node.receiveShadow = true
      node.material.envMapIntensity = 1.25
      weather(node.material)
    }
  })
  for (const node of extra) node.removeFromParent()
  return gun
}
// The hand model is a rigged pair of arms with an open pose and a fist. Blend the right hand
// between the two until it holds the grip, and fold the left arm away.
function buildHand({ scene, animations }) {
  const arms = cloneSkinned(scene)
  const bones = []
  arms.traverse((node) => {
    if (node.isBone) bones.push(node)
    if (node.isSkinnedMesh) {
      node.frustumCulled = false
      node.castShadow = node.receiveShadow = true
      node.material.envMapIntensity = 1
      // The black fabric would vanish against a dark hall. Lift it to charcoal.
      node.material.color.setScalar(1.7)
    }
  })
  const mixer = new T.AnimationMixer(arms)
  const sample = (name) => {
    const action = mixer.clipAction(animations.find((clip) => clip.name === name))
    action.play()
    mixer.setTime(0.5)
    const pose = bones.map((bone) => [
      bone.position.clone(),
      bone.quaternion.clone(),
      bone.scale.clone(),
    ])
    action.stop()
    return pose
  }
  const open = sample('TakeIdle'),
    fist = sample('Idle')
  mixer.uncacheRoot(arms)
  bones.forEach((bone, i) => {
    bone.position.copy(open[i][0])
    bone.quaternion.copy(open[i][1])
    bone.scale.copy(open[i][2])
    const finger = /^(thumb|index|middle|ring|pink)_L\d*R_\d+$/.exec(bone.name)
    if (finger) bone.quaternion.slerp(fist[i][1], GRIP.curl[finger[1]])
    if (bone.name.startsWith('upperarm_LL')) bone.scale.setScalar(1e-4)
  })
  arms.scale.setScalar(GRIP.scale)
  arms.updateMatrixWorld(true)
  // Carry the wrist to its place on the grip. The rest of the arm follows.
  const wrist = bones.find((bone) => bone.name.startsWith('hand_LR'))
  const position = new T.Vector3(),
    rotation = new T.Quaternion(),
    one = new T.Vector3(1, 1, 1)
  wrist.matrixWorld.decompose(position, rotation, new T.Vector3())
  const from = new T.Matrix4().compose(position, rotation, one).invert()
  const turn = new T.Euler(...GRIP.turn.map(T.MathUtils.degToRad), 'YXZ')
  const holder = new T.Group()
  holder.matrixAutoUpdate = false
  holder.matrix.compose(position.set(...GRIP.at), rotation.setFromEuler(turn), one).multiply(from)
  holder.add(arms)
  return holder
}

// Ease towards a goal and land on it exactly, instead of creeping up on it for ever.
function settle(value, goal, rate, dt) {
  const next = T.MathUtils.damp(value, goal, rate, dt)
  return Math.abs(next - goal) < 0.0005 ? goal : next
}

export function createWash({
  renderer,
  root,
  camera,
  canvas,
  controls,
  floor,
  assets,
  invalidate,
  onChange,
  onAim,
}) {
  const grid = (root.userData.washGrid ??= createGrid(root))
  const volume = createVolume(grid)
  const uniforms = (root.userData.washUniforms ??= {
    washMap: { value: null },
    washMatrix: { value: new T.Matrix4() },
    washOn: { value: 1 },
  })
  uniforms.washFlow ??= { value: new T.Vector4() }
  uniforms.washTime ??= { value: 0 }
  uniforms.washSlide ??= { value: 0 }
  uniforms.washFlow.value.w = 0
  uniforms.washMap.value = volume.texture
  uniforms.washMatrix.value.copy(volume.matrix)
  uniforms.washOn.value = 1
  installWash(root, uniforms)
  // The floor knows where the wheels stand. That is enough to tell tyres from bodywork.
  if (floor?.carSize)
    markTyres(grid, floor.carSize.value.z, floor.carSize.value.w, floor.rearAxle.value)
  const puddles = createPuddles(grid)
  const dryFloor = floor?.wetMap.value
  if (floor) floor.wetMap.value = puddles.texture
  renderer.shadowMap.enabled = true

  const spray = createSpray()
  const sprayScene = new T.Scene()
  sprayScene.add(spray.points)
  // The body of the jet is a ribbon that always faces the viewer, shaded as a dense white
  // stream that tears into streaks and mist as it flies. The droplets ride on top of it.
  const streamNoise = `
    float hash2(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
    float noise2(vec2 p){
      vec2 i=floor(p),f=fract(p);
      f=f*f*(3.-2.*f);
      return mix(mix(hash2(i),hash2(i+vec2(1,0)),f.x),mix(hash2(i+vec2(0,1)),hash2(i+vec2(1)),f.x),f.y);
    }`
  const beam = new T.Mesh(
    new T.PlaneGeometry(2, 1, 1, 45),
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
      uniforms: {
        // The stream as sixteen points from the nozzle to where the water lands, how far
        // along it the water has got since the trigger was pulled, and its length.
        path: { value: Array.from({ length: 16 }, () => new T.Vector3()) },
        grow: { value: 0 },
        span: { value: 1 },
        // Half width at the nozzle and at the target, density, and speed of the streaks.
        shape: { value: new T.Vector4(0.004, 0.08, 0.8, 14) },
        tint: { value: new T.Color(0.9, 0.95, 1) },
        light: { value: 1 },
        time: { value: 0 },
      },
      vertexShader: `
        uniform vec3 path[16];
        uniform vec4 shape;
        varying vec2 at;
        void main(){
          float along=position.y+.5;
          float f=min(along*15.,14.999);
          int a=int(floor(f));
          vec3 p=mix(path[a],path[a+1],f-float(a));
          vec3 axis=normalize(path[a+1]-path[a]+vec3(0.,0.,1e-5));
          vec3 side=normalize(cross(axis,normalize(cameraPosition-p)));
          p+=side*position.x*mix(shape.x,shape.y,pow(along,.85));
          at=vec2(position.x,along);
          // Test depth as if the stream were a little nearer. That keeps the panel it lands on
          // from slicing the ribbon, while a car in front of the stream still hides it.
          vec4 seen=viewMatrix*vec4(p,1.);
          gl_Position=projectionMatrix*seen;
          vec4 nearer=projectionMatrix*vec4(seen.xyz*.93,1.);
          gl_Position.z=nearer.z/nearer.w*gl_Position.w;
        }`,
      fragmentShader:
        streamNoise +
        `
        uniform vec4 shape;
        uniform vec3 tint;
        uniform float light,time,grow,span;
        varying vec2 at;
        void main(){
          if(at.y>grow)discard;
          float s=at.x,d=at.y*span,t=time*shape.w;
          // Thick through the middle, feathered at the rim.
          float core=exp(-s*s*4.2)*smoothstep(1.,.5,abs(s));
          // Long streaks that wander sideways, and a finer grain racing over them.
          float wander=noise2(vec2(d*2.4-t*.4,3.))*1.6;
          float streak=noise2(vec2(s*6.+wander,d*4.-t));
          float grain=noise2(vec2(s*26.,d*20.-t*2.3));
          // Solid at the nozzle. Further out the stream opens into ragged sheets.
          float torn=mix(1.,.3+.9*streak,smoothstep(.04,.55,at.y));
          float alpha=shape.z*core*torn*(.72+.45*grain)*smoothstep(0.,.015,at.y)*mix(1.,.7,at.y);
          gl_FragColor=vec4(tint*light*(.84+.22*grain),clamp(alpha,0.,1.));
        }`,
    }),
  )
  beam.frustumCulled = false
  beam.visible = false
  // Where the stream lands it bursts into a flat crown of spray, seen as a flickering disc.
  const burst = new T.Mesh(
    new T.PlaneGeometry(2, 2),
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        tint: beam.material.uniforms.tint,
        light: { value: 1 },
        time: { value: 0 },
        power: { value: 1 },
      },
      vertexShader: `
        varying vec2 at;
        void main(){
          at=position.xy;
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        }`,
      fragmentShader:
        streamNoise +
        `
        uniform vec3 tint;
        uniform float light,time,power;
        varying vec2 at;
        void main(){
          float r=length(at),turn=atan(at.y,at.x);
          // Jets of spray shoot outwards and die at the rim.
          float rays=noise2(vec2(turn*3.+r*2.,r*3.-time*10.))*(.45+.55*noise2(vec2(turn*9.+2.,r*7.-time*17.)));
          float crown=smoothstep(1.,.2,r)*smoothstep(.02,.3,r)*rays*1.7;
          float heart=exp(-r*r*14.)*.5;
          gl_FragColor=vec4(tint*light,clamp((crown+heart)*power,0.,1.));
        }`,
    }),
  )
  burst.frustumCulled = false
  burst.visible = false
  sprayScene.add(beam, burst)
  const surface = new T.Vector3(),
    reachTo = new T.Vector3(),
    // Where the water in flight comes down, which trails the pointer while the gun swings.
    land = new T.Vector3(),
    aimDir = new T.Vector3(),
    lagDir = new T.Vector3(0, 0, -1),
    bend = new T.Vector3()
  let clock = 0,
    sprayStart = 0

  const gunScene = new T.Scene()
  const gunCamera = new T.PerspectiveCamera(50, 1, 0.035, 100)
  const gun = new T.Group()
  gunScene.add(gun)
  // A key light fixed to the viewer gives the gun crisp highlights in every hall. The room
  // capture supplies the fill, so reflections on the brass and steel still match the hall.
  const key = new T.DirectionalLight(0xfff4e6, 2.4)
  key.position.set(-0.5, 0.9, 0.5)
  key.target.position.set(0.15, -0.2, -0.7)
  key.castShadow = true
  key.shadow.mapSize.set(1024, 1024)
  key.shadow.camera.left = key.shadow.camera.bottom = -0.7
  key.shadow.camera.right = key.shadow.camera.top = 0.7
  key.shadow.camera.near = 0.1
  key.shadow.camera.far = 3
  key.shadow.bias = -0.0006
  key.shadow.normalBias = 0.004
  key.shadow.radius = 5
  gunScene.add(key, key.target)
  // A cool light from behind and to the left draws a bright edge along the barrel and the
  // knuckles, the way a window behind the washer would.
  const rim = new T.DirectionalLight(0xcfe4ff, 1.5)
  rim.position.set(-1.1, 0.5, -1.4)
  rim.target.position.set(0.15, -0.15, -0.7)
  gunScene.add(rim, rim.target)
  let disposed = false
  // Washing, foaming and drying each have a gun of their own. All three share the hand.
  const washer = new T.Group(),
    foamer = new T.Group(),
    blower = new T.Group()
  gun.add(washer, foamer, blower)
  const mount = (file, build, parent) =>
    load(assets + file).then((model) => {
      if (disposed) return
      parent.add(build(model))
      invalidate()
    })
  mount('gun.glb', buildGun, washer)
  mount('foam-gun.glb', buildGun, foamer)
  mount('air-gun.glb', buildGun, blower)
  mount('hand.glb', buildHand, gun)

  // A cached car returns at the stage where the player left it.
  let current = Math.min(grid.stage, stages.length - 1)
  let enabled = true,
    tool = stages[current].tool,
    spraying = false,
    done = false,
    pointerId
  const pointer = new T.Vector2(0.35, -0.2),
    aim = new T.Quaternion(),
    wanted = new T.Quaternion(),
    ray = new T.Raycaster(),
    hit = new T.Vector3(),
    nozzle = new T.Vector3(),
    ground = new T.Plane(new T.Vector3(0, 1, 0), 0)
  // The washer's body counters the arm: swing the gun left and the head drifts right.
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
  const lean = new T.Vector3(),
    leanTo = new T.Vector3(),
    held = { position: new T.Vector3(), quaternion: new T.Quaternion() },
    shift = new T.Vector3()
  let leaning = false
  function leanIn() {
    if (leaning || !enabled || calm) return
    leaning = true
    held.position.copy(camera.position)
    held.quaternion.copy(camera.quaternion)
    camera.position
      .addScaledVector(shift.setFromMatrixColumn(camera.matrixWorld, 0), lean.x)
      .addScaledVector(shift.setFromMatrixColumn(camera.matrixWorld, 1), lean.y)
    camera.rotateZ(lean.z)
    camera.updateMatrixWorld()
  }
  function leanOut() {
    if (!leaning) return
    leaning = false
    camera.position.copy(held.position)
    camera.quaternion.copy(held.quaternion)
    camera.updateMatrixWorld()
  }
  let onCar = false,
    // How dirty the current run-off is, and drips owed to the next frame.
    murk = 0,
    drops = 0,
    seen = false,
    // Time owed to the next step of the lather creeping down, and whether the last one moved.
    // Whether the player has used the tool of the current stage. A stage with nothing left
    // to do must not close itself the moment it is opened.
    worked = false,
    // How hard water is running down the body under the jet, 0 to 1.
    flowing = 0,
    sagOwed = 0,
    creeping = false,
    recoil = 0,
    shown = 0,
    lastReport = 0

  function aimAt() {
    ray.setFromCamera(pointer, camera)
    onCar = trace(grid, ray.ray.origin, ray.ray.direction, hit)
    if (!onCar && !ray.ray.intersectPlane(ground, hit))
      hit.copy(ray.ray.direction).multiplyScalar(12).add(ray.ray.origin)
    return onCar
  }
  // Tell the page where the jet will land and how wide it is there, in CSS pixels.
  function reportAim(active) {
    if (!onAim) return
    if (!enabled || !seen) return onAim(null)
    const radius = reachOf[tool][0] * tuning.brush
    const spread = T.MathUtils.clamp(0.75 + nozzle.distanceTo(hit) * 0.13, 0.8, 1.7)
    const depth = Math.max(0.3, camera.position.distanceTo(hit))
    const height = canvas.clientHeight
    const scale = height / (2 * Math.tan(T.MathUtils.degToRad(camera.fov / 2)))
    onAim({
      x: ((pointer.x + 1) / 2) * canvas.clientWidth,
      y: ((1 - pointer.y) / 2) * height,
      radius: (radius * spread * scale) / depth,
      onCar,
      active,
    })
  }
  function locate(event) {
    // A finger only aims while it is down. A mouse aims all the time.
    seen = event.pointerType === 'mouse' || event.type !== 'pointerup'
    const rect = canvas.getBoundingClientRect()
    pointer.set(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      1 - ((event.clientY - rect.top) / rect.height) * 2,
    )
  }
  function release(event) {
    if (event?.pointerType && event.pointerType !== 'mouse') seen = false
    if (!spraying) return
    spraying = false
    controls.enabled = true
    if (pointerId !== undefined) canvas.releasePointerCapture?.(pointerId)
    pointerId = undefined
    report(true)
  }
  // Runs before OrbitControls sees the event. A press on the car sprays, a press on the room
  // still orbits, so the showroom gestures stay available.
  function down(event) {
    if (!enabled || (event.pointerType === 'mouse' && event.button !== 0)) return
    locate(event)
    if (!aimAt()) return
    // An empty tank gives nothing. Say so instead of spraying.
    if (supply[tool] <= 0) return report(true)
    spraying = true
    sprayStart = clock
    controls.enabled = false
    pointerId = event.pointerId
    canvas.setPointerCapture?.(pointerId)
    invalidate()
  }
  function move(event) {
    if (!enabled) return
    if (spraying && event.pointerId !== pointerId) return
    locate(event)
    invalidate()
  }
  canvas.addEventListener('pointerdown', down, true)
  canvas.addEventListener('pointermove', move)
  canvas.addEventListener('pointerup', release)
  canvas.addEventListener('pointercancel', release)
  window.addEventListener('blur', release)

  function report(force) {
    const now = performance.now()
    if (!force && now - lastReport < 120) return
    lastReport = now
    const p = progress(grid)
    // How far each stage has come, in washing order.
    // Each stage measures work actually done on the body, never a mere touch:
    // loose dirt washed off, lather built up, lather and film rinsed away, water blown off.
    const mark = (grid.marks ??= { foam: p.foam, clean: p.clean, wet: p.wet })
    const left = (now, start, goal) => (start > goal ? Math.max(0, now - goal) / (start - goal) : 0)
    const steps = [
      p.loose / 0.9,
      p.foam / LATHER,
      // Even a little leftover lather shows as white streaks, so the rinse has to be thorough.
      1 - Math.max(left(p.foam, mark.foam, 0.012), left(-p.clean, -mark.clean, -0.985)),
      1 - left(p.wet, mark.wet, 0.06),
      // The finish counts whichever of the two jobs is further along.
      Math.max(p.shine, p.tyre),
    ].map((value) => Math.max(0, Math.min(1, value)))
    // Stages only move forward, so a finished one stays ticked when later work disturbs it.
    // The tool never changes under the player's finger. A finished stage hands over on release.
    let advanced = false
    if (worked && !spraying && grid.stage < stages.length && steps[grid.stage] >= 1) {
      grid.stage++
      advanced = true
      worked = false
      // The next stage measures its progress from where this one left the car.
      grid.marks = { foam: p.foam, clean: p.clean, wet: p.wet }
    }
    if (advanced && grid.stage < stages.length) {
      current = grid.stage
      tool = stages[current].tool
    }
    const finished = grid.stage >= stages.length
    const first = finished && !done
    done = finished
    onChange?.({
      enabled,
      tool,
      spraying,
      empty: supply[tool] <= 0,
      done,
      celebrate: first,
      stage: current,
      unlocked: Math.min(grid.stage, stages.length - 1),
      // A stage that has not started reads as empty, even if its measure happens to be met.
      steps: steps.map((value, i) => (i < grid.stage ? 1 : i > grid.stage ? 0 : value)),
      ...p,
    })
  }

  const local = new T.Vector3(),
    ndc = new T.Vector3(),
    base = new T.Vector3(),
    spot = new T.Vector3(),
    lift = new T.Vector3()
  function poseGun(dt) {
    washer.visible = tool === 'water'
    foamer.visible = tool === 'foam' || cares.includes(tool)
    blower.visible = tool === 'dry'
    // Hold the grip against the right edge of the picture, whatever its shape, so the hand
    // reaches in from outside and the forearm stays out of frame.
    base.copy(REST)
    // On an upright phone the picture is narrow. The gun is held further away and lower, so
    // it stays in the corner and leaves the car in view.
    const upright = Math.max(0, 1 - gunCamera.aspect)
    base.z *= 1 + 0.75 * upright
    base.y -= 0.2 * upright
    base.x = Math.tan(T.MathUtils.degToRad(gunCamera.fov / 2)) * gunCamera.aspect * -base.z - 0.075
    // Find the target as the gun camera sees it. The two lenses differ only in how wide they
    // are, so a straight jet in the room stays straight here, and a barrel that points at this
    // spot lies exactly along the jet.
    const wide =
      Math.tan(T.MathUtils.degToRad(gunCamera.fov / 2)) /
      Math.tan(T.MathUtils.degToRad(camera.fov / 2))
    spot.copy(hit).applyMatrix4(camera.matrixWorldInverse)
    spot.set(spot.x * wide, spot.y * wide, Math.min(spot.z, -0.9))
    // The barrel sits a little above the grip the gun turns about.
    lift.set(0, nozzleOf[tool].y, 0).applyQuaternion(aim)
    local.copy(spot).sub(base).sub(lift).normalize()
    wanted.setFromUnitVectors(FORWARD, local)
    const turning = aim.angleTo(wanted) > 0.0003
    aim.slerp(wanted, 1 - Math.exp(-dt * 26))
    if (!turning) aim.copy(wanted)
    // Still frames are blended into one another to smooth the edges, so the gun has to come
    // to a full stop before it is reported as still. Otherwise its last drift is smeared.
    const from = recoil + shown
    recoil = settle(recoil, spraying ? 1 : 0, 12, dt)
    const shake = spraying ? 0.0012 : 0
    gun.position
      .copy(base)
      .addScaledVector(local, -0.014 * recoil)
      .add(
        ndc
          .set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5)
          .multiplyScalar(shake),
      )
    gun.quaternion.copy(aim)
    shown = settle(shown, enabled ? 1 : 0, 9, dt)
    gun.position.y -= (1 - shown) * 0.6
    gun.visible = shown > 0.01
    gun.updateMatrixWorld(true)
    return turning || recoil + shown !== from
  }
  // The gun camera and the scene camera use different lenses. Carry the nozzle across through
  // screen space so the jet starts exactly at the drawn tip.
  function nozzleInWorld() {
    nozzle.copy(nozzleOf[tool]).applyMatrix4(gun.matrixWorld)
    const depth = -nozzle.z
    ndc.copy(nozzle).applyMatrix4(gunCamera.projectionMatrix)
    const half = Math.tan(T.MathUtils.degToRad(camera.fov / 2))
    nozzle
      .set(ndc.x * half * camera.aspect * depth, ndc.y * half * depth, -depth)
      .applyMatrix4(camera.matrixWorld)
  }

  return {
    grid,
    get enabled() {
      return enabled
    },
    get tool() {
      return tool
    },
    setEnabled(value) {
      enabled = Boolean(value)
      uniforms.washOn.value = Number(enabled)
      if (!enabled) release()
      invalidate()
      report(true)
    },
    setTool(id) {
      if (!tools.includes(id)) throw RangeError('Unknown wash tool ' + id)
      tool = id
      report(true)
    },
    // Pick any stage. Moving ahead of the wash closes the stages before it, so the player
    // decides when the lather is thick enough or the rinse is done.
    setStage(index) {
      if (!stages[index]) return false
      if (index > grid.stage) {
        grid.stage = index
        grid.marks = undefined
        worked = false
      }
      current = index
      tool = stages[index].tool
      report(true)
      return true
    },
    // Leave the current stage: on to the next one, or out of the wash after the last.
    next() {
      if (current < stages.length - 1) return this.setStage(current + 1)
      grid.stage = stages.length
      report(true)
      return true
    },
    // grime scales how dirty the car comes in. 1 is an ordinary dirty car.
    reset(grime = 1) {
      soil(grid, grime)
      volume.refresh()
      puddles.refresh()
      done = false
      worked = false
      current = 0
      tool = stages[0].tool
      invalidate()
      report(true)
    },
    report: () => report(true),
    // Advance one frame. Returns true while the image keeps changing.
    update(dt) {
      gunCamera.aspect = camera.aspect
      gunCamera.updateProjectionMatrix()
      // Squeeze the gun into the front of the depth range so it never dips into the car.
      gunCamera.projectionMatrix.premultiply(SQUEEZE)
      gunCamera.projectionMatrixInverse.copy(gunCamera.projectionMatrix).invert()
      camera.updateMatrixWorld()
      // Ease the head towards the side opposite the gun. Aim through the leaned camera so
      // the jet lands where the picture shows it.
      const ease = 1 - Math.exp(-dt * 3.2)
      const swing = seen ? tuning.sway : 0
      leanTo.set(-pointer.x * 0.085, -pointer.y * 0.03, -pointer.x * 0.008).multiplyScalar(swing)
      const swaying = lean.distanceTo(leanTo) > 0.0001
      if (swaying) lean.lerp(leanTo, ease)
      else lean.copy(leanTo)
      leanIn()
      if (enabled) aimAt()
      let moving = poseGun(dt)
      nozzleInWorld()
      // Water takes time to arrive, so the far end of the stream trails the gun. The stream is
      // one smooth curve: it leaves along the barrel and bends round to where the water is
      // coming down, a spot that follows the aim with a delay. One curve cannot kink, however
      // hard the gun is swung or wherever the aim jumps.
      clock += dt
      const range = aimDir.copy(hit).sub(nozzle).length()
      aimDir.divideScalar(range || 1)
      const speed = speedOf(tool)
      // The further the water has to fly, the longer the far end takes to catch up.
      const delay = 0.03 + (tuning.lag * Math.min(range, 9)) / speed
      if (spraying) {
        lagDir.lerp(aimDir, 1 - Math.exp(-dt / delay)).normalize()
        // However fast the gun turns, the far end stays within a set angle of the barrel.
        const behind = lagDir.angleTo(aimDir),
          most = T.MathUtils.degToRad(tuning.swing)
        if (behind > most) lagDir.lerp(aimDir, 1 - most / behind).normalize()
      } else lagDir.copy(aimDir)
      // Follow the delayed heading from the nozzle to whatever it meets first.
      let landOn = trace(grid, nozzle, lagDir, land)
      if (!landOn) {
        const floorAt = lagDir.y < -0.001 ? -nozzle.y / lagDir.y : Infinity
        land.copy(nozzle).addScaledVector(lagDir, Math.min(floorAt, tuning.range))
        // Past its range the stream has spent itself and comes down.
        if (floorAt > tuning.range) land.y = 0
      }
      const reach = nozzle.distanceTo(land)
      bend.copy(nozzle).addScaledVector(aimDir, reach * tuning.bend)
      const path = beam.material.uniforms.path.value
      let span = 0
      for (let q = 0; q < path.length; q++) {
        const s = q / (path.length - 1),
          r = 1 - s
        path[q]
          .copy(nozzle)
          .multiplyScalar(r * r)
          .addScaledVector(bend, 2 * r * s)
          .addScaledVector(land, s * s)
        if (q) span += path[q].distanceTo(path[q - 1])
      }
      // A fresh pull of the trigger grows out from the nozzle.
      const grown = spraying
        ? Math.min(1, ((clock - sprayStart) * speed) / Math.max(reach, 0.01))
        : 0
      const arrived = grown >= 1
      let kind
      if (spraying) {
        // The tank of the tool in hand drains while the trigger is held.
        supply[tool] -= dt
        if (supply[tool] <= 0) {
          supply[tool] = 0
          release()
        }
      }
      const caring = cares.includes(tool)
      if (spraying) {
        kind = caring ? 'coat' : tool
        const [radius, strength] = reachOf[tool]
        // The cone widens with distance and loses force.
        const distance = nozzle.distanceTo(land)
        const spread = T.MathUtils.clamp(0.75 + distance * 0.13, 0.8, 1.7)
        if (landOn && arrived) {
          const touched = brush(
            grid,
            land,
            radius * spread * tuning.brush,
            tool,
            ((tool === 'water' ? tuning.dirt : 1) * strength * dt) / spread,
          )
          if (touched) volume.upload(renderer, touched)
          if (current === grid.stage) worked = true
          if (caring) {
            // A coat stays where it is sprayed. Nothing runs off.
          } else if (tool === 'dry') puddles.splash(land.x, land.z, 0.5, -0.5 * dt)
          else {
            // Whatever lands on the body runs down, drips off and collects underneath, and it
            // takes the dirt it loosened with it.
            const muddy = Math.min(1, (touched?.removed ?? 0) / (9000 * dt + 1))
            murk = Math.max(muddy, murk * Math.exp(-dt * 2.5))
            if (tool === 'water') {
              drops += dt * 70
              while (drops >= 1) {
                drops--
                spray.drip(land, murk)
              }
              // Rinsed lather goes down with the water.
              const suds = Math.min(1, (touched?.rinsed ?? 0) / (9000 * dt + 1)) * 1.4 * dt
              puddles.splash(land.x, land.z, 0.42, 1.5 * dt, murk, suds)
            } else puddles.splash(land.x, land.z, 0.42, 0.3 * dt, 0, 0.02 * dt)
          }
        } else if (arrived && land.y < 0.05 && !caring) {
          if (tool === 'foam') puddles.splash(land.x, land.z, 0.34, 0.5 * dt, 0, 1.5 * dt)
          else
            puddles.splash(
              land.x,
              land.z,
              tool === 'dry' ? 0.5 : 0.32,
              (tool === 'dry' ? -1.6 : 2.2) * dt,
            )
        }
        report(false)
        moving = true
      }
      // Lather is heavy enough to slide. It creeps down the panels and lets go at the sills.
      sagOwed += dt
      if (sagOwed >= 0.1 && (grid.lathered || creeping)) {
        sagOwed = 0
        const slid = sag(grid)
        creeping = Boolean(slid)
        if (slid) {
          volume.upload(renderer, slid)
          const { drips } = slid
          for (let i = 0; i < drips.length; i += 4)
            puddles.splash(drips[i], drips[i + 2], 0.09, 0.003, 0, drips[i + 3] / 2200)
          for (let n = Math.min(7, drips.length / 4); n > 0; n--) {
            const i = Math.floor((Math.random() * drips.length) / 4) * 4
            spray.clump(drips[i], drips[i + 1], drips[i + 2])
          }
          report(false)
        }
      }
      if (creeping) {
        // The texture of the lather drifts down with it, so the slide reads as a flow.
        uniforms.washSlide.value = (uniforms.washSlide.value + dt) % 900
        moving = true
      }
      const pouring = arrived && landOn && tool === 'water'
      flowing = T.MathUtils.damp(flowing, pouring ? 1 : 0, pouring ? 6 : 1.4, dt)
      if (pouring) uniforms.washFlow.value.set(land.x, land.y, land.z, flowing)
      else uniforms.washFlow.value.w = flowing < 0.01 ? 0 : flowing
      if (uniforms.washFlow.value.w > 0) {
        uniforms.washTime.value = (uniforms.washTime.value + dt) % 600
        moving = true
      }
      const landed = arrived && landOn && tool !== 'dry' && !caring
      if (landed) facing(grid, land, surface)
      spray.update(dt, nozzle, land, kind, landed ? surface : undefined)
      beam.visible = spraying && tool !== 'dry'
      burst.visible = beam.visible && arrived && !caring
      if (beam.visible) {
        const radius = reachOf[tool][0] * tuning.brush
        const wide = radius * T.MathUtils.clamp(0.75 + nozzle.distanceTo(land) * 0.13, 0.8, 1.7)
        const look = beam.material.uniforms
        look.grow.value = grown
        look.span.value = span
        if (caring) {
          look.shape.value.set(0.006, wide * 0.7, 0.28, 8)
          look.tint.value.setRGB(0.92, 0.96, 1)
        } else if (tool === 'foam') {
          look.shape.value.set(0.012, wide * 0.85, 0.92, 6)
          look.tint.value.setRGB(1, 1, 1)
        } else {
          look.shape.value.set(0.004, wide * 0.5, 0.8, 15)
          look.tint.value.setRGB(0.9, 0.95, 1)
        }
        look.time.value = (look.time.value + dt) % 100
        // Keep the crown in front of the panel it bursts on, so the car does not cut it in
        // half, but let a car that stands in front of the landing spot hide it.
        reachTo.copy(camera.position).sub(land).normalize()
        burst.position.copy(land).addScaledVector(reachTo, 0.07 * camera.position.distanceTo(land))
        burst.quaternion.copy(camera.quaternion)
        burst.scale.setScalar(wide * (tool === 'foam' ? 1.5 : 1.9))
        burst.material.uniforms.time.value = look.time.value
        burst.material.uniforms.power.value = (tool === 'foam' ? 0.5 : 0.42) * tuning.crown
      }
      if (puddles.flow(dt)) moving = true
      // Drops keep falling into the puddles for a moment after the water stops.
      if (floor) {
        const stir = floor.wetStir.value
        const raining = spraying && tool !== 'dry' && !caring
        stir.y = T.MathUtils.damp(stir.y, raining ? 1 : 0, raining ? 4 : 0.7, dt)
        if (stir.y < 0.02) stir.y = 0
        else {
          stir.x = (stir.x + dt) % 500
          moving = true
        }
      }
      reportAim(spraying)
      leanOut()
      return moving || spray.active || swaying
    },
    // Lean the camera for the frame about to be drawn, and straighten it again afterwards
    // so the orbit controls never see the offset.
    leanIn,
    leanOut,
    // Draw into the bound scene target after the car and the room.
    draw(scene, night) {
      const clear = renderer.autoClear
      renderer.autoClear = false
      const size = renderer.getDrawingBufferSize(new T.Vector2())
      spray.points.material.uniforms.scale.value =
        size.y / (2 * Math.tan(T.MathUtils.degToRad(camera.fov / 2)))
      spray.points.material.uniforms.light.value.setScalar(night ? 0.5 : 1.05)
      beam.material.uniforms.light.value = burst.material.uniforms.light.value = night ? 0.5 : 1.05
      if (spray.active || beam.visible) renderer.render(sprayScene, camera)
      if (gun.visible && gun.children.length) {
        gunScene.environment = scene.environment
        gunScene.environmentIntensity = scene.environmentIntensity
        key.intensity = night ? 1.1 : 2.4
        rim.intensity = night ? 0.9 : 1.5
        renderer.render(gunScene, gunCamera)
      }
      renderer.autoClear = clear
    },
    dispose() {
      disposed = true
      release()
      canvas.removeEventListener('pointerdown', down, true)
      canvas.removeEventListener('pointermove', move)
      canvas.removeEventListener('pointerup', release)
      canvas.removeEventListener('pointercancel', release)
      window.removeEventListener('blur', release)
      spray.dispose()
      for (const mesh of [beam, burst]) {
        mesh.geometry.dispose()
        mesh.material.dispose()
      }
      volume.dispose()
      if (floor) {
        floor.wetMap.value = dryFloor
        floor.wetStir.value.y = 0
      }
      puddles.dispose()
      key.shadow.map?.dispose()
    },
  }
}
