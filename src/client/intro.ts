// One local camera per client, driven by the same clock as the falling letters.
import { engine, Entity, InputModifier, MainCamera, Transform, VirtualCamera } from '@dcl/sdk/ecs'
import { Quaternion, Vector3 } from '@dcl/sdk/math'
import { INTRO_SECONDS } from '../config'
import { envOrigin } from '../shared/env'
import { cs } from './state'

let camera: Entity | undefined
// Seconds before play unlocks. Cover the entire camera transition, including a frame before the cut.
const FADE_START = 0.85
const BLACK = 0.6
const HANDOFF = 0.55
const REVEAL = 0.2
const BLEND = 0.25
let previousInput: ReturnType<typeof InputModifier.get> | undefined

/** True while the local physics pile should be visible, until the cut under black. */
export function updateIntroCamera(remaining: number): boolean {
  const current = MainCamera.getOrNull(engine.CameraEntity)?.virtualCameraEntity
  if (remaining <= 0 || cs.tutorialActive || !cs.inGame || (current && current !== camera)) {
    if (cs.introOpacity == null) return false
    cs.introOpacity = null
    if (current === camera) MainCamera.getMutable(engine.CameraEntity).virtualCameraEntity = undefined
    if (!cs.tutorialActive) {
      if (previousInput) InputModifier.createOrReplace(engine.PlayerEntity, previousInput)
      else InputModifier.deleteFrom(engine.PlayerEntity)
    }
    return false
  }

  // A late join during the handoff already has the player camera.
  if (remaining <= HANDOFF && cs.introOpacity == null) return false
  const starting = cs.introOpacity == null
  cs.introOpacity = Math.max(0, Math.min(1, (FADE_START - remaining) / (FADE_START - BLACK), remaining / REVEAL))
  if (remaining <= HANDOFF) {
    if (current === camera) MainCamera.getMutable(engine.CameraEntity).virtualCameraEntity = undefined
    return false
  }

  if (camera === undefined) {
    camera = engine.addEntity()
    Transform.create(camera, {})
    VirtualCamera.create(camera, { fov: 65, defaultTransition: { transitionMode: VirtualCamera.Transition.Time(BLEND) } })
  }
  if (starting) {
    previousInput = InputModifier.getOrNull(engine.PlayerEntity) ?? undefined
    InputModifier.createOrReplace(engine.PlayerEntity, { mode: InputModifier.Mode.Standard({ disableAll: true }) })
    MainCamera.createOrReplace(engine.CameraEntity, { virtualCameraEntity: camera })
  }

  // Sweep along the inside of the arena wall, following the rain down to the stage.
  const u = Math.max(0, 1 - remaining / INTRO_SECONDS)
  const progress = u * u * (3 - 2 * u)
  const angle = (progress - 0.5) * 0.65
  const o = envOrigin(cs.game)
  const t = Transform.getMutable(camera)
  t.position = Vector3.create(o.x + 13 * Math.sin(angle), o.y + 12 - 6 * progress, o.z - 13 * Math.cos(angle))
  t.rotation = Quaternion.fromLookAt(t.position, Vector3.create(o.x, o.y + 7 - 6 * progress, o.z))
  return true
}
