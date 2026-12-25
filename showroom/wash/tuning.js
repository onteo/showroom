// The numbers that decide how the wash feels. They live in one place so the page can offer
// them as dials while the feel is being settled.
export const defaults = {
  // How long the far end of the stream trails the gun, as a share of the water's flight time.
  lag: 0.25,
  // The widest angle, in degrees, the far end may fall behind the barrel.
  swing: 25,
  // How far a stream aimed past the car carries before it comes down, in metres.
  range: 6,
  // How strongly the stream holds the barrel's heading before it bends. 0 is a straight line.
  bend: 0.5,
  // Speed of the water and of the lather in the air, in m/s.
  waterSpeed: 12,
  foamSpeed: 7.5,
  // Multipliers: how runny lather is, how fast water lifts dirt, how wide the jet lands,
  // how far the camera leans against the gun, and how visible the crown of spray is.
  lather: 1,
  dirt: 1,
  brush: 1,
  sway: 1,
  crown: 1,
}
export const tuning = { ...defaults }
