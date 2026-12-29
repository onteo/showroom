// Synthesise the hiss of the gun from filtered noise. No audio file is needed, and the context
// starts on the first spray, which is always a user gesture.
const voices = {
  // Band centre in Hz, bandwidth as Q, level.
  water: [3400, 0.7, 0.16],
  foam: [1500, 0.9, 0.13],
  dry: [700, 0.5, 0.2],
}
export function createSpraySound() {
  let context, filter, gain
  function start() {
    // The default asks for the smallest buffers, which crackle on a phone busy drawing.
    context = new AudioContext({ latencyHint: 'balanced' })
    const buffer = context.createBuffer(1, context.sampleRate * 2, context.sampleRate)
    const samples = buffer.getChannelData(0)
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1
    const noise = context.createBufferSource()
    noise.buffer = buffer
    noise.loop = true
    filter = context.createBiquadFilter()
    filter.type = 'bandpass'
    gain = context.createGain()
    gain.gain.value = 0
    noise.connect(filter).connect(gain).connect(context.destination)
    noise.start()
  }
  // Pass the active tool, or a falsy value to fade out.
  return (tool) => {
    if (!tool && !context) return
    try {
      if (!context) start()
    } catch {
      return
    }
    if (context.state === 'suspended') context.resume()
    const now = context.currentTime
    const [frequency, q, level] = voices[tool] ?? [filter.frequency.value, filter.Q.value, 0]
    filter.frequency.setTargetAtTime(frequency, now, 0.03)
    filter.Q.setTargetAtTime(q, now, 0.03)
    gain.gain.setTargetAtTime(level, now, tool ? 0.04 : 0.09)
  }
}
