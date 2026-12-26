// Simulate the jet on the CPU. A few hundred points are enough for a continuous stream, and
// each one turns into mist where the jet meets the car or the floor.
import * as T from 'three'
import { tuning } from './tuning.js'

const LIMIT = 2200
// How fast each stream travels, in m/s. Slow enough that a swing of the gun shows as a bend.
export const speedOf = (kind) =>
  kind === 'water'
    ? tuning.waterSpeed
    : kind === 'foam'
      ? tuning.foamSpeed
      : kind === 'dry'
        ? 22
        : 9
const kinds = {
  // Cone half-angle in radians, point size in metres, opacity, emission per second.
  water: { cone: 0.024, size: 0.017, alpha: 0.4, rate: 380, splash: 1 },
  foam: { cone: 0.075, size: 0.017, alpha: 0.85, rate: 620, splash: 0.5 },
  dry: { cone: 0.06, size: 0.07, alpha: 0.05, rate: 260, splash: 0 },
  // A fine mist of wax, ceramic or tyre dressing.
  coat: { cone: 0.09, size: 0.03, alpha: 0.16, rate: 320, splash: 0 },
}

export function createSpray() {
  const position = new Float32Array(LIMIT * 3),
    velocity = new Float32Array(LIMIT * 3),
    // Remaining life, total life, size, opacity.
    state = new Float32Array(LIMIT * 4),
    // Distance left before the particle reaches the target. Negative once it is mist.
    reach = new Float32Array(LIMIT),
    splash = new Float32Array(LIMIT),
    tint = new Float32Array(LIMIT)
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.BufferAttribute(position, 3).setUsage(T.DynamicDrawUsage))
  geometry.setAttribute('state', new T.BufferAttribute(state, 4).setUsage(T.DynamicDrawUsage))
  geometry.setAttribute('tint', new T.BufferAttribute(tint, 1).setUsage(T.DynamicDrawUsage))
  const material = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { scale: { value: 1 }, light: { value: new T.Color(1, 1, 1) } },
    vertexShader: `
      attribute vec4 state;
      attribute float tint;
      uniform float scale;
      varying float fade,mud;
      void main(){
        vec4 mv=modelViewMatrix*vec4(position,1.);
        mud=tint;
        gl_Position=projectionMatrix*mv;
        float life=clamp(state.x/max(state.y,.0001),0.,1.);
        fade=state.w*smoothstep(0.,.25,life)*smoothstep(1.,.8,life);
        // A droplet leaves the nozzle as a speck and opens up as it flies.
        gl_PointSize=state.x>0.?clamp(state.z*mix(1.,.3,life*life)*scale/max(.05,-mv.z),1.,tint<0.?46.:420.):0.;
      }`,
    fragmentShader: `
      uniform vec3 light;
      varying float fade,mud;
      void main(){
        vec2 p=gl_PointCoord-.5;
        float d=dot(p,p)*4.;
        if(d>1.)discard;
        // A soft core with a brighter rim reads as a droplet catching the room light.
        float body=(1.-d)*(1.-d);
        if(mud<-1.5){
          // A soap bubble: a clear film with a bright rim, a window glint and a hint of colour.
          float rim=smoothstep(.55,.95,d)*smoothstep(1.,.9,d);
          float glint=smoothstep(.06,0.,length(p-vec2(-.17,-.19)))+.5*smoothstep(.04,0.,length(p-vec2(.2,.22)));
          vec3 film=.75+.25*cos(6.283*(d*1.4+vec3(0.,.33,.67)));
          gl_FragColor=vec4(light*mix(film,vec3(1.),glint),fade*clamp(rim*.75+glint+.07,0.,1.));
          return;
        }
        // A tint of minus one marks lather: a white fleck, shaded so it reads as a round blob.
        vec3 suds=vec3(.97,.98,1.)*(1.-.28*smoothstep(-.3,.5,p.y)*d);
        vec3 drop=mud<0.?suds:mix(vec3(.75+.5*d),vec3(.3,.21,.13),mud);
        gl_FragColor=vec4(light*drop,fade*(mud<0.?smoothstep(1.,.7,d):body));
      }`,
  })
  const points = new T.Points(geometry, material)
  points.frustumCulled = false
  let cursor = 0,
    debt = 0,
    alive = 0
  const axis = new T.Vector3(),
    side = new T.Vector3(),
    up = new T.Vector3(),
    dir = new T.Vector3()
  function spawn(origin, target, kind) {
    const k = kinds[kind]
    const i = cursor
    cursor = (cursor + 1) % LIMIT
    axis.copy(target).sub(origin)
    const distance = axis.length()
    axis.divideScalar(distance || 1)
    side.set(1, 0, 0)
    if (Math.abs(axis.x) > 0.9) side.set(0, 1, 0)
    up.crossVectors(axis, side).normalize()
    side.crossVectors(up, axis)
    const angle = Math.random() * Math.PI * 2,
      spread = Math.sqrt(Math.random()) * k.cone
    dir
      .copy(axis)
      .addScaledVector(side, Math.cos(angle) * spread)
      .addScaledVector(up, Math.sin(angle) * spread)
      .normalize()
    const speed = speedOf(kind) * (0.9 + 0.2 * Math.random())
    // Start a random fraction of a frame along the jet so the stream has no visible pulses.
    const lead = Math.random() * 0.05
    position[i * 3] = origin.x + dir.x * lead
    position[i * 3 + 1] = origin.y + dir.y * lead
    position[i * 3 + 2] = origin.z + dir.z * lead
    velocity[i * 3] = dir.x * speed
    velocity[i * 3 + 1] = dir.y * speed
    velocity[i * 3 + 2] = dir.z * speed
    const life = distance / speed + 0.02
    state[i * 4] = state[i * 4 + 1] = life
    // Lather leaves the cannon as flecks of every size, most of them small.
    const fleck = kind === 'foam' ? 0.45 + 1.9 * Math.random() ** 3 : 0.7 + 0.6 * Math.random()
    state[i * 4 + 2] = k.size * fleck
    state[i * 4 + 3] = k.alpha
    reach[i] = distance
    // Remember how lively the impact should be. Zero means the particle just ends.
    splash[i] = k.splash
    tint[i] = kind === 'foam' ? -1 : 0
  }
  return {
    points,
    // Water running off the body: a drop that falls from where the jet landed.
    // A clump of lather letting go of the body. It is light, so it sinks slowly.
    clump(x, y, z) {
      const i = cursor
      cursor = (cursor + 1) % LIMIT
      position[i * 3] = x
      position[i * 3 + 1] = y
      position[i * 3 + 2] = z
      velocity[i * 3] = velocity[i * 3 + 2] = 0
      velocity[i * 3 + 1] = -0.05
      state[i * 4] = state[i * 4 + 1] = 4
      state[i * 4 + 2] = 0.028 + 0.03 * Math.random()
      state[i * 4 + 3] = 0.95
      tint[i] = -1
      reach[i] = -4
    },
    drip(from, muddy) {
      const i = cursor
      cursor = (cursor + 1) % LIMIT
      position[i * 3] = from.x + (Math.random() - 0.5) * 0.16
      position[i * 3 + 1] = from.y - Math.random() * 0.05
      position[i * 3 + 2] = from.z + (Math.random() - 0.5) * 0.16
      velocity[i * 3] = (Math.random() - 0.5) * 0.5
      velocity[i * 3 + 1] = -0.4 * Math.random()
      velocity[i * 3 + 2] = (Math.random() - 0.5) * 0.5
      state[i * 4] = state[i * 4 + 1] = 1.4
      state[i * 4 + 2] = 0.02 + 0.018 * Math.random()
      state[i * 4 + 3] = 0.7
      tint[i] = muddy
      reach[i] = -3
    },
    get active() {
      return alive > 0
    },
    // surface is the unit normal where the jet lands, when it lands on the car.
    update(dt, origin, target, kind, surface) {
      if (kind) {
        debt += kinds[kind].rate * dt
        while (debt >= 1) {
          debt--
          spawn(origin, target, kind)
        }
      } else debt = 0
      alive = 0
      for (let i = 0; i < LIMIT; i++) {
        if (state[i * 4] <= 0) continue
        state[i * 4] -= dt
        const o = i * 3
        const speed = Math.hypot(velocity[o], velocity[o + 1], velocity[o + 2])
        if (reach[i] >= 0) {
          reach[i] -= speed * dt
          if (reach[i] < 0) {
            if (!splash[i]) {
              state[i * 4] = 0
              continue
            }
            if (tint[i] < 0 && Math.random() < 0.07) {
              // Now and then a bubble breaks free and drifts off before it bursts.
              velocity[o] = (Math.random() - 0.5) * 1.6 + (surface ? surface.x * 0.7 : 0)
              velocity[o + 1] = 0.3 + 0.9 * Math.random()
              velocity[o + 2] = (Math.random() - 0.5) * 1.6 + (surface ? surface.z * 0.7 : 0)
              const life = 1.2 + 2.2 * Math.random()
              state[i * 4] = state[i * 4 + 1] = life
              state[i * 4 + 2] = 0.018 + 0.04 * Math.random() ** 2
              state[i * 4 + 3] = 0.9
              tint[i] = -2
              reach[i] = -5
              continue
            }
            if (surface && Math.random() < 0.62 * splash[i]) {
              // Most of the water cannot bounce back. It is turned aside and shoots out
              // along the panel in a flat fan.
              let x = Math.random() - 0.5,
                y = Math.random() - 0.5,
                z = Math.random() - 0.5
              const along = x * surface.x + y * surface.y + z * surface.z
              x -= along * surface.x
              y -= along * surface.y
              z -= along * surface.z
              const fast = (2 + 4.5 * Math.random()) / (Math.hypot(x, y, z) || 1),
                lift = 0.2 + 1.1 * Math.random()
              velocity[o] = x * fast + surface.x * lift
              velocity[o + 1] = y * fast + surface.y * lift
              velocity[o + 2] = z * fast + surface.z * lift
              const life = 0.16 + 0.3 * Math.random()
              state[i * 4] = state[i * 4 + 1] = life
              state[i * 4 + 2] *= 0.8 + 0.9 * Math.random()
              state[i * 4 + 3] *= 0.55
              reach[i] = -1
              continue
            }
            // Bounce back as slow mist around the point of impact.
            const back = 0.07 + 0.16 * Math.random()
            velocity[o] = -velocity[o] * back + (Math.random() - 0.5) * 3.2 * splash[i]
            velocity[o + 1] = -velocity[o + 1] * back + (Math.random() - 0.2) * 2.6 * splash[i]
            velocity[o + 2] = -velocity[o + 2] * back + (Math.random() - 0.5) * 3.2 * splash[i]
            if (Math.random() < 0.06) {
              // A few droplets atomise into a haze that hangs in the room light.
              velocity[o] *= 0.25
              velocity[o + 1] = 0.25 + 0.3 * Math.random()
              velocity[o + 2] *= 0.25
              const life = 1.4 + 1.6 * Math.random()
              state[i * 4] = state[i * 4 + 1] = life
              state[i * 4 + 2] *= 12 + 8 * Math.random()
              state[i * 4 + 3] *= 0.045
              reach[i] = -2
              continue
            }
            const life = 0.22 + 0.4 * Math.random()
            state[i * 4] = state[i * 4 + 1] = life
            state[i * 4 + 2] *= 1.5 + 1.3 * Math.random()
            state[i * 4 + 3] *= 0.13
            reach[i] = -1
          }
        } else if (reach[i] < -4.5) {
          // A bubble loses its push at once, then wanders and sinks very slowly.
          const drag = Math.exp(-2.6 * dt)
          velocity[o] = velocity[o] * drag + (Math.random() - 0.5) * 0.6 * dt
          velocity[o + 1] = velocity[o + 1] * drag - 0.22 * dt
          velocity[o + 2] = velocity[o + 2] * drag + (Math.random() - 0.5) * 0.6 * dt
        } else if (reach[i] < -3.5) {
          velocity[o + 1] = Math.max(-0.85, velocity[o + 1] - 2.2 * dt)
          if (position[o + 1] < 0.015) {
            state[i * 4] = 0
            continue
          }
        } else if (reach[i] < -2.5) {
          velocity[o + 1] -= 9.8 * dt
          if (position[o + 1] < 0.02) {
            state[i * 4] = 0
            continue
          }
        } else if (reach[i] < -1.5) {
          // Haze drifts and slows. It does not fall.
          const drag = Math.exp(-1.2 * dt)
          velocity[o] *= drag
          velocity[o + 1] *= drag
          velocity[o + 2] *= drag
          state[i * 4 + 2] *= 1 + 0.25 * dt
        } else {
          velocity[o + 1] -= 4.5 * dt
          const drag = Math.exp(-2.2 * dt)
          velocity[o] *= drag
          velocity[o + 1] *= drag
          velocity[o + 2] *= drag
        }
        if (state[i * 4] <= 0) continue
        position[o] += velocity[o] * dt
        position[o + 1] += velocity[o + 1] * dt
        position[o + 2] += velocity[o + 2] * dt
        alive++
      }
      geometry.attributes.position.needsUpdate = true
      geometry.attributes.state.needsUpdate = true
      geometry.attributes.tint.needsUpdate = true
    },
    dispose() {
      geometry.dispose()
      material.dispose()
    },
  }
}
