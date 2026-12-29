// One audio graph survives vehicle changes. Switch tracks only after the renderer
// commits a hall, so a failed load leaves the previous soundtrack intact.
import { showError } from './loading.js'
import { bindSpectrum } from './spectrum.js'

const tracks = {
  alpine: 'alpine-hall.mp3',
  vector: 'light-tunnel.mp3',
  rotunda: 'oak-rotunda.mp3',
  garage: 'light-tunnel.mp3',
}

// On a phone the picture takes most of the machine, and a Web Audio graph that misses its
// deadline is heard as clicks. There the system player plays the file on its own, away from
// the page. The files are already mixed quietly, since iOS ignores the volume a page sets.
function setupPlain(button, audio) {
  let hall
  let enabled = localStorage.getItem('wash-music') === '1'
  button.setAttribute('aria-pressed', enabled)
  const play = () => {
    if (!enabled || !hall || document.hidden) return
    const url = import.meta.env.BASE_URL + 'music/' + tracks[hall]
    if (audio.getAttribute('src') !== url) audio.src = url
    // Without a gesture the system may refuse. The next touch tries again.
    audio.play().catch((error) => {
      if (error.name === 'NotAllowedError')
        document.addEventListener('pointerup', play, { once: true })
    })
  }
  button.onclick = () => {
    enabled = !enabled
    localStorage.setItem('wash-music', enabled ? '1' : '0')
    button.setAttribute('aria-pressed', enabled)
    if (enabled) play()
    else audio.pause()
  }
  document.addEventListener('visibilitychange', () => (document.hidden ? audio.pause() : play()))
  return (current) => {
    if (!current || hall === current) return
    hall = current
    button.disabled = false
    play()
  }
}

export function setupMusic(button, audio, canvas) {
  if (matchMedia('(pointer: coarse)').matches) return setupPlain(button, audio)
  const Audio = window.AudioContext ?? window.webkitAudioContext
  if (!Audio) {
    button.hidden = true
    return () => {}
  }
  // Music can wait a moment, so ask for large buffers that ride out a busy frame.
  const context = new Audio({ latencyHint: 'playback' })
  const gain = context.createGain()
  gain.gain.value = 0
  context.createMediaElementSource(audio).connect(gain)
  gain.connect(context.destination)
  bindSpectrum(canvas, audio, gain)

  let hall
  // Music stays off until the player asks for it. The choice is remembered.
  let enabled =
    localStorage.getItem('wash-music') === '1' &&
    !new URLSearchParams(location.search).has('capture')
  let pauseTimer
  let request = 0
  const gestures = ['pointerdown', 'touchend', 'keydown']
  button.setAttribute('aria-pressed', enabled)

  // A fresh browser may block both Web Audio and media autoplay. Retry in
  // the first user gesture, excluding the button that has its own handler.
  function unlock(event) {
    if (!button.contains(event.target) && enabled && hall) play()
  }
  function listen(active) {
    for (const type of gestures) {
      if (active) document.addEventListener(type, unlock)
      else document.removeEventListener(type, unlock)
    }
  }

  function fade(volume) {
    // Restart at the instantaneous gain when the user reverses a fade.
    const now = context.currentTime
    const level = gain.gain.value
    gain.gain.cancelScheduledValues(now)
    gain.gain.setValueAtTime(level, now)
    // Approximate smoothstep with short audio-clock ramps, even on busy frames.
    for (let i = 1; i <= 20; i++) {
      const t = i / 20
      const eased = t * t * (3 - 2 * t)
      gain.gain.linearRampToValueAtTime(level + (volume - level) * eased, now + 0.7 * t)
    }
    canvas.classList.toggle('releasing', volume === 0)
  }

  async function play() {
    const id = ++request
    clearTimeout(pauseTimer)
    listen(false)
    const url = import.meta.env.BASE_URL + 'music/' + tracks[hall]
    if (audio.getAttribute('src') !== url) audio.src = url
    try {
      await Promise.all([context.resume(), audio.play()])
      if (id === request) fade(1)
    } catch (error) {
      if (id !== request) return
      if (error.name === 'NotAllowedError') return listen(true)
      toggle(false)
      audio.removeAttribute('src')
      showError('Music unavailable. Please try again.')
    }
  }

  function toggle(on) {
    enabled = on
    button.setAttribute('aria-pressed', on)
    if (on) return play()
    request++
    listen(false)
    fade(0)
    pauseTimer = setTimeout(() => audio.pause(), 750)
  }

  button.onclick = () => {
    localStorage.setItem('wash-music', enabled ? '0' : '1')
    toggle(!enabled)
  }
  return (current) => {
    if (!current || hall === current) return
    hall = current
    button.disabled = false
    if (!enabled) return
    if (context.state === 'running' || navigator.userActivation?.isActive) play()
    else listen(true)
  }
}
