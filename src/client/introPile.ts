// Disposable, arena-local physics for the opening shot. Only the renderer reads these bodies.
// They never enter the prediction world, which can report settled positions to the server.
import * as C from '../config'
import { worldParams } from '../shared/world'
import { addBody, createWorld, step } from '../sim/physics'
import type { Body } from '../sim/physics'

const STEP = 1 / 30
const BATCH = 40
const MAX_STEPS = 3
const FACE = Math.PI / 2
const random = (min: number, max: number) => min + Math.random() * (max - min)
const face = (angle: number) => Math.round(angle / FACE) * FACE

type Pose = Pick<Body, 'x' | 'y' | 'z' | 'yaw'> & { pitch: number; roll: number }
type Tumble = {
  previous: Pose
  pitch: number
  roll: number
  wx: number
  wz: number
  vy: number
}

// Keep the shared collision solver upright. Give the cinematic models two extra axes of rotation.
// A corner strike redirects some of the fall sideways, with spin in the direction of the skid.
function tumble(b: Body, t: Tumble, energy: number) {
  const impact = -t.vy
  if (impact > 2 && b.vy >= 0 && energy > 0) {
    const angle = random(0, 2 * Math.PI)
    const kick = energy * Math.min(4.5, impact * random(0.13, 0.3))
    b.vx += kick * Math.cos(angle)
    b.vz += kick * Math.sin(angle)
    b.yawRate += random(-0.45, 0.45) * impact * energy
    const spin = kick / C.CUBE_HALF
    t.wx = t.wx * 0.35 + spin * Math.sin(angle + b.yaw)
    t.wz = t.wz * 0.35 - spin * Math.cos(angle + b.yaw)
  }

  if (b.asleep || (Math.abs(b.vy) < 0.1 && Math.abs(t.vy) < 0.1)) {
    // A damped spring rocks the box onto the nearest flat face instead of snapping it upright.
    t.wx = t.wx * 0.48 + (face(t.pitch) - t.pitch) * 5
    t.wz = t.wz * 0.48 + (face(t.roll) - t.roll) * 5
    b.yawRate *= 0.83
    if (Math.abs(t.wx) + Math.abs(t.wz) < 0.02) {
      t.pitch = face(t.pitch)
      t.roll = face(t.roll)
      t.wx = t.wz = 0
    }
  } else {
    t.wx *= 0.992
    t.wz *= 0.992
  }
  t.pitch += t.wx * STEP
  t.roll += t.wz * STEP
}

export class IntroPile {
  private world = createWorld(worldParams())
  private rotations: Tumble[] = []
  private accumulator = 0
  private elapsed = 0

  constructor(readonly game: number, private readonly mode: 'shot' | 'bake' = 'shot') {
    // Confine the shot to the playable ring. Even a tumbling corner should miss the stage,
    // and the outer edge must leave space for players to arrive without pushing the pile.
    const p = this.world.params
    p.stageTop = Infinity
    p.stageRadius = C.STAGE_RADIUS + C.CUBE_HALF * Math.sqrt(3) - p.cubeRadius + 0.01
    p.arenaRadius = C.GAME_SPAWN_RADIUS - C.PLAYER_RADIUS - 0.08
  }

  private spawn() {
    const angle = random(0, 2 * Math.PI)
    const radius = Math.sqrt(random(C.SPAWN_MIN_RADIUS ** 2, C.SPAWN_MAX_RADIUS ** 2))
    const height = random(C.SPAWN_MIN_Y, C.SPAWN_MAX_Y)
    const b = addBody(this.world, radius * Math.cos(angle), height, radius * Math.sin(angle))
    const drift = random(0, 2 * Math.PI)
    const speed = random(0.6, 2.3)
    b.vx = speed * Math.cos(drift)
    b.vz = speed * Math.sin(drift)
    b.yawRate = random(-5, 5)
    const pitch = random(-FACE, FACE)
    const roll = random(-FACE, FACE)
    this.rotations.push({
      previous: { x: b.x, y: b.y, z: b.z, yaw: b.yaw, pitch, roll },
      pitch, roll, wx: random(-6, 6), wz: random(-6, 6), vy: 0
    })
  }

  advance(dt: number) {
    this.accumulator = Math.min(this.accumulator + dt, MAX_STEPS * STEP)
    while (this.accumulator >= STEP) {
      this.accumulator -= STEP
      const bodies = this.world.bodies
      const count = Math.min(C.CUBES_PER_ROUND, bodies.length + BATCH)
      while (bodies.length < count) this.spawn()
      for (let i = 0; i < bodies.length; i++) {
        const b = bodies[i]
        const t = this.rotations[i]
        const p = t.previous
        p.x = b.x
        p.y = b.y
        p.z = b.z
        p.yaw = b.yaw
        p.pitch = t.pitch
        p.roll = t.roll
        t.vy = b.vy
      }
      // Keep the first impacts lively, then dissipate the remaining energy before the camera cuts.
      this.elapsed += STEP
      const remaining = Math.max(0, 4.1 - this.elapsed)
      const energy = Math.min(1, remaining / 1.8)
      // The gameplay solver pushes perched cubes off stacks even when they have stopped.
      // Let that assist die out with the impacts so late contacts only dissipate momentum.
      if (this.mode === 'shot') this.world.params.slideOffStrength = Math.min(1, remaining / 0.6)
      this.world.params.restitution = C.RESTITUTION * energy
      this.world.params.floorFriction = C.FLOOR_FRICTION + 4 * (1 - energy)
      step(this.world, STEP)
      for (let i = 0; i < bodies.length; i++) tumble(bodies[i], this.rotations[i], energy)
    }
  }

  get count() {
    return this.world.bodies.length
  }

  pose(i: number): Pose {
    const b = this.world.bodies[i]
    const t = this.rotations[i]
    const p = t.previous
    const k = this.accumulator / STEP
    const pitch = p.pitch + (t.pitch - p.pitch) * k
    const roll = p.roll + (t.roll - p.roll) * k
    // Vertical half-extent of a tilted cube. Keep the lowest corner above the floor as the box rocks.
    const extent = C.CUBE_HALF * (Math.abs(Math.sin(pitch)) +
      Math.abs(Math.cos(pitch)) * (Math.abs(Math.sin(roll)) + Math.abs(Math.cos(roll))))
    return {
      x: p.x + (b.x - p.x) * k,
      y: Math.max(C.FLOOR_Y + extent, p.y + (b.y - p.y) * k),
      z: p.z + (b.z - p.z) * k,
      yaw: p.yaw + (b.yaw - p.yaw) * k,
      pitch, roll
    }
  }
}
