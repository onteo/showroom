// Expose deterministic camera controls only for capture URLs. Tests wait for the final
// antialiasing sample before reading pixels.
import { views } from '../showroom/index.js'
export function enableCapture(app) {
  if (new URLSearchParams(location.search).has('capture')) {
    document
      .querySelectorAll('header,footer,.title,#view-rail')
      .forEach((el) => (el.style.display = 'none'))
    window.__app = {
      camera: app.camera,
      scene: app.scene,
      get hall() {
        return app.hall
      },
      get frames() {
        return app.frames
      },
      get settled() {
        return app.settled
      },
      applyShot({ state, camera }) {
        if (views.includes(state.id)) app.view(state.id, true)
        else app.setCamera(camera)
        if (state.emit !== undefined) app.setEffects({ emit: state.emit })
      },
    }
  }
}
