// Reflect viewer state in the controls. The order of the navigation buttons follows the public
// views array.
import { closePanel } from './panels.js'
import { views } from '../showroom/index.js'
const $ = (s) => document.querySelector(s)
const pressed = (el, on) => el.setAttribute('aria-pressed', on)
const buttons = [...document.querySelectorAll('nav button:not(#more-views)')]
const controls = [...document.querySelectorAll('#effects input')]
export { $, buttons, controls }
// Use the same sRGB image for the button and caption. Automatic dark mode
// can remap CSS background colors independently of the WebGL paint.
const samples = new Map()
function paintSample(hex) {
  if (!hex) return 'none'
  if (!samples.has(hex)) {
    const chip = document.createElement('canvas')
    chip.width = chip.height = 1
    const ctx = chip.getContext('2d')
    ctx.fillStyle = hex
    ctx.fillRect(0, 0, 1, 1)
    samples.set(hex, 'url(' + chip.toDataURL() + ')')
  }
  return samples.get(hex)
}

export function updateControls(app, { view, spin, open, finish, emit, hall }) {
  document.body.classList.toggle('gallery', !window.__app)
  document.body.classList.toggle('alpine', hall === 'alpine')
  document.body.classList.toggle('tunnel', hall === 'vector')
  if (view) $('.title').hidden = ['detail', 'roof', 'wheel'].includes(view)
  buttons.forEach((b, i) => pressed(b, views[i] === view))
  pressed($('#more-views'), views.indexOf(view) >= 5)
  pressed($('#spin'), spin)
  pressed($('#doors'), open)
  pressed($('#emit'), emit)
  $('#doors span').textContent = open ? 'Close doors' : 'Open doors'
  $('#finish').textContent = app.finishes[finish]?.[0] ?? ''
  $('#finish').style.setProperty('--paint', paintSample(app.finishes[finish]?.[1]))
  Array.from($('#colors').children).forEach((b, j) => pressed(b, finish === j))
}
const landingTitle = document.title
export function showVehicle({ model, brand, trim, year, source, artist, license, licenseUrl }) {
  document.title = new URLSearchParams(location.search).has('car')
    ? [brand, model, trim].filter(Boolean).join(' ') + ' | Araba Yıkama'
    : landingTitle
  $('canvas').setAttribute('aria-label', model + ' 3D view. Drag to orbit and scroll to zoom.')
  $('.label').textContent = year ? brand + '  /  ' + year : brand
  $('h1').replaceChildren(
    model + ' ',
    Object.assign(document.createElement('span'), { textContent: trim }),
  )
  $('#artist').textContent = artist
  $('#artist').href = source
  $('#license').textContent = license
  $('#license').href = licenseUrl
  $('#colors').replaceChildren()
  $('#doors').hidden = true
  for (const el of controls) el.checked = true
}
export function showFinishes(app) {
  app.finishes.forEach(([name, hex], i) => {
    const b = document.createElement('button')
    b.title = name
    b.setAttribute('aria-label', name)
    b.style.setProperty('--paint', paintSample(hex))
    b.onclick = () => app.setColor(i)
    $('#colors').append(b)
  })
}

// Reuse the desktop controls so switching orientation preserves the active toggles.
// Native popovers handle dismissal, focus return and outside taps.
export function setupToolbar(picker, catalog) {
  // The same catalog supplies both the selected car footer and the full credits.
  for (const { model, artist, source, license, licenseUrl } of Object.values(catalog)) {
    const row = document.createElement('li')
    const link = (textContent, href) =>
      Object.assign(document.createElement('a'), {
        textContent,
        href,
        target: '_blank',
        rel: 'noopener',
      })
    row.append(link(model + ' by ' + artist, source), ' / ', link(license, licenseUrl))
    $('#asset-credits').append(row)
  }
  const compact = matchMedia('(max-width: 820px), (max-height: 570px)')
  const tools = $('#viewer-tools')
  const sync = () => {
    for (const option of picker.options) {
      const item = catalog[option.value]
      option.text = compact.matches ? (item.compactLabel ?? item.label) : item.label
    }
    closePanel(tools)
    if (compact.matches) tools.setAttribute('popover', 'auto')
    else tools.removeAttribute('popover')
  }
  sync()
  compact.addEventListener('change', sync)
  tools.addEventListener('click', (event) => {
    if (event.target.closest('button')) closePanel(tools)
  })
  $('#full').hidden = !document.fullscreenEnabled
}
