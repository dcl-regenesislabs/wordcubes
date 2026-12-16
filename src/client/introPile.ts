// Disposable, arena-local physics for the opening shot. Only the renderer reads these bodies.
// They never enter the prediction world, which can report settled positions to the server.
import * as C from '../config'
import { worldParams } from '../shared/world'
import { addBody, createWorld, step } from '../sim/physics'
import type { Body } from '../sim/physics'

const STEP = 1 / 30
const BATCH = 40 // original spawn rate per simulation tick
const MAX_STEPS = 3 // don't replay missed frames after a hitch or a late join

type Pose = Pick<Body, 'x' | 'y' | 'z' | 'yaw'>

export class IntroPile {
  private world = createWorld(worldParams())
  private slots = new Map<number, number>()
  private previous: Pose[] = []
  private accumulator = 0

  constructor(readonly game: number) {}

  advance(dt: number) {
    this.accumulator = Math.min(this.accumulator + dt, MAX_STEPS * STEP)
    while (this.accumulator >= STEP) {
      this.accumulator -= STEP
      const bodies = this.world.bodies
      const count = Math.min(C.CUBES_PER_ROUND, bodies.length + BATCH)
      while (bodies.length < count) {
        const angle = Math.random() * 2 * Math.PI
        const radius = Math.sqrt(C.SPAWN_MIN_RADIUS ** 2 + Math.random() * (C.SPAWN_MAX_RADIUS ** 2 - C.SPAWN_MIN_RADIUS ** 2))
        const height = C.SPAWN_MIN_Y + Math.random() * (C.SPAWN_MAX_Y - C.SPAWN_MIN_Y)
        addBody(this.world, radius * Math.cos(angle), height, radius * Math.sin(angle))
        this.previous.push({ x: 0, y: 0, z: 0, yaw: 0 })
      }
      for (let i = 0; i < bodies.length; i++) {
        const b = bodies[i]
        const p = this.previous[i]
        p.x = b.x
        p.y = b.y
        p.z = b.z
        p.yaw = b.yaw
      }
      step(this.world, STEP)
    }
  }

  // Cube records can arrive in several packets. Bind each letter once, independent of subsequent ECS iteration order.
  pose(id: number): Pose | undefined {
    let i = this.slots.get(id)
    if (i === undefined) {
      i = this.slots.size
      this.slots.set(id, i)
    }
    const b = this.world.bodies[i]
    if (!b) return undefined
    const p = this.previous[i]
    const k = this.accumulator / STEP
    return {
      x: p.x + (b.x - p.x) * k,
      y: p.y + (b.y - p.y) * k,
      z: p.z + (b.z - p.z) * k,
      yaw: p.yaw + (b.yaw - p.yaw) * k
    }
  }
}
