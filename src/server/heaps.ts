// Resting positions only. The server never drops a pile, even at boot or between games.
import * as C from '../config'

interface HeapSpot {
  x: number
  y: number
  z: number
  yaw: number
}

// A golden-angle spiral spreads the bottom layer around the stage. At the current cube size
// neighbouring centres are farther apart than a cube diagonal, so any yaw fits without collisions.
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5))
const firstRadius = C.STAGE_RADIUS + C.CUBE_HALF * Math.SQRT2 + 0.12
const spacing = 3 * C.CUBE_HALF ** 2
const floorCount = Math.ceil(C.CUBES_PER_ROUND * 0.63)
const floor = Array.from({ length: floorCount }, (_, i) => {
  const r = Math.sqrt(firstRadius ** 2 + i * spacing)
  return { x: r * Math.cos(i * GOLDEN_ANGLE), z: r * Math.sin(i * GOLDEN_ANGLE) }
})

export function takeHeap(): HeapSpot[] {
  const turn = Math.random() * 2 * Math.PI
  const c = Math.cos(turn)
  const s = Math.sin(turn)
  const mirror = Math.random() < 0.5 ? -1 : 1
  const spots = floor.map(({ x, z }) => ({
    x: x * c + z * mirror * s,
    z: -x * s + z * mirror * c,
    y: C.FLOOR_Y + C.CUBE_HALF,
    yaw: Math.random() * 2 * Math.PI
  }))
  // Pick distinct supports for the second layer. Each top cube is centred on a stationary bottom cube.
  const supports = spots.slice()
  while (spots.length < C.CUBES_PER_ROUND) {
    const i = Math.floor(Math.random() * supports.length)
    const base = supports[i]
    supports[i] = supports[supports.length - 1]
    supports.pop()
    spots.push({ ...base, y: base.y + 2 * C.CUBE_HALF, yaw: Math.random() * 2 * Math.PI })
  }
  return spots
}
