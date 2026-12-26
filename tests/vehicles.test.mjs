// Exercise vehicle switching, local imports and optical details. Pixel thresholds target visible
// regressions at fixed camera poses.
import { catalog } from './catalog.mjs'
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { base, snapshot, pixels } from './browser.mjs'
const browser = await chromium.launch({ channel: 'chrome' })
const errors = []
try {
  const p = await browser.newPage({ viewport: { width: 1050, height: 650 } })
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  await p.route(/^https?:/, (route) => {
    if (new URL(route.request().url()).origin === new URL(base).origin) return route.continue()
    errors.push(route.request().url())
    return route.abort()
  })
  await p.goto(base + '?capture=1')
  const settle = () => p.waitForFunction(() => window.__app?.settled, null, { timeout: 20000 })
  await settle()
  // Exercise real key events, including the tenth view and both zoom directions.
  for (const key of '1234567890') {
    await p.keyboard.press(key)
    assert.equal(await p.getAttribute('[aria-keyshortcuts="' + key + '"]', 'aria-pressed'), 'true')
  }
  await settle()
  const angle = () => p.evaluate(() => window.__app.camera.fov)
  const wide = await angle()
  await p.keyboard.down('[')
  await p.waitForFunction((fov) => window.__app.camera.fov < fov * 0.8, wide)
  await p.keyboard.up('[')
  await settle()
  const close = await angle()
  await p.keyboard.press(']')
  await settle()
  assert((await angle()) > close)
  const position = () => p.evaluate(() => window.__app.camera.position.toArray())
  const origin = await position()
  await p.keyboard.press('ArrowLeft')
  await settle()
  assert((await position())[0] < origin[0])
  await p.keyboard.press('ArrowRight')
  await settle()
  assert(Math.abs((await position())[0] - origin[0]) < 0.01)
  await p.keyboard.down('ArrowUp')
  await p.keyboard.down('ArrowRight')
  await p.waitForFunction(([x, y]) => {
    const pos = window.__app.camera.position
    return pos.y > y + 0.3 && pos.x > x + 0.3
  }, origin)
  await p.keyboard.up('ArrowUp')
  await p.keyboard.up('ArrowRight')
  await settle()
  const raised = await position()
  await p.keyboard.press('ArrowDown')
  await settle()
  assert((await position())[1] < raised[1])
  const cars = Object.keys(catalog)
  // These exports have calibrated tyre, material and glass assertions below.
  const calibrated = [
    'aventador',
    'centenario',
    'model-y',
    'sf26',
    ...(catalog.bugatti ? ['bugatti'] : []),
  ]
  for (const id of calibrated) assert.ok(catalog[id], 'Missing baseline vehicle ' + id)
  assert.equal(await p.inputValue('#model'), catalog.bugatti ? 'bugatti' : 'aventador')
  assert.deepEqual(
    await p.locator('#model option').evaluateAll((opts) => opts.map((o) => o.value)),
    cars,
  )
  const cameraState = () =>
    p.evaluate(() => {
      const { position, quaternion, fov } = window.__app.camera
      return [...position.toArray(), ...quaternion.toArray(), fov]
    })
  const assertCamera = async (before) => {
    const after = await cameraState()
    assert(
      before.every((n, i) => Math.abs(n - after[i]) < 1e-6),
      'Camera moved on vehicle switch',
    )
  }
  for (const id of cars) {
    const beforeSwitch = await cameraState()
    await p.evaluate((id) => {
      const picker = document.querySelector('#model')
      picker.value = id
      picker.dispatchEvent(new Event('change'))
    }, id)
    await settle()
    await assertCamera(beforeSwitch)
    const entry = catalog[id]
    const expectedPaint = {
      aventador: 'Arancio Argos',
      sf26: 'Rosso',
      'model-y': 'İnci Beyazı',
    }[id]
    if (expectedPaint) {
      assert.equal(await p.locator('#finish').textContent(), expectedPaint)
      assert.equal(await p.getAttribute('#colors [aria-pressed=true]', 'title'), expectedPaint)
    }
    assert.equal(await p.locator('#artist').textContent(), entry.artist)
    assert.equal(await p.getAttribute('#artist', 'href'), entry.source)
    assert.equal(await p.locator('#license').textContent(), entry.license)
    assert.equal(await p.getAttribute('#license', 'href'), entry.licenseUrl)
    assert.equal(await p.locator('#colors button').count(), entry.vehicle.finishes.length)
    if (calibrated.includes(id)) {
      assert.notEqual(
        await p.getAttribute('#doors', 'hidden'),
        null,
        id + ' unexpectedly supports opening doors',
      )
      assert(
        await p.evaluate(() => {
          let panes = 0
          window.__app.scene.traverse((o) => {
            if (o.material?.userData?.pane) panes++
          })
          return panes > 0
        }),
        id + ' missing cabin glass',
      )
      if (id === 'model-y') await snapshot(p, 'screenshots/model-y.png')
      // Test tread geometry against the rendered floor, independent of shadows.
      const gaps = await p.evaluate(() => {
        const { scene } = window.__app
        const floor = scene.children.find((node) => node.isReflector)
        const point = floor.position.clone()
        const minima = Array(4).fill(Infinity)
        scene.traverseVisible((mesh) => {
          if (
            ![
              'tyre_tread',
              'Material_7255',
              'tyre',
              'pneu.005',
              'CSR2_Wheel1A_Tire',
              'Rubber_Rough',
            ].includes(mesh.material?.name)
          )
            return
          const { position } = mesh.geometry.attributes
          for (let i = 0; i < position.count; i++) {
            point.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld)
            const wheel = (point.x > 0 ? 2 : 0) + (point.z > 0 ? 1 : 0)
            minima[wheel] = Math.min(minima[wheel], (point.y - floor.position.y) * 1000)
          }
        })
        return minima
      })
      assert(
        gaps.every((mm) => mm >= -1 && mm <= 0),
        id + ' tyre gaps in mm: ' + gaps.join(', '),
      )
      const finishes = await p.evaluate(() => {
        const kinds = new Set()
        window.__app.scene.traverse(({ material }) => {
          if (!material?.isMeshPhysicalMaterial || !Object.hasOwn(material.defines, 'PHYSICAL'))
            return
          for (const key of ['SHOWROOM_PAINT', 'TYRE_GRAIN', 'TURNED_ROTOR']) {
            if (material.defines[key]) kinds.add(key)
          }
        })
        return [...kinds]
      })
      assert(
        finishes.includes('SHOWROOM_PAINT') && finishes.includes('TYRE_GRAIN'),
        id + ' paint or rubber missing',
      )
      if (id !== 'centenario')
        assert(finishes.includes('TURNED_ROTOR'), id + ' disc material missing')
      console.log(
        id,
        'tyre gaps in mm',
        gaps.map((mm) => mm.toFixed(3)),
      )
    }
    if (id === 'aventador') {
      // Lock the sky reflection and sample the hood clear of seams and the badge.
      await p.setViewportSize({ width: 800, height: 420 })
      await p.evaluate(() =>
        window.__app.applyShot({
          state: { id: 'paint-check' },
          camera: { position: [0.13, 1.97, 6.45], target: [0, 0.53, 0], fov: 25 },
        }),
      )
      const hood = async (name) => {
        await p.getByTitle(name).evaluate((b) => b.click())
        await settle()
        const { data, width } = await pixels(p)
        const rgb = [0, 0, 0]
        for (let y = 253; y < 273; y++)
          for (let x = 345; x < 375; x++)
            for (let c = 0; c < 3; c++) rgb[c] += data[(y * width + x) * 4 + c] / 600
        return rgb
      }
      const orange = await hood('Arancio Argos')
      // Interrupt an in-flight repaint. A second click must begin at the
      // displayed pigment, and the viewer must stay unsettled throughout.
      assert(
        await p.evaluate(async () => {
          let paint
          window.__app.scene.traverse(({ material }) => {
            if (material?.defines?.SHOWROOM_PAINT) paint = material
          })
          const original = paint.color.clone()
          document.querySelector('[title="Rosso Mars"]').click()
          while (original.equals(paint.color) && !window.__app.settled)
            await new Promise(requestAnimationFrame)
          const current = paint.color.clone()
          if (window.__app.settled || current.r <= 0.92 || original.equals(current)) return false
          document.querySelector('[title="Arancio Argos"]').click()
          return !window.__app.settled && current.equals(paint.color)
        }),
        'Paint jumped during a swatch change',
      )
      const red = await hood('Rosso Mars')
      assert(orange[0] > 180 && orange[1] - orange[2] > 25, 'Pale or pink Argos ' + orange)
      assert(red[0] > 170 && red[0] - red[1] > 115 && orange[1] - red[1] > 24, 'Mars finish ' + red)
      const restored = await hood('Arancio Argos')
      assert(
        restored.every((v, i) => Math.abs(v - orange[i]) < 2),
        'Pearl finish changed after repaint',
      )
      await p.setViewportSize({ width: 1050, height: 650 })
    }
    // Aim down at the floor beyond the bumper. Verify actual illumination
    // independently of visible lens pixels and the planar reflection.
    if (calibrated.includes(id)) {
      await p.evaluate(() => {
        document.querySelector('#mirror').click()
        window.__app.applyShot({
          state: { id: 'beam', emit: true },
          camera: { position: [0, 5, 4.6], target: [0, 0, 4.55], fov: 28 },
        })
      })
      await settle()
      const on = await pixels(p)
      await p.evaluate(() => document.querySelector('#emit').click())
      await settle()
      const off = await pixels(p)
      let brighter = 0
      for (let i = 1; i < on.data.length; i += 4) if (on.data[i] - off.data[i] > 12) brighter++
      assert(id === 'sf26' ? brighter < 100 : brighter > 5000, id + ' beam coverage ' + brighter)
      await p.evaluate(() => {
        document.querySelector('#mirror').click()
        window.__app.applyShot({ state: { id: 'overview', emit: true } })
      })
      await settle()
    }
    // New cars can ship with a fixed finish. Exercise switching whenever a second finish exists.
    if (calibrated.includes(id) || entry.vehicle.finishes.length > 1) {
      const before = await pixels(p)
      await p.evaluate(() => document.querySelector('#colors button[aria-pressed=false]').click())
      await settle()
      const after = await pixels(p)
      let changed = 0
      for (let i = 0; i < before.data.length; i += 4) {
        if ([0, 1, 2].some((c) => Math.abs(before.data[i + c] - after.data[i + c]) > 15)) changed++
      }
      assert(changed > 1000, id + ' paint did not change')
      console.log(id, 'paint pixels changed', changed)
    }
    for (const view of ['detail', 'roof', 'rear', 'profile']) {
      await p.evaluate((id) => window.__app.applyShot({ state: { id } }), view)
      await settle()
    }
  }
  // Revisit the previous prepared vehicle. Check the preset and the orbit
  // pivot after a rapid switch that supersedes an unfinished mount.
  const requests = []
  const record = (req) => {
    if (/\.(glb|ao|hdr)$/.test(req.url())) requests.push(req.url())
  }
  p.on('request', record)
  const saved = await cameraState()
  await p.keyboard.type('v' + (cars.length - 1))
  await settle()
  await assertCamera(saved)
  assert.equal(await p.inputValue('#model'), cars.at(-2))
  assert.equal(await p.getAttribute('[aria-keyshortcuts="2"]', 'aria-pressed'), 'true')
  assert.deepEqual(requests, [])
  p.off('request', record)
  await p.evaluate(
    ([first, last]) => {
      const picker = document.querySelector('#model')
      for (const id of [first, last]) {
        picker.value = id
        picker.dispatchEvent(new Event('change'))
      }
    },
    [cars[0], cars.at(-1)],
  )
  await settle()
  await assertCamera(saved)
  // Follow the cyan reflection across the Model Y rear door. A facet in
  // the original paint abruptly changed its slope. The projected tunnel rib now curves above the lower door crease.
  await p.setViewportSize({ width: 760, height: 430 })
  await p.goto(base + '?capture=1&car=model-y&hall=vector')
  await settle()
  // The cyan reflection threshold was calibrated on silver paint.
  await p.getByTitle('Gümüş').evaluate((b) => b.click())
  await p.evaluate(() =>
    window.__app.applyShot({
      state: { id: 'panel' },
      camera: { position: [2.54, 1.14, -0.01], target: [0.93, 0.76, -0.74], fov: 27 },
    }),
  )
  await settle()
  const panel = await pixels(p, 'screenshots/model-y-panel.png')
  const arc = []
  for (let y = 152; y <= 200; y += 4) {
    let sum = 0,
      moment = 0
    for (let x = 365; x < 432; x++) {
      let cyan = 0
      for (let row = y - 1; row <= y + 1; row++) {
        const i = 4 * (row * panel.width + x)
        cyan += (panel.data[i + 1] - panel.data[i]) / 3
      }
      const weight = Math.max(0, cyan - 47) ** 2
      sum += weight
      moment += weight * x
    }
    assert(sum > 100, 'Missing cyan reflection on Model Y')
    arc.push(moment / sum)
  }
  const kink = Math.max(...arc.slice(2).map((x, i) => Math.abs(x - 2 * arc[i + 1] + arc[i])))
  assert(kink < 2.6, 'Model Y reflection changed slope abruptly: ' + kink)
  console.log('Model Y reflection peak second difference', kink)
  await p.setViewportSize({ width: 1280, height: 720 })
  await p.goto(base + '?capture=1&car=model-y&hall=alpine')
  await settle()
  await p.setViewportSize({ width: 740, height: 390 })
  await p.evaluate(() =>
    window.__app.applyShot({
      state: { id: 'quarter' },
      camera: { position: [-1.36, 1.559, -1.87], target: [-0.723, 1.233, -1.37], fov: 20 },
    }),
  )
  await settle()
  await snapshot(p, 'screenshots/model-y-quarter.png')
  await p.setViewportSize({ width: 1280, height: 720 })
  await p.evaluate(() => window.__app.applyShot({ state: { id: 'overview' } }))
  await p.getByTitle('İnci Beyazı').evaluate((b) => b.click())
  await settle()
  await snapshot(p, 'screenshots/model-y-pearl.png')
  // Keep the close-up cameras fixed. A coarse AO triangle used to darken the
  // paint below the plaque, and the lamp divider protruded through both LEDs.
  await p.setViewportSize({ width: 520, height: 320 })
  for (const [name, position, target, fov] of [
    ['badge', [-0.68, 0.938, -3.3], [-0.49, 0.79, -2.269], 13],
    ['left-drl', [1.53, 1.02, 2.91], [0.8, 0.809, 2.025], 9],
    ['right-drl', [-1.53, 1.02, 2.91], [-0.8, 0.809, 2.025], 9],
  ]) {
    await p.evaluate((camera) => window.__app.applyShot({ state: { id: 'close' }, camera }), {
      position,
      target,
      fov,
    })
    await settle()
    const img = await pixels(p, 'screenshots/model-y-' + name + '.png')
    const greenAt = (x, y) => img.data[(y * img.width + x) * 4 + 1]
    if (name === 'badge') {
      for (let x = 180; x < 340; x++) {
        assert(greenAt(x, 188) > greenAt(x, 214) - 12, 'Shadow spike below badge at ' + x)
      }
    } else {
      for (let x = 260; x < 380; x += 4) {
        const sampleX = name === 'left-drl' ? x : 519 - x
        const y = Math.round(200 - x * 0.19)
        let dark = 0
        for (let row = y - 12; row <= y + 12; row++) if (greenAt(sampleX, row) < 152) dark++
        assert(dark <= 4, 'Wide dark divider in ' + name + ' at ' + x)
      }
    }
  }
  await p.setViewportSize({ width: 630, height: 435 })
  await p.evaluate(() =>
    window.__app.applyShot({
      state: { id: 'bumper' },
      camera: { position: [1.74, 1.13, 3.99], target: [0.407, 0.596, 2.12], fov: 22 },
    }),
  )
  await settle()
  const bumper = await pixels(p, 'screenshots/model-y-bumper.png')
  const green = (x) => bumper.data[(250 * bumper.width + x) * 4 + 1]
  assert(
    green(210) > green(190) + 12 && Math.abs(green(210) - green(245)) < 10,
    'Plate contact shadow is missing or spread across the bumper',
  )
  await p.setViewportSize({ width: 960, height: 360 })
  for (const [name, position, target, fov] of [
    ['lightbar', [0.52, 1.75, 2.9], [0.46, 0.77, 2.23], 16],
    ['hood', [1.36, 1.24, 1.96], [0.34, 0.963, 1.87], 18],
  ]) {
    await p.evaluate((camera) => window.__app.applyShot({ state: { id: 'close' }, camera }), {
      position,
      target,
      fov,
    })
    await settle()
    const img = await pixels(p, 'screenshots/model-y-' + name + '.png')
    if (name === 'lightbar') {
      for (let x = 10; x < 450; x++) {
        const g = (y) => img.data[4 * (y * img.width + x) + 1]
        let y = 220
        while (y < 270 && g(y) > 110) y++
        while (y < 270 && g(y) < 140) y++
        // Follow the curved seal past its antialiasing fringe. Compare
        // with the adjacent paint so room exposure cannot mask a dark spike.
        assert(y < 270 && g(y + 8) > g(y + 13) - 14, 'Dark spike under light bar at ' + x)
      }
    }
  }
  await p.setViewportSize({ width: 1280, height: 720 })
  await p.getByTitle('Gümüş').evaluate((b) => b.click())
  await settle()
  for (const [name, position, target, fov] of [
    ['alpine', [4.4, 1.5, 6], [0, 0.75, 0.4], 26],
    ['approach', [4.6, 1.39, 7.42], [0, 0.77, 0.28], 23],
    ['rail', [1.94, 1.79, 0.65], [0.69, 1.46, 0], 27],
    ['wheel', [2.25, 0.55, 2.03], [0.82, 0.365, 1.48], 35],
    ['tail', [0.77, 1.11, -4.85], [0, 0.91, -2.12], 29],
  ]) {
    await p.evaluate((camera) => window.__app.applyShot({ state: { id: 'finish' }, camera }), {
      position,
      target,
      fov,
    })
    await settle()
    await snapshot(p, 'screenshots/model-y-' + name + '.png')
  }
  await settle()
  const lit = await pixels(p)
  await p.evaluate(() => document.querySelector('#emit').click())
  await settle()
  const dark = await pixels(p)
  let red = 0
  for (let i = 0; i < lit.data.length; i += 4) if (lit.data[i] - dark.data[i] > 50) red++
  assert(red > 5000, 'Model Y rear lighting failed to switch off')
  await p.setViewportSize({ width: 1050, height: 650 })
  await p.goto(base + '?capture=1&car=model-y&hall=alpine')
  await settle()
  await p.evaluate(() =>
    window.__app.applyShot({
      state: { id: 'window' },
      camera: { position: [2.45, 1.56, 1.9], target: [0.35, 1.03, 0.15], fov: 29 },
    }),
  )
  await settle()
  const on = await pixels(p, 'screenshots/window-refraction.png')
  await p.evaluate(() => document.querySelector('#refraction').click())
  await settle()
  const off = await pixels(p)
  let bent = 0
  for (let i = 1; i < on.data.length; i += 4) if (Math.abs(on.data[i] - off.data[i]) > 5) bent++
  assert(
    bent > 500 && bent < on.width * on.height * 0.12,
    'Unexpected window refraction coverage ' + bent,
  )
  // The far door once sorted in front of the windshield between 24 and
  // 25 degrees. Track the same patch on either side, with both glass paths.
  await p.setViewportSize({ width: 780, height: 450 })
  for (const refract of [false, true]) {
    if (refract) await p.evaluate(() => document.querySelector('#refraction').click())
    for (const sign of [-1, 1]) {
      const samples = []
      for (const degrees of [24, 25]) {
        const angle = (sign * degrees * Math.PI) / 180
        await p.evaluate(
          (a) =>
            window.__app.applyShot({
              state: { id: 'custom' },
              camera: {
                position: [6 * Math.sin(a), 1.55, 6 * Math.cos(a)],
                target: [0, 1.31, 0.74],
                fov: 11,
              },
            }),
          angle,
        )
        await settle()
        const { data } = await pixels(p, undefined, {
          x: sign > 0 ? 245 : 498,
          y: 185,
          width: 37,
          height: 60,
        })
        let green = 0
        for (let i = 1; i < data.length; i += 4) green += data[i]
        samples.push(green / (37 * 60))
      }
      assert(Math.abs(samples[0] - samples[1]) < 10, 'Windshield brightness jumped: ' + samples)
    }
  }
  if (cars.includes('bugatti')) {
    // Catch one-pixel glints on the upper Chiron seal as the camera moves.
    await p.setViewportSize({ width: 900, height: 320 })
    await p.goto(base + '?capture=1&car=bugatti&hall=alpine')
    await settle()
    for (const dy of [0, 0.002, 0.004]) {
      await p.evaluate(
        (dy) =>
          window.__app.applyShot({
            state: { id: 'seal' },
            camera: { position: [2.43, 1.09 + dy, -0.26], target: [0.8, 0.961, -0.26], fov: 21 },
          }),
        dy,
      )
      await settle()
      const { data, width } = await pixels(p, dy ? undefined : 'screenshots/bugatti-seal.png')
      const brightness = (x, y) => {
        const i = 4 * (y * width + x)
        return (data[i] + data[i + 1] + data[i + 2]) / 3
      }
      let spikes = 0
      for (let x = 180; x < 440; x++)
        for (let y = 102; y < 120; y++) {
          if (brightness(x, y) > Math.max(brightness(x, y - 1), brightness(x, y + 1)) + 20) spikes++
        }
      assert(spikes < 3, 'Chiron window seal glints: ' + spikes)
      // A projected strip moves with the viewing ray. Require a bright,
      // continuous reflection across the window, away from the roof seal.
      let strip = 0
      for (let y = 145; y <= 195; y++) {
        let pixels = 0
        for (let x = 250; x < 380; x++) if (brightness(x, y) > 100) pixels++
        strip = Math.max(strip, pixels)
      }
      assert(strip > 90, 'Missing glass reflection')
      console.log('Chiron seal brightness spikes', dy, spikes)
    }
  }
  // A grazing angle used to turn the thin bevel into a dotted white line.
  await p.setViewportSize({ width: 740, height: 390 })
  await p.goto(base + '?capture=1&car=centenario&hall=alpine')
  await settle()
  for (const dx of [-0.004, 0, 0.004]) {
    await p.evaluate(
      (dx) =>
        window.__app.applyShot({
          state: { id: 'mirror' },
          camera: { target: [1.025, 0.832, 0.666], position: [1.315 + dx, 0.787, 0.956], fov: 29 },
        }),
      dx,
    )
    await settle()
    const { data, width } = await pixels(p)
    // Count isolated bright pixels along the lower shell, above the window trim.
    const luma = (x, y) => {
      const i = 4 * (y * width + x)
      return 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]
    }
    assert(luma(350, 75) > luma(350, 205) + 15, 'Expected the illuminated mirror shell')
    let spikes = 0
    for (let x = 330; x < 410; x++)
      for (let y = 244; y < 261; y++) {
        if (luma(x, y) > Math.max(luma(x, y - 1), luma(x, y + 1)) + 25) spikes++
      }
    console.log('Mirror edge brightness spikes', dx, spikes)
    assert(spikes <= 2, 'Specular aliasing on the lower mirror edge')
  }
  // Interior trim used to pierce the blue panel below the mirror and above the intake.
  await p.setViewportSize({ width: 820, height: 570 })
  await p.evaluate(() =>
    window.__app.applyShot({
      state: { id: 'door' },
      camera: { target: [-0.94, 0.555, 0.48], position: [-2.39, 0.695, 0.08], fov: 29 },
    }),
  )
  await settle()
  const door = await pixels(p)
  for (const [x, y, w, h] of [
    [402, 171, 13, 20],
    [475, 311, 52, 45],
  ]) {
    let black = 0
    for (let i = x; i < x + w; i++)
      for (let j = y; j < y + h; j++) {
        if (door.data[(j * door.width + i) * 4 + 2] < 25) black++
      }
    assert(black < 3, 'Exposed trim on Centenario door near ' + x + ',' + y)
  }
  await p.setViewportSize({ width: 1050, height: 650 })
  // Compare the same central patch inside each wing mirror before and
  // after a change in viewpoint. The housing stays outside the patch.
  await p.setViewportSize({ width: 580, height: 330 })
  for (const [id, x, y, z] of [
    ['model-y', 0.97, 1.16, 0.623],
    ['aventador', 1.023, 0.87, 0.658],
    ['sf26', 0.608, 0.773, 0.418],
    ['centenario', 1.02, 0.84, 0.64],
    ...(cars.includes('bugatti') ? [['bugatti', 0.99, 0.86, 0.68]] : []),
  ]) {
    await p.goto(base + '?capture=1&car=' + id + '&hall=alpine')
    await settle()
    for (const side of [1, -1]) {
      const mirror = async (dx, dz) => {
        const camera = {
          position: [(x - dx) * side, y + 0.01, z - dz],
          target: [x * side, y, z],
          fov: 21,
        }
        await p.evaluate(
          (camera) => window.__app.applyShot({ state: { id: 'mirror' }, camera }),
          camera,
        )
        await settle()
        if (side === 1 && dx === 0.6) await snapshot(p, 'screenshots/' + id + '-mirror.png')
        return (await pixels(p, undefined, { x: 260, y: 145, width: 60, height: 40 })).data
      }
      const rear = await mirror(0.6, 0.4),
        body = await mirror(0.1, 0.62)
      let changed = 0
      for (let i = 1; i < rear.length; i += 4) if (Math.abs(rear[i] - body[i]) > 10) changed++
      assert(changed > 240, id + ' static mirror on side ' + side)
    }
  }
  await p.goto(base + 'embed.html')
  await p.waitForFunction(() => !document.querySelector('[role=status]').textContent.includes('…'))
  await p.setInputFiles('input[type=file]', 'public/models/roadster.glb')
  await p.waitForSelector('#paint:enabled')
  await p.selectOption('#paint', 'Carbon_R')
  await p.waitForFunction(() =>
    document.querySelector('[role=status]').textContent.includes('换色'),
  )
  await p.setViewportSize({ width: 390, height: 844 })
  await p.waitForFunction(
    () => document.querySelector('canvas').width === document.querySelector('canvas').clientWidth,
  )
  await p.click('#spin')
  assert.equal(await p.getAttribute('#spin', 'aria-pressed'), 'true')
  assert.deepEqual(errors, [])
  console.log('Local GLB, material selection and container resize passed')
} finally {
  await browser.close()
}
