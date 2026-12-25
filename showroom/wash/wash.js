// Turn the viewer into a wash bay. The hand-held gun is drawn over the finished scene with its
// own lens, so it keeps one size on screen while the showroom camera zooms.
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import {
  createGrid,
  createVolume,
  createPuddles,
  installWash,
  trace,
  brush,
  progress,
  soil,
} from './dirt.js'
import { createSpray } from './spray.js'

export const tools = ['water', 'foam', 'dry']
// A wash always runs in this order. Each stage fixes its tool and unlocks the next one.
export const stages = [
  { id: 'prewash', tool: 'water' },
  { id: 'foam', tool: 'foam' },
  { id: 'rinse', tool: 'water' },
  { id: 'dry', tool: 'dry' },
]
// How thick the lather must lie, averaged over the body, before the foam stage counts as done.
const LATHER = 0.72
// Brush radius in metres and strength per second.
const reachOf = { water: [0.15, 1], foam: [0.17, 1], dry: [0.19, 1] }
// Where the grip rests in front of the gun camera, and the nozzle in the model's own frame.
const REST = new T.Vector3(0.27, -0.165, -0.62)
const NOZZLE = new T.Vector3(0, 0.026, -0.765)
const FORWARD = new T.Vector3(0, 0, -1)
// The relaxed pose shows the gun's left flank. Following the cursor all the way would point the
// lance straight down the line of sight and hide it behind the housing.
const RELAXED = new T.Quaternion().setFromEuler(new T.Euler(0.05, 0.2, 0))
const FOLLOW = 0.7
// Clip-space z' = 0.02 z - 0.98 w keeps x, y and w, so the picture itself is unchanged.
const SQUEEZE = new T.Matrix4().set(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0.02, -0.98, 0, 0, 0, 1)
let gunModel

function loadGun(url) {
  gunModel ??= new GLTFLoader().loadAsync(url).then(({ scene }) => {
    // The export carries the studio lights and camera of the source script.
    const extra = []
    scene.traverse((node) => {
      if (node.isLight || node.isCamera) extra.push(node)
      if (node.isMesh) {
        node.castShadow = node.receiveShadow = true
        node.material.envMapIntensity = 1
        // Thin rubber lets some light through. A soft sheen along the silhouette stands in
        // for that glow and separates the glove from a dark hall.
        if (node.material.name === 'rubber' && node.material.color.b > 0.3) {
          node.material.sheen = 0.9
          node.material.sheenRoughness = 0.45
          node.material.sheenColor = new T.Color(0.42, 0.66, 1)
          node.material.clearcoat = 0.35
          node.material.clearcoatRoughness = 0.38
        }
      }
    })
    for (const node of extra) node.removeFromParent()
    return scene
  })
  return gunModel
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
  uniforms.washMap.value = volume.texture
  uniforms.washMatrix.value.copy(volume.matrix)
  uniforms.washOn.value = 1
  installWash(root, uniforms)
  const puddles = createPuddles(grid)
  const dryFloor = floor?.wetMap.value
  if (floor) floor.wetMap.value = puddles.texture
  renderer.shadowMap.enabled = true

  const spray = createSpray()
  const sprayScene = new T.Scene()
  sprayScene.add(spray.points)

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
  let disposed = false
  loadGun(assets + 'gun.glb').then((scene) => {
    if (disposed) return
    gun.add(scene.clone())
    invalidate()
  })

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
    full = new T.Quaternion(),
    ray = new T.Raycaster(),
    hit = new T.Vector3(),
    nozzle = new T.Vector3(),
    ground = new T.Plane(new T.Vector3(0, 1, 0), 0)
  let onCar = false,
    // How dirty the current run-off is, and drips owed to the next frame.
    murk = 0,
    drops = 0,
    seen = false,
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
    if (!active) aimAt()
    const [radius] = reachOf[tool]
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
    spraying = true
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
      1 - Math.max(left(p.foam, mark.foam, 0.006), left(-p.clean, -mark.clean, -0.985)),
      1 - left(p.wet, mark.wet, 0.06),
    ].map((value) => Math.max(0, Math.min(1, value)))
    // Stages only move forward, so a finished one stays ticked when later work disturbs it.
    let advanced = false
    if (grid.stage < stages.length && steps[grid.stage] >= 1) {
      grid.stage++
      advanced = true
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
    ndc = new T.Vector3()
  function poseGun(dt) {
    // Point the lance at the spot under the cursor as the gun camera sees it.
    const half = Math.tan(T.MathUtils.degToRad(gunCamera.fov / 2))
    local
      .set(pointer.x * half * gunCamera.aspect, pointer.y * half, -1)
      .multiplyScalar(3.2)
      .sub(REST)
      .normalize()
    wanted.setFromUnitVectors(FORWARD, local)
    wanted.copy(full.copy(RELAXED).slerp(wanted, FOLLOW))
    const before = aim.angleTo(wanted)
    aim.slerp(wanted, 1 - Math.exp(-dt * 14))
    recoil = T.MathUtils.damp(recoil, spraying ? 1 : 0, 12, dt)
    const shake = spraying ? 0.0016 : 0
    gun.position
      .copy(REST)
      .addScaledVector(local, -0.014 * recoil)
      .add(
        ndc
          .set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5)
          .multiplyScalar(shake),
      )
    // Narrow screens leave less room beside the car, so tuck the hand closer to the corner.
    gun.position.x *= Math.min(1, 0.55 + 0.45 * gunCamera.aspect)
    gun.quaternion.copy(aim)
    shown = T.MathUtils.damp(shown, enabled ? 1 : 0, 9, dt)
    gun.position.y -= (1 - shown) * 0.6
    gun.visible = shown > 0.01
    gun.updateMatrixWorld(true)
    return (
      before > 0.002 ||
      Math.abs(recoil - (spraying ? 1 : 0)) > 0.01 ||
      Math.abs(shown - (enabled ? 1 : 0)) > 0.01
    )
  }
  // The gun camera and the scene camera use different lenses. Carry the nozzle across through
  // screen space so the jet starts exactly at the drawn tip.
  function nozzleInWorld() {
    nozzle.copy(NOZZLE).applyMatrix4(gun.matrixWorld)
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
    // Go back to a finished stage or on to the one just unlocked. Later stages stay locked.
    setStage(index) {
      if (!stages[index] || index > grid.stage) return false
      current = index
      tool = stages[index].tool
      report(true)
      return true
    },
    reset() {
      soil(grid)
      volume.refresh()
      puddles.refresh()
      done = false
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
      let moving = poseGun(dt)
      nozzleInWorld()
      let kind
      if (spraying) {
        aimAt()
        kind = tool
        const [radius, strength] = reachOf[tool]
        // The cone widens with distance and loses force.
        const distance = nozzle.distanceTo(hit)
        const spread = T.MathUtils.clamp(0.75 + distance * 0.13, 0.8, 1.7)
        if (onCar) {
          const touched = brush(grid, hit, radius * spread, tool, (strength * dt) / spread)
          if (touched) volume.upload(renderer, touched)
          if (tool === 'dry') puddles.splash(hit.x, hit.z, 0.5, -0.5 * dt)
          else {
            // Whatever lands on the body runs down, drips off and collects underneath, and it
            // takes the dirt it loosened with it.
            const muddy = Math.min(1, (touched?.removed ?? 0) / (9000 * dt + 1))
            murk = Math.max(muddy, murk * Math.exp(-dt * 2.5))
            drops += dt * (tool === 'water' ? 70 : 22)
            while (drops >= 1) {
              drops--
              spray.drip(hit, tool === 'water' ? murk : 0)
            }
            puddles.splash(hit.x, hit.z, 0.42, 1.5 * dt, tool === 'water' ? murk : 0)
          }
        } else if (hit.y < 0.05) {
          puddles.splash(
            hit.x,
            hit.z,
            tool === 'dry' ? 0.5 : 0.32,
            (tool === 'dry' ? -1.6 : 2.2) * dt,
          )
        }
        report(false)
        moving = true
      }
      spray.update(dt, nozzle, hit, kind)
      if (puddles.flow(dt)) moving = true
      reportAim(spraying)
      return moving || spray.active
    },
    // Draw into the bound scene target after the car and the room.
    draw(scene, night) {
      const clear = renderer.autoClear
      renderer.autoClear = false
      const size = renderer.getDrawingBufferSize(new T.Vector2())
      spray.points.material.uniforms.scale.value =
        size.y / (2 * Math.tan(T.MathUtils.degToRad(camera.fov / 2)))
      spray.points.material.uniforms.light.value.setScalar(night ? 0.5 : 1.05)
      if (spray.active) renderer.render(sprayScene, camera)
      if (gun.visible && gun.children.length) {
        gunScene.environment = scene.environment
        gunScene.environmentIntensity = scene.environmentIntensity
        key.intensity = night ? 1.1 : 2.4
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
      volume.dispose()
      if (floor) floor.wetMap.value = dryFloor
      puddles.dispose()
      key.shadow.map?.dispose()
    },
  }
}
