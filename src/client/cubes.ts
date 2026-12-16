// Client view of the server's cubes (local entities kept by cubenet.ts). Free cubes are rendered from their Transform. For every other mode the
// server parks the real cube underground and this module draws a local copy ("proxy"): carried on a player's head
// bone, flying to a frame, or sitting in a frame.
import {
  engine,
  Transform,
  GltfContainer,
  AvatarAttach,
  AvatarAnchorPointType,
  PlayerIdentityData,
  pointerEventsSystem,
  InputAction,
  MeshCollider,
  ColliderLayer
} from '@dcl/sdk/ecs'
import type { Entity } from '@dcl/sdk/ecs'
import { Quaternion, Vector3 } from '@dcl/sdk/math'
import * as C from '../config'
import { PRACTICE_GAME } from '../shared/tutorial'
import { t } from './i18n'
import { letterArg } from '../shared/i18n'
import { CubeData, modelFor, letterLabel } from '../shared/schemas'
import { room } from '../shared/messages'
import { slotPosition } from './arena'
import { envOrigin } from '../shared/env'
import { playHoldEmote, stopHoldEmote, stopHoldEmoteQuietly } from './emotes'
import { grabCube } from './actions'
import { takeUndone } from './cubenet'
import { cs } from './state'
import { SFX, playSfx } from './audio'
import { isPredicted } from './predict'
import { trackServerClock, dropAge, dropOffset, introRemaining } from './gamestate'
import { updateIntroCamera } from './intro'
import { IntroPile } from './introPile'
import { addCubeModel, removeCubeModel, setCubeHidden } from './cubemodel'

interface ClientCube {
  mode: string
  holder: string
  slot: number
  letter: string
  proxy: Entity | null
  t: number // seconds since the mode started
  from: Vector3 // flight start
  length: number // word length when the flight started (frame layout)
  // smoothing of free cubes: the server's snapshots are interpolated into a local copy
  lastPos: Vector3 | null
  vel: Vector3
  sinceSnap: number
  idle: number
  smooth: Entity | null
  // Local click target riding on the cube entity (the server sends no collider). Switched off while the
  // cube is drawn as a predicted copy (the copy carries its own click) so there is never a second, invisible target.
  hit: Entity
  hitOn: boolean
  model: Entity
  falling: boolean | 'intro'
  tossVel: Vector3 | null // thrown away (F): the copy's launch speed, set at the release
}

const known = new Map<Entity, ClientCube>()
const anchors = new Map<string, Entity>()
export const placedProxy = new Map<number, Entity>() // slot -> proxy entity of the cube placed there

export let wordLength = 0
export function setWordLength(n: number) {
  wordLength = n
}

export function isHolding(): boolean {
  for (const c of known.values()) if (c.mode === 'held' && c.holder === cs.myAddress) return true
  return false
}

export function heldLetter(): string {
  for (const c of known.values()) if (c.mode === 'held' && c.holder === cs.myAddress) return c.letter
  return ''
}

function anchorFor(address: string): Entity {
  const existing = anchors.get(address)
  if (existing !== undefined) return existing
  const e = engine.addEntity()
  Transform.create(e, {})
  // the local player's own anchor needs no avatarId
  if (address === cs.myAddress) AvatarAttach.create(e, { anchorPointId: AvatarAnchorPointType.AAPT_HEAD })
  else AvatarAttach.create(e, { avatarId: address, anchorPointId: AvatarAnchorPointType.AAPT_HEAD })
  anchors.set(address, e)
  return e
}

// Approximate world position of a player's hand (works for any player present in the scene).
function handPos(address: string): Vector3 {
  if (address === 'cubby-coach') return cs.cubbyHand
  let t = address === cs.myAddress ? Transform.getOrNull(engine.PlayerEntity) : null
  if (!t) {
    for (const [e, id] of engine.getEntitiesWith(PlayerIdentityData)) {
      if (id.address.toLowerCase() === address) {
        t = Transform.getOrNull(e)
        break
      }
    }
  }
  if (!t) return envOrigin(Math.max(0, cs.game))
  const fwd = Vector3.rotate(Vector3.Forward(), t.rotation)
  const right = Vector3.rotate(Vector3.Right(), t.rotation)
  return Vector3.create(
    t.position.x + fwd.x * C.HAND_FORWARD + right.x * C.HAND_RIGHT,
    t.position.y + C.HAND_HEIGHT,
    t.position.z + fwd.z * C.HAND_FORWARD + right.z * C.HAND_RIGHT
  )
}

function makeProxy(letter: string): Entity {
  const e = engine.addEntity()
  Transform.create(e, { scale: Vector3.scale(Vector3.One(), C.CUBE_SCALE) })
  GltfContainer.create(e, { src: modelFor(letter), invisibleMeshesCollisionMask: 0, visibleMeshesCollisionMask: 0 })
  return e
}

function dropProxy(c: ClientCube) {
  if (!c.proxy) return
  for (const [slot, e] of placedProxy) if (e === c.proxy) placedProxy.delete(slot)
  engine.removeEntity(c.proxy)
  c.proxy = null
}

function removeSmooth(entity: Entity, c: ClientCube) {
  if (c.smooth) {
    engine.removeEntity(c.smooth)
    c.smooth = null
    setCubeHidden(entity, false)
  }
}

function enterMode(entity: Entity, c: ClientCube, mode: string, holder: string, slot: number, quiet = false) {
  // a cube you threw away lands where your copy of it is; cubenet.ts then glides it to the server's spot
  if (c.mode === 'tossing' && mode === 'free' && c.proxy) {
    const p = Transform.get(c.proxy)
    const tr = Transform.getMutable(entity)
    tr.position = Vector3.create(p.position.x, p.position.y, p.position.z)
    tr.rotation = p.rotation
  }
  // a grab the server refused never really happened: just end the carry pose, no throw
  if (c.mode === 'held' && c.holder === cs.myAddress && mode === 'free') quiet ? stopHoldEmoteQuietly() : stopHoldEmote()
  // someone else won the race for this cube (your guessed grab lost): end your carry pose without a throw. Your own
  // throws (flying / tossing) are left out: throwAtFrame / tossHeld play the one-shot that replaces the loop.
  if (c.mode === 'held' && c.holder === cs.myAddress && mode === 'held' && holder !== cs.myAddress) stopHoldEmoteQuietly()
  removeSmooth(entity, c)
  c.lastPos = null
  dropProxy(c)
  c.mode = mode
  c.holder = holder
  c.slot = slot
  c.t = 0
  if (mode === 'held') {
    c.proxy = makeProxy(c.letter)
    const t = Transform.getMutable(c.proxy)
    t.parent = anchorFor(holder)
    t.position = Vector3.create(C.CARRY_OFFSET.x, C.CARRY_OFFSET.y, C.CARRY_OFFSET.z)
    t.scale = Vector3.scale(Vector3.One(), C.HOLD_SCALE)
    if (holder === cs.myAddress) {
      playHoldEmote()
      playSfx(SFX.grab)
    }
  } else if (mode === 'tossing') {
    c.proxy = makeProxy(c.letter)
    c.tossVel = null
    Transform.getMutable(c.proxy).position = handPos(holder)
  } else if (mode === 'flying') {
    c.proxy = makeProxy(c.letter)
    c.from = handPos(holder)
    c.length = wordLength
    Transform.getMutable(c.proxy).position = anchorStart(c)
  } else if (mode === 'placed') {
    c.proxy = makeProxy(c.letter)
    placedProxy.set(slot, c.proxy)
    const t = Transform.getMutable(c.proxy)
    t.position = slotPosition(slot, wordLength)
    t.rotation = Quaternion.fromEulerDegrees(0, C.PLACED_YAW, C.PLACED_ROLL)
  }
}

function anchorStart(c: ClientCube): Vector3 {
  return Vector3.create(c.from.x, c.from.y, c.from.z)
}

// Free cubes arrive as sparse snapshots. While a cube is moving, show a local copy that chases the latest snapshot
// (plus a short extrapolation along its velocity) and hide the real one; when it settles, swap back.
function smoothFree(entity: Entity, c: ClientCube, dt: number) {
  const tr = Transform.getOrNull(entity)
  if (!tr) return
  const p = tr.position
  c.sinceSnap += dt
  if (!c.lastPos) {
    c.lastPos = Vector3.create(p.x, p.y, p.z)
    return
  }
  const dx = p.x - c.lastPos.x
  const dy = p.y - c.lastPos.y
  const dz = p.z - c.lastPos.z
  const moved = Math.sqrt(dx * dx + dy * dy + dz * dz)
  if (moved > 0.002) {
    const span = Math.max(c.sinceSnap, 1 / 60)
    c.vel = moved > 3 ? Vector3.Zero() : Vector3.create(dx / span, dy / span, dz / span)
    c.lastPos = Vector3.create(p.x, p.y, p.z)
    c.sinceSnap = 0
    c.idle = 0
    if (!c.smooth) {
      c.smooth = makeProxy(c.letter)
      const t = Transform.getMutable(c.smooth)
      t.position = Vector3.create(p.x - dx, p.y - dy, p.z - dz) // where the cube was a moment ago
      t.rotation = tr.rotation
      setCubeHidden(entity, true)
    } else if (moved > 3) {
      Transform.getMutable(c.smooth).position = Vector3.create(p.x, p.y, p.z) // teleport: no gliding
    }
  } else {
    c.idle += dt
  }
  if (!c.smooth) return
  if (c.idle > 0.5) {
    removeSmooth(entity, c)
    return
  }
  const lead = Math.min(c.sinceSnap, 0.15)
  const k = Math.min(1, dt * 18)
  const t = Transform.getMutable(c.smooth)
  t.position = Vector3.create(
    t.position.x + (c.lastPos.x + c.vel.x * lead - t.position.x) * k,
    t.position.y + (c.lastPos.y + c.vel.y * lead - t.position.y) * k,
    t.position.z + (c.lastPos.z + c.vel.z * lead - t.position.z) * k
  )
  t.rotation = Quaternion.slerp(t.rotation, tr.rotation, k)
}

// A cube of the game you play in (built from the server's messages, cubenet.ts): give it its model (cubemodel.ts) and a
// click target.
function adopt(entity: Entity, letter: string, id: number): ClientCube {
  const model = addCubeModel(entity, letter)
  const hit = engine.addEntity()
  // Child of the cube: the GLB's collider is a 0.5 m box, the parent already carries CUBE_SCALE.
  Transform.create(hit, { parent: entity, scale: Vector3.create(0.5, 0.5, 0.5) })
  MeshCollider.setBox(hit, ColliderLayer.CL_POINTER)
  pointerEventsSystem.onPointerDown(
    { entity: hit, opts: { button: InputAction.IA_POINTER, hoverText: t('hover.grab', { letter: letterArg(letter) }), maxDistance: cs.game === PRACTICE_GAME ? 6 : C.PICKUP_DISTANCE } },
    () => grabCube(id)
  )
  return { mode: 'free', holder: '', slot: -1, letter, proxy: null, t: 0, from: Vector3.Zero(), length: wordLength, lastPos: null, vel: Vector3.Zero(), sinceSnap: 0, idle: 0, smooth: null, hit, hitOn: true, model, falling: false, tossVel: null }
}

let introPile: IntroPile | undefined

// Temporarily detach the visual child so collisions can take it anywhere in the arena.
// The server pose and click target stay untouched. Reparent under black to restore the full synced pose.
function drawIntro(c: ClientCube, pile: IntroPile, origin: Vector3, id: number) {
  const t = Transform.getMutable(c.model)
  t.parent = engine.RootEntity
  const pose = pile.pose(id)
  t.scale = pose ? Vector3.scale(Vector3.One(), C.CUBE_SCALE) : Vector3.Zero()
  if (!pose) return
  t.position = Vector3.create(origin.x + pose.x, origin.y + pose.y, origin.z + pose.z)
  t.rotation = Quaternion.fromEulerDegrees(0, pose.yaw * 180 / Math.PI, 0)
}

// Animate only the visual child. Its parent stays at the network pose and already carries CUBE_SCALE.
function drawFall(c: ClientCube, id: number, age: number | null) {
  if (age === null && !c.falling) return
  c.falling = age !== null
  const offset = age === null ? 0 : dropOffset(id, age)
  const t = Transform.getMutable(c.model)
  t.position.y = (offset ?? 0) / C.CUBE_SCALE
  t.scale = offset === null ? Vector3.Zero() : Vector3.One()
}

// Drop everything this client added for a cube: it was removed, or it belongs to a game you are not in (any more).
function forgetCube(entity: Entity, c: ClientCube) {
  if (c.mode === 'held' && c.holder === cs.myAddress) stopHoldEmote()
  if (c.smooth) engine.removeEntity(c.smooth)
  dropProxy(c)
  pointerEventsSystem.removeOnPointerDown(c.hit)
  engine.removeEntity(c.hit)
  removeCubeModel(entity)
  known.delete(entity)
}

// Thrown away (F), on your screen: in the hand until the release, then off forward at the server's toss speed (TOSS_SPEED,
// TOSS_UP) under gravity, resting on the floor. An approximation: the server's sim also has air drag, bounces and
// friction, so its cube lands a little elsewhere; the hand-over glides from yours to it (cubenet.ts).
function drawToss(c: ClientCube) {
  if (!c.proxy) return
  const t = Transform.getMutable(c.proxy)
  if (c.t < C.THROW_RELEASE_DELAY) {
    t.position = handPos(c.holder)
    c.from = t.position
    return
  }
  if (!c.tossVel) {
    const rot = Transform.getOrNull(engine.PlayerEntity)?.rotation ?? Quaternion.Identity()
    const fwd = Vector3.rotate(Vector3.Forward(), rot)
    c.tossVel = Vector3.create(fwd.x * C.TOSS_SPEED, C.TOSS_UP, fwd.z * C.TOSS_SPEED)
    c.from = handPos(c.holder)
  }
  const k = c.t - C.THROW_RELEASE_DELAY
  const floor = envOrigin(Math.max(0, cs.game)).y + C.FLOOR_Y + C.CUBE_HALF
  const y = c.from.y + c.tossVel.y * k + 0.5 * C.GRAVITY * k * k
  const flying = y > floor
  // once it is down it stops where it landed
  const kx = flying ? k : landTime(c.from.y - floor, c.tossVel.y)
  t.position = Vector3.create(c.from.x + c.tossVel.x * kx, Math.max(floor, y), c.from.z + c.tossVel.z * kx)
  if (flying) t.rotation = Quaternion.fromEulerDegrees(k * 420, k * 240, 0)
}

/** Seconds until something launched upward at vy from height h above the floor touches it. */
function landTime(h: number, vy: number): number {
  const g = -C.GRAVITY
  return (vy + Math.sqrt(Math.max(0, vy * vy + 2 * g * h))) / g
}

export function cubesSystem(dt: number) {
  trackServerClock()
  const remaining = introRemaining()
  const intro = remaining > 0
  if (updateIntroCamera(remaining)) {
    if (introPile?.game !== cs.game) introPile = new IntroPile(cs.game)
    introPile.advance(dt)
  } else {
    introPile = undefined
  }
  const origin = introPile ? envOrigin(cs.game) : undefined
  const seen = new Set<Entity>()
  for (const [entity, data] of engine.getEntitiesWith(CubeData)) {
    let c = known.get(entity)
    // Cubes of other games get no model, no click target and no bookkeeping: you only load the game you play in.
    if (data.game !== cs.game) {
      if (c) forgetCube(entity, c)
      continue
    }
    seen.add(entity)
    if (!c) {
      c = adopt(entity, data.letter, data.id)
      known.set(entity, c)
    }
    if (data.mode !== c.mode || data.holder !== c.holder || data.slot !== c.slot) enterMode(entity, c, data.mode, data.holder, data.slot, takeUndone(data.id))
    if (introPile && origin && c.mode === 'free') {
      drawIntro(c, introPile, origin, data.id)
      c.falling = 'intro'
    } else {
      if (c.falling === 'intro') {
        Transform.createOrReplace(c.model, { parent: entity })
        c.falling = false
      }
      // Later rounds and rerolls keep their short drop without taking over the camera.
      const age = !intro && c.mode === 'free' ? dropAge(data.id, data.born) : null
      drawFall(c, data.id, age)
    }

    c.t += dt
    const predicted = isPredicted(entity)
    const hitOn = c.mode === 'free' && !predicted && !c.falling && !intro
    if (hitOn !== c.hitOn) {
      c.hitOn = hitOn
      // Remove the collider rather than setBox(CL_NONE): setBox drops a 0 mask, and a MeshCollider without a mask
      // defaults to POINTER | PHYSICS, i.e. a solid box the server drags into you while you push the cube.
      if (hitOn) MeshCollider.setBox(c.hit, ColliderLayer.CL_POINTER)
      else MeshCollider.deleteFrom(c.hit)
    }
    if (c.mode === 'free' && C.SMOOTH_FREE_CUBES && !predicted && !c.falling && !intro) smoothFree(entity, c, dt)
    if (c.mode === 'tossing' && c.proxy) drawToss(c)
    if (c.mode === 'flying' && c.proxy) {
      const delay = C.THROW_RELEASE_DELAY
      const u = Math.max(0, Math.min(1, (c.t - delay) / C.THROW_FLIGHT_TIME))
      const to = slotPosition(c.slot, c.length || wordLength)
      const t = Transform.getMutable(c.proxy)
      if (c.t < delay) {
        t.position = handPos(c.holder) // still in the hand until the throw releases
        c.from = t.position
      } else {
        t.position = Vector3.create(
          c.from.x + (to.x - c.from.x) * u,
          c.from.y + (to.y - c.from.y) * u + Math.sin(Math.PI * u) * C.THROW_ARC_HEIGHT,
          c.from.z + (to.z - c.from.z) * u
        )
        t.rotation = Quaternion.fromEulerDegrees((1 - u) * 360, C.PLACED_YAW + (1 - u) * 360, C.PLACED_ROLL)
      }
    }
  }

  // cubes the server removed
  for (const [entity, c] of Array.from(known.entries())) if (!seen.has(entity)) forgetCube(entity, c)
}
