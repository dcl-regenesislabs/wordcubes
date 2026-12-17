// A settled sample of the client intro, generated offline. Rotate and mirror the entire pile
// so each round varies while preserving all contacts, offsets and clearances.
import * as C from '../config'
import { heapLayout } from './heapLayout'

export function takeHeap() {
  // Whole seat increments keep the five small arrival gaps aligned after rotation and reflection.
  const turn = C.spawnAngle(Math.floor(Math.random() * C.MAX_PLAYERS_PER_GAME))
  const c = Math.cos(turn)
  const s = Math.sin(turn)
  const mirror = Math.random() < 0.5 ? -1 : 1
  return heapLayout.map(([x, z, yaw, layer]) => ({
    x: x * c + z * mirror * s,
    z: -x * s + z * mirror * c,
    y: C.FLOOR_Y + (1 + 2 * layer) * C.CUBE_HALF,
    yaw: yaw * mirror + turn
  }))
}
