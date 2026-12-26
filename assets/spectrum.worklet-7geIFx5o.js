/* global AudioWorkletProcessor, registerProcessor */
// Tap the mono mix after the fade. Audio goes straight to the speakers on a
// separate connection. Only copy samples here, never do analysis on this thread.
class SpectrumTap extends AudioWorkletProcessor {
  block = new Float32Array(1536)
  offset = 0
  process(inputs) {
    const channel = inputs[0][0]
    if (!channel) return true
    for (let i = 0; i < channel.length; i++) {
      this.block[this.offset++] = channel[i]
      if (this.offset === this.block.length) {
        this.port.postMessage(this.block)
        this.offset = 0
      }
    }
    return true
  }
}
registerProcessor('spectrum-tap', SpectrumTap)
