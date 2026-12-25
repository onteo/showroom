// Bind the wash controls once. Each mounted viewer supplies a fresh wash controller, so every
// handler asks for the current one instead of keeping a reference.
import { createSpraySound } from './wash-sound.js'
const $ = (s) => document.querySelector(s)

const hints = [
  'Önce suyla kaba kiri akıt. Arabaya basılı tutup gezdir.',
  'Şimdi köpükle kapla. Köpüksüz yer tam temizlenmez.',
  'Köpüğü ve kalan kiri suyla durula.',
  'Son adım: havayla kurut.',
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
    return { update() {}, mounted() {} }
  }
  function show(on) {
    panel.hidden = !on
    document.body.classList.toggle('washing', on)
    mode.setAttribute('aria-pressed', on)
    if (!on) done.hidden = true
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
  return {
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
        : hints[state.stage]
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
