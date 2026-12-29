// Fail on external network requests and browser errors while exercising the main navigation and
// responsive layout.
import { catalog } from './catalog.mjs'
import { chiron, hasGarage } from './demo-assets.mjs'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { base, snapshot } from './browser.mjs'
const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--enable-unsafe-swiftshader', '--mute-audio'],
})
try {
  const p = await browser.newPage({ viewport: { width: 1200, height: 760 } })
  p.on('console', (m) => console.log(m.text().slice(0, 1400)))
  p.on('pageerror', (e) => {
    console.error(e)
    process.exitCode = 1
  })
  p.on('console', (m) => {
    if (m.type() === 'error' || m.text().includes('INVALID_OPERATION')) process.exitCode = 1
  })
  const origin = new URL(base).origin
  await p.route(/^https?:/, (route) => {
    const url = new URL(route.request().url())
    if (url.origin === origin) return route.continue()
    console.error('External dependency:', url.href)
    process.exitCode = 1
    return route.abort()
  })
  const count = Object.keys(catalog).length
  const model = p.waitForResponse(
    (r) =>
      r.url() ===
        new URL(chiron ? 'models/bugatti.glb' : 'models/aventador-lp700.glb', base).href && r.ok(),
  )
  await Promise.all([p.goto(base), model])
  await p.waitForSelector('#loading', { state: 'detached', timeout: 18000 })
  assert.equal(await p.inputValue('#model'), chiron ? 'bugatti' : 'aventador')
  assert.equal(await p.inputValue('#hall'), 'alpine')
  assert.ok(await p.locator('body.alpine').count())
  const canonical = 'https://jeantimex.github.io/showroom/'
  assert.equal(await p.getAttribute('link[rel=canonical]', 'href'), canonical)
  assert.equal(
    JSON.parse(await p.locator('script[type="application/ld+json"]').textContent()).url,
    canonical,
  )
  assert.equal(await p.getAttribute('.links a', 'href'), 'https://github.com/jeantimex/showroom')
  assert.ok(await p.locator('.links img').evaluate((img) => img.naturalWidth > 0))
  await p.getByRole('button', { name: 'About the showroom' }).click()
  assert.equal(await p.locator('#asset-credits li').count(), count)
  assert.equal(await p.locator('#asset-credits a').count(), 2 * count)
  for (const path of ['LICENSE.txt', 'ASSETS.md.txt', 'THIRD_PARTY_NOTICES.md.txt']) {
    const response = await p.request.get(new URL(path, base).href)
    assert.ok(response.ok() && (await response.text()).includes('MIT'), path)
  }
  await p.keyboard.press('Escape')
  console.log('Loaded', await p.inputValue('#model'), 'in Alpine Hall')
  const music = p.locator('#music')
  const playing = (file) =>
    p.waitForFunction((track) => {
      const audio = document.querySelector('#soundtrack')
      return (
        audio.currentSrc.endsWith('/music/' + track + '.mp3') &&
        !audio.paused &&
        audio.currentTime > 0 &&
        !document.querySelector('#spectrum').hidden
      )
    }, file)
  // Music is off until the player turns it on.
  assert.equal(await music.getAttribute('aria-pressed'), 'false')
  await music.click()
  assert.equal(await music.getAttribute('aria-pressed'), 'true')
  await playing('alpine-hall')
  for (const [hall, file] of [
    ['rotunda', 'oak-rotunda'],
    ['vector', 'light-tunnel'],
    ...(hasGarage ? [['garage', 'light-tunnel']] : []),
    ['alpine', 'alpine-hall'],
  ]) {
    const room = ['alpine', 'rotunda', 'vector', 'garage'].indexOf(hall) + 1
    await p.keyboard.type('r' + room)
    assert.equal(await p.inputValue('#hall'), hall)
    await playing(file)
    await p.waitForSelector('#loading', { state: 'detached' })
  }
  await music.click()
  await p.waitForSelector('#spectrum.releasing:visible')
  await music.click()
  await playing('alpine-hall')
  // Keep the Model Y paint and door checks independent of the landing defaults.
  // A vehicle selection supersedes an in-flight room transition.
  await p.selectOption('#hall', 'rotunda')
  assert.equal(await p.getAttribute('#loading', 'data-mode'), 'hall')
  await p.selectOption('#hall', 'alpine')
  await p.evaluate(() => document.activeElement.blur())
  await p.keyboard.type('v1')
  assert.equal(await p.inputValue('#model'), 'model-y')
  assert.equal(await p.getAttribute('#loading', 'data-mode'), 'vehicle')
  await p.waitForSelector('#loading', { state: 'detached', timeout: 18000 })
  await p.waitForTimeout(1600)
  await snapshot(p, 'screenshots/test.png')
  await p.getByText('Roof').click()
  await p.waitForTimeout(1450)
  await snapshot(p, 'screenshots/roof.png')
  await p.keyboard.type('c2')
  assert.equal(await p.locator('#finish').textContent(), 'Kırmızı')
  assert.equal(await p.getByText('Roof').getAttribute('aria-pressed'), 'true')
  await p.getByText('Detail').click()
  await p.waitForTimeout(1600)
  await snapshot(p, 'screenshots/closeup.png')
  if (await p.locator('#doors').isVisible()) throw Error('Unexpected door control on Model Y')
  await p.getByText('Rear').click()
  await p.waitForTimeout(2000)
  await snapshot(p, 'screenshots/rear.png')
  // On a phone the wash game hides the camera buttons. These checks are about the showroom
  // controls, so leave the game first.
  if ((await p.getAttribute('#wash-mode', 'aria-pressed')) === 'true') await p.click('#wash-mode')
  for (const viewport of [
    { width: 393, height: 659 },
    { width: 734, height: 343 },
  ]) {
    await p.setViewportSize(viewport)
    await p.click('#more-views')
    await p.getByRole('button', { name: 'Front wheel' }).click()
    assert(await p.locator('#extra-views').isHidden())
    assert.equal(await p.getAttribute('#more-views', 'aria-pressed'), 'true')
    await p.click('#tool-toggle')
    await music.click()
    if (viewport.width === 393) {
      await p.waitForFunction(
        () =>
          document.querySelector('#soundtrack').paused &&
          document.querySelector('#spectrum').hidden,
      )
    } else await playing('alpine-hall')
    await p.click('#tool-toggle')
    await p.click('#lab')
    await p.waitForSelector('#effects:popover-open')
    await p.keyboard.press('Escape')
    assert(await p.locator('#viewer-tools').isHidden())
    const layout = await p.evaluate(() => {
      const rect = (selector) => document.querySelector(selector).getBoundingClientRect()
      return (
        rect('.selectors').right <= rect('#tool-toggle').left &&
        rect('#colors').bottom <= rect('nav').top &&
        rect('nav').bottom <= innerHeight
      )
    })
    assert(layout, 'Overlapping controls at width ' + viewport.width)
  }
  await p.setViewportSize({ width: 390, height: 844 })
  await p.getByText('Roof').click()
  await p.waitForTimeout(1450)
  await snapshot(p, 'screenshots/mobile-roof.png')
  await p.getByText('Overview').click()
  await p.waitForTimeout(1800)
  await snapshot(p, 'screenshots/mobile.png')
  await p.setViewportSize({ width: 1280, height: 720 })
  await p.getByText('Detail').click()
  const lamps = p.getByTitle('Vehicle lights')
  await lamps.click()
  assert.equal(await lamps.getAttribute('aria-pressed'), 'false')
  await lamps.click()
  assert.equal(await lamps.getAttribute('aria-pressed'), 'true')
  await p.waitForTimeout(1700)
  await snapshot(p, 'screenshots/detail.png')
  await p.locator('#lab').click()
  for (const id of ['boxes', 'coat', 'ao', 'mirror', 'lenses']) await p.locator('#' + id).uncheck()
  await p.waitForTimeout(500)
  await snapshot(p, 'screenshots/lab.png')
  for (const id of ['boxes', 'coat', 'ao', 'mirror', 'lenses']) await p.locator('#' + id).check()
  await p.keyboard.press('Escape')
  await p.getByText('Profile').click()
  await p.waitForTimeout(1200)
  await p.locator('#spin').click()
  await p.waitForTimeout(500)
} finally {
  await browser.close()
}
