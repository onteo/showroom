// Each selection owns its callbacks. An older request (or its exit animation)
// can finish after a newer selection without removing the current overlay.
const overlay = document.querySelector('#loading')
const status = overlay.querySelector('[role=status]')
const value = overlay.querySelector('.load-value')
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
let active, exit, entrance

// The controls wait for the picture. The rail and the tanks come with the first frame, the
// stage bar rises a second later.
const { classList } = document.body
function hideControls() {
  clearTimeout(entrance)
  classList.remove('scene-ready', 'bar-ready')
}
function showControls() {
  clearTimeout(entrance)
  classList.add('scene-ready')
  entrance = setTimeout(() => classList.add('bar-ready'), 1000)
}

export function beginLoading(mode, name) {
  const ticket = Symbol()
  active = ticket
  exit?.cancel()
  // A change of room keeps the car and the controls in place.
  if (mode !== 'hall') hideControls()
  overlay.dataset.mode = mode
  overlay.removeAttribute('data-measured')
  status.textContent = name + ' yükleniyor'
  value.textContent = ''
  if (!overlay.isConnected) document.querySelector('canvas').after(overlay)

  return {
    progress(fraction) {
      if (active !== ticket) return
      // Download size says nothing about decoding, AO or environment preparation.
      overlay.toggleAttribute('data-measured', fraction < 1)
      overlay.style.setProperty('--progress', fraction)
      value.textContent = fraction < 1 ? Math.floor(100 * fraction) + '%' : ''
      if (fraction >= 1) status.textContent = name + ' hazırlanıyor'
    },
    finish() {
      // The viewer schedules the first draw before resolving ready.
      requestAnimationFrame(() => {
        if (active !== ticket) return
        showControls()
        if (reduced.matches || window.__app) return overlay.remove()
        exit = overlay.animate([{ opacity: 1 }, { opacity: 0 }], {
          duration: mode === 'intro' ? 480 : 300,
          easing: 'ease-out',
        })
        exit.onfinish = () => {
          if (active === ticket) overlay.remove()
        }
      })
    },
    fail() {
      if (active !== ticket) return
      showControls()
      overlay.remove()
      showError('Araba yüklenemedi. Başka bir araba seç.')
    },
  }
}

export function showError(text) {
  const message = document.createElement('div')
  message.setAttribute('role', 'status')
  message.className = 'hall-error'
  message.textContent = text
  document.body.append(message)
  setTimeout(() => message.remove(), 3500)
}
