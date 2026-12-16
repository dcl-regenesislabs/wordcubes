// One local camera per client, driven by the same clock as the falling letters.
import { engine, Entity, InputModifier, MainCamera, Transform, VirtualCamera } from '@dcl/sdk/ecs'
import { Quaternion, Vector3 } from '@dcl/sdk/math'
import { INTRO_SECONDS } from '../config'
import { envOrigin } from '../shared/env'
import { cs } from './state'

let camera: Entity | undefined
let playing = false
let previousInput: ReturnType<typeof InputModifier.get> | undefined

export function updateIntroCamera(remaining: number) {
  const current = MainCamera.getOrNull(engine.CameraEntity)?.virtualCameraEntity
  if (remaining <= 0 || cs.tutorialActive || !cs.inGame || (current && current !== camera)) {
    if (!playing) return
    playing = false
    if (current === camera) MainCamera.getMutable(engine.CameraEntity).virtualCameraEntity = undefined
    if (!cs.tutorialActive) {
      if (previousInput) InputModifier.createOrReplace(engine.PlayerEntity, previousInput)
      else InputModifier.deleteFrom(engine.PlayerEntity)
    }
    return
  }

  if (camera === undefined) {
    camera = engine.addEntity()
    Transform.create(camera, {})
    VirtualCamera.create(camera, { fov: 65, defaultTransition: { transitionMode: VirtualCamera.Transition.Time(0.25) } })
  }
  if (!playing) {
    previousInput = InputModifier.getOrNull(engine.PlayerEntity) ?? undefined
    InputModifier.createOrReplace(engine.PlayerEntity, { mode: InputModifier.Mode.Standard({ disableAll: true }) })
    MainCamera.createOrReplace(engine.CameraEntity, { virtualCameraEntity: camera })
    playing = true
  }

  // Sweep along the inside of the arena wall, following the rain down to the stage.
  const u = Math.max(0, 1 - remaining / INTRO_SECONDS)
  const progress = u * u * (3 - 2 * u)
  const angle = (progress - 0.5) * 0.65
  const o = envOrigin(cs.game)
  const t = Transform.getMutable(camera)
  t.position = Vector3.create(o.x + 13 * Math.sin(angle), o.y + 12 - 6 * progress, o.z - 13 * Math.cos(angle))
  t.rotation = Quaternion.fromLookAt(t.position, Vector3.create(o.x, o.y + 7 - 6 * progress, o.z))
}
