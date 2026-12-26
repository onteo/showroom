// Bind the wash controls once. Each mounted viewer supplies a fresh wash controller, so every
// handler asks for the current one instead of keeping a reference.
import { createSpraySound } from './wash-sound.js'
import { tuning, defaults } from '../showroom/wash/tuning.js'
import { setupGame } from './wash-game.js'
const $ = (s) => document.querySelector(s)

// Say what each stage measures, so the player knows why it is not finished yet.
const hints = [
  (p) => `Suyla kaba kiri akıt: %${p}. Yeterli görünce köpüğe geç.`,
  (p) => `Arabayı köpükle kapla: %${p}. Yeterli görünce durulamaya geç.`,
  (p) => `Köpüğü ve kalan kiri durula: %${p}. Beyaz iz kalmasın.`,
  (p) => `Havayla kurut: %${p}.`,
  (p) => `İsteğe bağlı: lastikleri parlat, boyayı kapla: %${p}. Kazancı artırır.`,
]
const onward = ['Köpüğe geç', 'Durulamaya geç', 'Kurulamaya geç', 'Bakıma geç', 'Bitir']

// Dials for the feel of the wash: key, label, step, least, most.
const dials = [
  ['lag', 'Su gecikmesi', 0.05, 0, 1.5],
  ['swing', 'En çok sapma (derece)', 5, 0, 90],
  ['range', 'Boşa sıkınca menzil (m)', 1, 2, 20],
  ['bend', 'Kavis', 0.1, 0, 1],
  ['waterSpeed', 'Su hızı (m/sn)', 1, 4, 40],
  ['foamSpeed', 'Köpük hızı (m/sn)', 0.5, 2, 30],
  ['lather', 'Köpük akışkanlığı', 0.25, 0, 6],
  ['dirt', 'Kir sökme gücü', 0.25, 0.25, 6],
  ['brush', 'Fırça genişliği', 0.1, 0.4, 3],
  ['sway', 'Kamera salınımı', 0.25, 0, 4],
  ['crown', 'Sıçrama görünürlüğü', 0.25, 0, 4],
]
// Build the panel of dials. Changes take effect at once and are kept for the next visit.
function setupDials(wanted) {
  try {
    if (!wanted) throw Error('Keep the built-in values')
    Object.assign(tuning, JSON.parse(localStorage.getItem('wash-tuning') ?? '{}'))
  } catch {
    // Without the panel, or with a broken saved value, the built-in values apply.
  }
  const panel = document.createElement('aside')
  panel.id = 'wash-tune'
  panel.hidden = true
  panel.dataset.open = String(innerWidth > 820)
  const head = document.createElement('button')
  head.className = 'tune-head'
  head.textContent = 'Ayarlar'
  head.onclick = () => (panel.dataset.open = String(panel.dataset.open !== 'true'))
  const body = document.createElement('div')
  body.className = 'tune-body'
  const shown = []
  const show = (value) => String(Math.round(value * 100) / 100).replace('.', ',')
  const save = () => {
    if (wanted) localStorage.setItem('wash-tuning', JSON.stringify(tuning))
    for (const [key, out] of shown) out.textContent = show(tuning[key])
  }
  for (const [key, label, step, least, most] of dials) {
    const row = document.createElement('div')
    const name = document.createElement('span')
    name.textContent = label
    const out = document.createElement('output')
    shown.push([key, out])
    const nudge = (sign, text) => {
      const button = document.createElement('button')
      button.textContent = text
      button.setAttribute('aria-label', label + (sign < 0 ? ' azalt' : ' artır'))
      button.onclick = () => {
        tuning[key] = Math.min(
          most,
          Math.max(least, Math.round((tuning[key] + sign * step) * 100) / 100),
        )
        save()
      }
      return button
    }
    row.append(name, nudge(-1, '−'), out, nudge(1, '+'))
    body.append(row)
  }
  const foot = document.createElement('div')
  foot.className = 'tune-foot'
  const copy = document.createElement('button')
  copy.textContent = 'Değerleri kopyala'
  copy.onclick = async () => {
    await navigator.clipboard?.writeText(JSON.stringify(tuning))
    copy.textContent = 'Kopyalandı'
    setTimeout(() => (copy.textContent = 'Değerleri kopyala'), 1500)
  }
  const reset = document.createElement('button')
  reset.textContent = 'Sıfırla'
  reset.onclick = () => {
    Object.assign(tuning, defaults)
    save()
  }
  foot.append(copy, reset)
  body.append(foot)
  panel.append(head, body)
  document.body.append(panel)
  save()
  return panel
}

const spotless = (state) => state.clean >= 0.97 && state.foam < 0.02

export function setupWash(current, available) {
  const panel = $('#wash'),
    mode = $('#wash-mode'),
    done = $('#wash-done')
  const buttons = [...document.querySelectorAll('#wash-steps button')]
  let started, stage
  const sound = createSpraySound()
  // The selector has three looks while its design is being chosen.
  const look = new URLSearchParams(location.search).get('ui')
  document.body.dataset.washUi = ['a', 'b', 'c'].includes(look) ? look : 'a'
  if (!available) {
    mode.hidden = true
    return { update() {}, mounted() {}, aim() {} }
  }
  // The dials are a working tool. They only appear when the address asks for them.
  const dialsWanted = new URLSearchParams(location.search).has('ayar')
  const tune = setupDials(dialsWanted)
  const game = setupGame(current)
  function show(on) {
    panel.hidden = !on
    game.show(on)
    tune.hidden = !on || !dialsWanted
    document.body.classList.toggle('washing', on)
    mode.setAttribute('aria-pressed', on)
    if (!on) done.hidden = reticle.hidden = true
  }
  function restart() {
    started = undefined
    done.hidden = true
    current()?.reset(game.grime())
  }
  for (const button of buttons)
    button.onclick = () => current()?.setStage(Number(button.dataset.stage))
  mode.onclick = () => {
    const wash = current()
    if (wash) wash.setEnabled(!wash.enabled)
  }
  const next = $('#wash-next')
  // The finishing stage offers three products. Picking one puts it in the sprayer.
  const products = $('#wash-products')
  for (const button of products.querySelectorAll('button'))
    button.onclick = () => current()?.setTool(button.dataset.product)
  next.onclick = () => current()?.next()
  $('#wash-reset').onclick = $('#wash-again').onclick = restart
  // Q steps back to an earlier stage. E finishes the current one and moves on.
  window.addEventListener('keydown', (event) => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return
    if (event.target.closest?.('input,select,textarea')) return
    const step = { q: -1, e: 1 }[event.key.toLowerCase()]
    const wash = current()
    if (!step || !wash?.enabled) return
    if (step > 0) wash.next()
    else wash.setStage(Math.max(0, stage - 1))
  })
  const reticle = $('#wash-aim')
  return {
    // Draw the spot the jet will hit. The ring is as wide as the jet is at that distance.
    aim(target) {
      reticle.hidden = !target
      if (!target) return
      reticle.style.transform = `translate(${target.x}px, ${target.y}px)`
      reticle.style.setProperty('--size', Math.max(14, target.radius * 2) + 'px')
      reticle.classList.toggle('on-car', target.onCar)
      reticle.classList.toggle('active', target.active)
    },
    // Reflect the state a cached car brings back, including work already done on it.
    mounted() {
      started = undefined
      done.hidden = true
      game.mounted()
      current()?.report()
    },
    update(state) {
      show(state.enabled)
      game.update(state)
      stage = state.stage
      next.hidden = state.done
      products.hidden = state.stage !== 4 || state.done
      for (const button of products.querySelectorAll('button'))
        button.setAttribute('aria-pressed', button.dataset.product === state.tool)
      next.firstElementChild.textContent = onward[state.stage]
      buttons.forEach((button, i) => {
        button.setAttribute('aria-pressed', i === state.stage)
        button.classList.toggle('done', state.steps[i] >= 1)
        button.style.setProperty('--progress', Math.round(state.steps[i] * 100) + '%')
      })
      // The meter is the car itself: how much of the dirt is gone, whatever stage is open.
      const percent = Math.floor(state.clean * 100)
      $('#wash-clean').textContent = percent + '%'
      $('#wash-fill').style.width = percent + '%'
      $('#wash-hint').textContent =
        game.hint(state) ??
        (state.done
          ? spotless(state)
            ? 'Tertemiz. Araba salon ışığında parlıyor.'
            : 'Yıkama bitti. Kalan kir için bir adıma dönebilirsin.'
          : hints[state.stage](Math.floor(state.steps[state.stage] * 100)))
      if (state.spraying) started ??= performance.now()
      sound(state.enabled && state.spraying && state.tool)
      if (state.celebrate && state.enabled) {
        const elapsed = started ? Math.round((performance.now() - started) / 1000) : 0
        started = undefined
        game.finish(state, elapsed)
      }
      if (!state.done) done.hidden = true
    },
  }
}
