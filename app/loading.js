// Each selection owns its callbacks. An older request (or its exit animation)
// can finish after a newer selection without removing the current overlay.
const overlay = document.querySelector('#loading')
const status = overlay.querySelector('[role=status]')
const value = overlay.querySelector('.load-value')
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
let active, exit

export function beginLoading(mode, name) {
  const ticket = Symbol()
  active = ticket
  exit?.cancel()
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
      overlay.remove()
      showError('Model unavailable. Select another vehicle.')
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
