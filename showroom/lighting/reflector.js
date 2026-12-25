// Keep the reflection texture and its projection matrix together. Reuse the central sample for
// subsequent jittered hall frames.
import { CABIN_GLASS_LAYER } from '../core/layers.js'
import * as T from 'three'
import { Reflector } from 'three/addons/objects/Reflector.js'

export function floorReflector(scene, footprint) {
  // Four samples preserve narrow light strips before the mip chain is generated.
  const floor = new Reflector(new T.PlaneGeometry(90, 90), { multisample: 4 })
  const original = floor.material
  // Keep Three's live textureMatrix and tDiffuse references when swapping PBR floors.
  const uniforms = original.uniforms
  uniforms.carSize = { value: new T.Vector4(...footprint.slice(0, 4)) }
  uniforms.rearAxle = { value: footprint[4] ?? footprint[3] }
  uniforms.dark = { value: 0 }
  uniforms.strength = { value: 1 }
  // A dry floor by default. Wash mode swaps in its puddle map.
  const dry = new T.DataTexture(new Uint8Array([0]), 1, 1, T.RedFormat)
  dry.needsUpdate = true
  uniforms.wetMap = { value: dry }
  // Seconds of animation and strength of the rings that falling drops raise in the puddles.
  uniforms.wetStir = { value: new T.Vector2() }
  const mirror = floor.getRenderTarget()
  mirror.texture.generateMipmaps = true
  mirror.texture.minFilter = T.LinearMipmapLinearFilter
  const reflect = floor.onBeforeRender
  let reuseMirror = false
  // Odd mip levels can drop alternating rows of narrow lamps. A power-of-two
  // mirror gives every source texel the same weight in the filtered result.
  function mirrorSize(n) {
    return Math.min(1024, T.MathUtils.ceilPowerOfTwo(Math.max(1, n * 0.375)))
  }
  floor.onBeforeRender = function (renderer, scene, camera, ...args) {
    if (reuseMirror || original.uniforms.strength.value === 0) return
    const width = mirrorSize(renderer.domElement.width)
    const height = mirrorSize(renderer.domElement.height)
    mirror.setSize(width, height)
    this.getReflectionCamera(camera).layers.enable(CABIN_GLASS_LAYER)
    reflect.call(this, renderer, scene, camera, ...args)
  }
  floor.rotation.x = -Math.PI / 2
  // The vehicle adapters place the tread on y=0. A small overlap avoids a
  // bright seam where the polygonal tread just grazes its reflection.
  floor.position.y = 0.0005
  scene.add(floor)
  return {
    floor,
    original,
    mirror,
    beginSample(index) {
      reuseMirror = index > 0
    },
  }
}
