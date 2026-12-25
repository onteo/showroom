// Bind the wash controls once. Each mounted viewer supplies a fresh wash controller, so every
// handler asks for the current one instead of keeping a reference.
import { createSpraySound } from './wash-sound.js'
const $ = (s) => document.querySelector(s)

function hint({ clean, soaped, foam, wet, done }) {
  if (done) return 'Tertemiz. Araba salon ışığında parlıyor.'
  if (soaped < 0.12 && clean < 0.45) return 'Suyla kaba kiri akıt. Arabaya basılı tutup gezdir.'
  if (soaped < 0.9) return 'Köpükle kapla. Köpüksüz yer tam temizlenmez.'
  if (foam > 0.03 || clean < 0.985) return 'Köpüğü ve kalan kiri suyla durula.'
  if (wet > 0.06) return 'Son adım: havayla kurut.'
  return ''
}

export function setupWash(current, available) {
  const panel = $('#wash'),
    mode = $('#wash-mode'),
    done = $('#wash-done')
  const buttons = [...document.querySelectorAll('#wash-tools button')]
  let started
  const sound = createSpraySound()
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
  for (const button of buttons) button.onclick = () => current()?.setTool(button.dataset.tool)
  mode.onclick = () => {
    const wash = current()
    if (wash) wash.setEnabled(!wash.enabled)
  }
  $('#wash-reset').onclick = $('#wash-again').onclick = restart
  window.addEventListener('keydown', (event) => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return
    if (event.target.closest?.('input,select,textarea')) return
    const tool = { q: 'water', w: 'foam', e: 'dry' }[event.key.toLowerCase()]
    const wash = current()
    if (tool && wash?.enabled) wash.setTool(tool)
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
      for (const button of buttons)
        button.setAttribute('aria-pressed', button.dataset.tool === state.tool)
      const percent = Math.round(Math.max(0, Math.min(1, state.clean)) * 100)
      $('#wash-clean').textContent = percent + '%'
      $('#wash-fill').style.width = percent + '%'
      $('#wash-hint').textContent = hint(state)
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
