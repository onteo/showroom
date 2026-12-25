// Bind the wash controls once. Each mounted viewer supplies a fresh wash controller, so every
// handler asks for the current one instead of keeping a reference.
import { createSpraySound } from './wash-sound.js'
const $ = (s) => document.querySelector(s)

// Say what each stage measures, so the player knows why it is not finished yet.
const hints = [
  (p) => `Suyla kaba kiri akıt: %${p}. Bitince köpük açılır.`,
  (p) => `Arabayı kalın köpükle kapla: %${p}. Bitince durulama açılır.`,
  (p) => `Köpüğü ve kalan kiri durula: %${p}. Beyaz iz kalmasın.`,
  (p) => `Havayla kurut: %${p}.`,
]

export function setupWash(current, available) {
  const panel = $('#wash'),
    mode = $('#wash-mode'),
    done = $('#wash-done')
  const buttons = [...document.querySelectorAll('#wash-steps button')]
  let started, stage, unlocked
  const sound = createSpraySound()
  // The selector has three looks while its design is being chosen.
  const look = new URLSearchParams(location.search).get('ui')
  document.body.dataset.washUi = ['a', 'b', 'c'].includes(look) ? look : 'a'
  if (!available) {
    mode.hidden = true
    return { update() {}, mounted() {}, aim() {} }
  }
  function show(on) {
    panel.hidden = !on
    document.body.classList.toggle('washing', on)
    mode.setAttribute('aria-pressed', on)
    if (!on) done.hidden = reticle.hidden = true
  }
  function restart() {
    started = undefined
    done.hidden = true
    current()?.reset()
  }
  for (const button of buttons)
    button.onclick = () => current()?.setStage(Number(button.dataset.stage))
  mode.onclick = () => {
    const wash = current()
    if (wash) wash.setEnabled(!wash.enabled)
  }
  $('#wash-reset').onclick = $('#wash-again').onclick = restart
  // Q steps back to an earlier stage and E returns towards the newest unlocked one.
  window.addEventListener('keydown', (event) => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return
    if (event.target.closest?.('input,select,textarea')) return
    const step = { q: -1, e: 1 }[event.key.toLowerCase()]
    const wash = current()
    if (step && wash?.enabled) wash.setStage(Math.max(0, Math.min(unlocked, stage + step)))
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
      current()?.report()
    },
    update(state) {
      show(state.enabled)
      stage = state.stage
      unlocked = state.unlocked
      buttons.forEach((button, i) => {
        button.setAttribute('aria-pressed', i === state.stage)
        button.disabled = i > state.unlocked
        button.classList.toggle('done', state.steps[i] >= 1)
        button.style.setProperty('--progress', Math.round(state.steps[i] * 100) + '%')
      })
      // The meter averages the four stages, so it moves during every one of them.
      const total = state.steps.reduce((sum, value) => sum + value, 0) / state.steps.length
      const percent = Math.round(total * 100)
      $('#wash-clean').textContent = percent + '%'
      $('#wash-fill').style.width = percent + '%'
      $('#wash-hint').textContent = state.done
        ? 'Tertemiz. Araba salon ışığında parlıyor.'
        : hints[state.stage](Math.floor(state.steps[state.stage] * 100))
      if (state.spraying) started ??= performance.now()
      sound(state.enabled && state.spraying && state.tool)
      if (state.celebrate && state.enabled) {
        const elapsed = started ? Math.round((performance.now() - started) / 1000) : 0
        const minutes = Math.floor(elapsed / 60),
          seconds = String(elapsed % 60).padStart(2, '0')
        $('#wash-time').textContent = 'Süre ' + minutes + ':' + seconds
        done.hidden = false
      }
      if (!state.done) done.hidden = true
    },
  }
}
