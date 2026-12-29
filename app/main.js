// Mount one viewer per selected car. Keep history navigation and hall changes independent so
// switching rooms preserves the current finish.
import { beginLoading, showError } from './loading.js'
import { closePanel } from './panels.js'
import { setupShortcuts } from './shortcuts.js'
import { setupMusic } from './music.js'
import { enableCapture } from './capture.js'
import { setupWash } from './wash-ui.js'
import {
  $,
  buttons,
  controls,
  showVehicle,
  showFinishes,
  updateControls,
  setupToolbar,
} from './ui.js'
import {
  createIcons,
  SlidersHorizontal,
  Rotate3d,
  Maximize,
  Music,
  CarFront,
  Warehouse,
  ChevronDown,
  Ellipsis,
  Info,
  X,
  Droplets,
  SprayCan,
  ShowerHead,
  Wind,
  RotateCcw,
  ArrowRight,
  Plus,
  Minus,
  Video,
  Coins,
  Store,
  Star,
  Sparkles,
} from 'lucide'
import {
  createShowroom,
  createShowroomCache,
  views,
  halls,
  defaultHall,
} from '../showroom/index.js'
import { catalog } from '../vehicles/catalog.js'

createIcons({
  icons: {
    SlidersHorizontal,
    Rotate3d,
    Maximize,
    Music,
    CarFront,
    Warehouse,
    ChevronDown,
    Ellipsis,
    Info,
    X,
    Droplets,
    SprayCan,
    ShowerHead,
    Wind,
    RotateCcw,
    ArrowRight,
    Plus,
    Minus,
    Video,
    Coins,
    Store,
    Star,
    Sparkles,
  },
})
const initialView = () => (location.hash === '#roof' ? 'roof' : 'overview')
let app
const canvas = $('canvas')
// Capture URLs feed the visual tests, which expect the plain showroom.
const params = new URLSearchParams(location.search)
const washable = !params.has('capture') && params.get('wash') !== '0'
const washUi = setupWash(() => app?.wash, washable)
const compactMemory = navigator.deviceMemory <= 4 || matchMedia('(pointer: coarse)').matches
const cache = createShowroomCache(
  canvas,
  import.meta.env.BASE_URL + 'halls/',
  compactMemory ? 2 : 5,
)
const syncMusic = setupMusic($('#music'), $('#soundtrack'), $('#spectrum'))
const hallPicker = $('#hall')
if (import.meta.env.HAS_GARAGE) {
  hallPicker.add(new Option('Underground', 'garage'))
  $('#garage-credit').hidden = false
  if (!catalog.bugatti) $('#garage-credit a').href = '?hall=garage'
}
const availableHalls = halls.filter((id) => id !== 'garage' || import.meta.env.HAS_GARAGE)
// Resolve the hall independently so older links keep their selected vehicle.
function selectedHall() {
  const id = new URL(location.href).searchParams.get('hall')
  return availableHalls.includes(id) ? id : defaultHall
}
async function changeHall() {
  // While the first room is pending, ready still owns the vehicle overlay.
  const transition = app.hall && beginLoading('hall', hallPicker.selectedOptions[0].text)
  try {
    await app.setHall(hallPicker.value)
  } finally {
    transition?.finish()
  }
}
hallPicker.onchange = () => {
  const url = new URL(location.href)
  url.searchParams.set('hall', hallPicker.value)
  history.pushState(null, '', url)
  changeHall()
}
const picker = $('#model')
for (const [id, item] of Object.entries(catalog)) picker.add(new Option(item.label, id))
setupToolbar(picker, catalog)
function mount(id) {
  const { vehicle, label } = catalog[id]
  const initialCamera = app?.cameraState
  const loading = beginLoading(app ? 'vehicle' : 'intro', label)
  app?.dispose()
  picker.value = id
  hallPicker.value = selectedHall()
  showVehicle(catalog[id])
  app = createShowroom(canvas, {
    cache,
    initialCamera,
    vehicle,
    initialView: initialView(),
    initialHall: hallPicker.value,
    washable,
    washAssets: import.meta.env.BASE_URL + 'wash/',
    onWash: washUi.update,
    onAim: washUi.aim,
    onHallError(error, current) {
      // The renderer kept the previous room. Repair this history entry so Back
      // does not immediately retry the failed download.
      console.warn('Hall assets unavailable', error)
      hallPicker.value = current
      const url = new URL(location.href)
      url.searchParams.set('hall', current)
      history.replaceState(null, '', url)
      showError('Hall unavailable. Please try again.')
    },
    onProgress: loading.progress,
    onChange(state) {
      updateControls(app, state)
      syncMusic(state.hall)
    },
  })
  showFinishes(app)
  // Development builds expose the viewer for manual checks in the console.
  if (import.meta.env.DEV) window.__viewer = app
  // Each mount reuses the same loading label. A slow response from the previous
  // vehicle must never hide the new label or replace it with an error.
  const mounted = app
  app.ready
    .then((ok) => {
      if (!ok || app !== mounted) return
      loading.finish()
      washUi.mounted()
      $('#doors').hidden = !app.hasDoors
    })
    .catch((error) => {
      if (app !== mounted) return
      console.error(error)
      loading.fail()
    })
  enableCapture(app)
}
function selected() {
  const key = new URL(location.href).searchParams.get('car')
  return key in catalog ? key : catalog.bugatti ? 'bugatti' : 'aventador'
}
picker.onchange = () => {
  const url = new URL(location.href)
  url.searchParams.set('car', picker.value)
  history.pushState(null, '', url)
  mount(picker.value)
}
window.addEventListener('popstate', () => {
  // Mount reads both URL parameters. A hall-only change can reuse the loaded car.
  if (picker.value !== selected()) mount(selected())
  else if (hallPicker.value !== selectedHall()) {
    hallPicker.value = selectedHall()
    changeHall()
  }
})
mount(selected())
const extraViews = $('#extra-views')
buttons.forEach((el, i) => {
  const key = String((i + 1) % 10)
  el.setAttribute('aria-keyshortcuts', key)
  el.onclick = () => {
    closePanel(extraViews)
    app.view(views[i])
  }
})
setupShortcuts({
  picker,
  hallPicker,
  buttons,
  colors: $('#colors'),
  turn: (x, y) => app.turn(x, y),
  zoom: (direction) => app.zoom(direction, true),
})
// The rail on the left: hold plus or minus to keep zooming, and pick a side to look from.
for (const button of document.querySelectorAll('#view-rail [data-zoom]')) {
  const direction = Number(button.dataset.zoom)
  button.onpointerdown = () => app.zoom(direction, true)
  button.onpointerup = button.onpointerleave = button.onpointercancel = () => app.zoom(0)
  // A key press or a screen reader sends a click without a pointer.
  button.onclick = (event) => event.detail === 0 && app.zoom(direction)
  button.oncontextmenu = (event) => event.preventDefault()
}
const directions = $('#directions')
for (const button of directions.querySelectorAll('button'))
  button.onclick = () => {
    closePanel(directions)
    app.view(button.dataset.view)
  }
window.addEventListener('hashchange', () => app.view(initialView()))
const toggle = (e) => e.currentTarget.getAttribute('aria-pressed') !== 'true'
$('#emit').onclick = (e) => app.setEffects({ emit: toggle(e) })
$('#effects').onchange = () =>
  app.setEffects(Object.fromEntries(controls.map((el) => [el.id, el.checked])))
$('#spin').onclick = (e) => app.setSpin(toggle(e))
$('#doors').onclick = (e) => app.setDoors(toggle(e))
$('#full').onclick = () =>
  document.fullscreenElement
    ? document.exitFullscreen()
    : document.documentElement.requestFullscreen()
