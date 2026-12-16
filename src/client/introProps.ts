// No CubeData, network IDs, click targets or sync components. These props exist only in the camera shot.
import { engine, Entity, Transform, GltfContainer } from '@dcl/sdk/ecs'
import { Quaternion, Vector3 } from '@dcl/sdk/math'
import { CUBE_SCALE } from '../config'
import { envOrigin } from '../shared/env'
import { ALPHABETS } from '../shared/lang'
import { modelFor } from '../shared/schemas'
import { IntroPile } from './introPile'

const DEG = 180 / Math.PI
const props: Entity[] = []
let pile: IntroPile | undefined

export function drawIntroPile(game: number | null, dt: number) {
  if (pile && pile.game !== game) {
    for (const prop of props) engine.removeEntity(prop)
    props.length = 0
    pile = undefined
  }
  if (game === null) return
  if (!pile) pile = new IntroPile(game)
  pile.advance(dt)

  const o = envOrigin(game)
  for (let i = 0; i < pile.count; i++) {
    if (i === props.length) {
      const prop = engine.addEntity()
      const letter = ALPHABETS.en[Math.floor(Math.random() * ALPHABETS.en.length)]
      Transform.create(prop, { scale: Vector3.scale(Vector3.One(), CUBE_SCALE) })
      GltfContainer.create(prop, { src: modelFor(letter), invisibleMeshesCollisionMask: 0, visibleMeshesCollisionMask: 0 })
      props.push(prop)
    }
    const pose = pile.pose(i)
    const t = Transform.getMutable(props[i])
    t.position = Vector3.create(o.x + pose.x, o.y + pose.y, o.z + pose.z)
    t.rotation = Quaternion.fromEulerDegrees(pose.pitch * DEG, pose.yaw * DEG, pose.roll * DEG)
  }
}
