// Coordinate lighting and floor state across hall transitions. Release room-specific GPU
// resources before installing the next room.
import { selfShadow } from './self-shadow.js'
import { roomProjection } from './projection.js'
import { projectCar } from './car-shadow.js'
import { hallFloor } from './hall-floor.js'
import { architecture } from '../halls/halls.js'
import { lightingMaps } from './softboxes.js'
import { floorReflector } from './reflector.js'
import { captureRoom } from './probe.js'
export function createLighting(
  renderer,
  scene,
  footprint,
  lowProfile,
  root,
  doors = [],
  headlamps = [],
) {
  const { evening, flat } = lightingMaps(renderer, lowProfile)
  const { floor, original, mirror, beginSample } = floorReflector(scene, footprint)
  original.uniforms.headlamps = {
    value: headlamps.map(({ origin: [x, y, z], width, power }) => ({
      origin: { x, y, z },
      width,
      power,
    })),
  }
  original.uniforms.lampsOn = { value: false }
  let contact, cast
  let hall, space, map, bakedNight
  function clearRoom() {
    if (hall) {
      scene.remove(hall.room)
      hall.dispose()
      floor.material.dispose()
      floor.material = original
      map?.dispose()
      hall = map = null
    }
  }
  function bakeRoom(night) {
    // The probe captures the room from the car's position. Orbiting the camera
    // or changing paint leaves it valid. clearRoom() discards it on hall changes.
    if (map && bakedNight === night) return
    const next = captureRoom({
      renderer,
      scene,
      hall,
      space,
      night,
      evening,
      footprint: original.uniforms.carSize.value,
    })
    map?.dispose()
    map = next
    bakedNight = night
  }
  const shadow = selfShadow(renderer, root)
  const projection = roomProjection(root)
  function update(night, boxes, mirror, emit) {
    original.uniforms.lampsOn.value = emit
    shadow.update(space, hall?.shadows?.sun, night, boxes)
    projection(boxes ? space : null, !night && hall?.shadows?.sun)
    scene.environment = flat.texture
    original.uniforms.dark.value = Number(night)
    original.uniforms.strength.value = Number(mirror)
    scene.environmentIntensity = night ? 2.27 : 1
    if (hall) {
      hall.night.value = Number(night)
      if (boxes) {
        bakeRoom(night)
        scene.environment = map.texture
        scene.environmentIntensity =
          { alpine: 0.85, rotunda: 0.73, vector: 1.5, garage: 0.88 }[space] * (night ? 1.78 : 1)
      }
    }
  }
  // Suppress only the floor reflection while drawing the side mirrors. Hiding
  // the whole floor would also remove its contact shadows from their view.
  update.drawMirrors = (mirrors, camera) => {
    const strength = original.uniforms.strength
    const previous = strength.value
    strength.value = 0
    try {
      mirrors.draw(renderer, scene, camera)
    } finally {
      strength.value = previous
    }
  }
  update.beginSample = beginSample
  update.floorUniforms = original.uniforms
  update.setHall = (id, maps) => {
    if (space === id) return
    const next = architecture(id, maps)
    clearRoom()
    hall = next
    space = id
    refreshFloor()
    floor.material = hallFloor(
      maps.floor,
      original.uniforms,
      hall.shadows,
      id,
      contact,
      cast,
      maps.garage?.[2],
    )
    scene.add(hall.room)
  }
  update.refreshShadow = () => {
    shadow.refresh()
    refreshFloor()
  }
  function refreshFloor() {
    contact ??= projectCar(renderer, root, doors)
    contact.refresh()
    if (hall?.shadows) {
      cast ??= projectCar(renderer, root, doors, hall.shadows.sun)
      cast.refresh()
    }
  }
  update.dispose = () => {
    clearRoom()
    shadow.dispose()
    contact?.dispose()
    cast?.dispose()
    for (const target of [evening, flat, mirror]) target.dispose()
    scene.environment = null
  }
  return update
}
