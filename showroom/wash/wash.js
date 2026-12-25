// Turn the viewer into a wash bay. The hand-held gun is drawn over the finished scene with its
// own lens, so it keeps one size on screen while the showroom camera zooms.
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { createGrid, createVolume, installWash, trace, brush, progress, soil } from './dirt.js'
import { createSpray } from './spray.js'

export const tools = ['water', 'foam', 'dry']
// Brush radius in metres and strength per second.
const reachOf = { water: [0.15, 1.5], foam: [0.2, 1.1], dry: [0.22, 1.2] }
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
  assets,
  invalidate,
  onChange,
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

  let enabled = true,
    tool = 'water',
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
    floor = new T.Plane(new T.Vector3(0, 1, 0), 0)
  let onCar = false,
    recoil = 0,
    shown = 0,
    lastReport = 0

  function aimAt() {
    ray.setFromCamera(pointer, camera)
    onCar = trace(grid, ray.ray.origin, ray.ray.direction, hit)
    if (!onCar && !ray.ray.intersectPlane(floor, hit))
      hit.copy(ray.ray.direction).multiplyScalar(12).add(ray.ray.origin)
    return onCar
  }
  function locate(event) {
    const rect = canvas.getBoundingClientRect()
    pointer.set(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      1 - ((event.clientY - rect.top) / rect.height) * 2,
    )
  }
  function release() {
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
    const finished = p.clean > 0.985 && p.foam < 0.03 && p.wet < 0.06
    const first = finished && !done
    done = finished
    onChange?.({ enabled, tool, spraying, done, celebrate: first, ...p })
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
    reset() {
      soil(grid)
      volume.refresh()
      done = false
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
        }
        report(false)
        moving = true
      }
      spray.update(dt, nozzle, hit, kind)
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
      key.shadow.map?.dispose()
    },
  }
}
