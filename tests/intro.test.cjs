const { test } = require('node:test')
const assert = require('node:assert/strict')
const { loadTs } = require('./load-ts.cjs')

const config = loadTs('src/config.ts')

test('clients sample two diminishing bounces and reach the synced pose even after skipped frames', () => {
  let now = 1000
  const game = { game: 0, heartbeat: now, introUntil: 0 }
  const view = () => loadTs('src/client/gamestate.ts', {
    '@dcl/sdk/ecs': { engine: { getEntitiesWith: () => [[1, game]] } },
    '../shared/schemas': {}, './state': { cs: { game: 0 } }, '../config': config
  })
  const original = Date.now
  Date.now = () => now
  try {
    const a = view()
    const b = view()
    a.trackServerClock()
    b.trackServerClock()
    game.heartbeat = now = 3000
    a.trackServerClock()
    b.trackServerClock()
    const born = now
    game.introUntil = born + Math.ceil(config.INTRO_SECONDS * 1000)
    for (let id = 1; id <= config.CUBES_PER_ROUND; id++) {
      const { delay, fall } = a.dropPlan(id)
      const impact = delay + fall
      const [first, second] = config.DROP_BOUNCES
      assert.equal(a.dropOffset(id, 0), null)
      assert.ok(a.dropOffset(id, impact) < 1e-10)
      const peak = a.dropOffset(id, impact + first / 2)
      const smaller = b.dropOffset(id, impact + first + second / 2)
      assert.ok(peak > smaller && smaller > 0)
      assert.equal(peak, b.dropOffset(id, impact + first / 2))
      assert.ok(impact + first + second <= config.MAX_DROP_SECONDS)
      assert.equal(a.dropOffset(id, config.MAX_DROP_SECONDS), 0)
    }
    assert.ok(a.introRemaining() > 0)
    now = game.introUntil
    assert.equal(b.introRemaining(), 0)
    assert.equal(b.dropAge(1, born), null)
  } finally {
    Date.now = original
  }
})

test('the local shot releases input and camera on completion or early exit and skips an ongoing game', () => {
  const cs = { game: 0, inGame: true }
  let main = {}
  const previous = { mode: 'previous' }
  let input = previous
  const pose = {}
  const { updateIntroCamera } = loadTs('src/client/intro.ts', {
    '@dcl/sdk/ecs': {
      engine: { addEntity: () => 42 },
      Transform: { create() {}, getMutable: () => pose },
      VirtualCamera: { create() {}, Transition: { Time: t => t } },
      MainCamera: { getOrNull: () => main, getMutable: () => main, createOrReplace: (_, v) => { main = v } },
      InputModifier: { Mode: { Standard: v => v }, getOrNull: () => input, createOrReplace: (_, v) => { input = v } }
    },
    '@dcl/sdk/math': { Vector3: { create: (x, y, z) => ({ x, y, z }) }, Quaternion: { fromLookAt: () => ({}) } },
    '../config': config, './state': { cs }, '../shared/env': { envOrigin: () => ({ x: 0, y: 0, z: 0 }) }
  })
  updateIntroCamera(0)
  assert.equal(updateIntroCamera(2), false, 'too late to start another drop')
  assert.equal(main.virtualCameraEntity, undefined)
  for (const leave of [false, true]) {
    updateIntroCamera(config.INTRO_SECONDS)
    assert.equal(main.virtualCameraEntity, 42)
    assert.equal(input.mode.disableAll, true)
    const height = pose.position.y
    updateIntroCamera(1)
    assert.ok(pose.position.y < height)
    assert.equal(cs.introOpacity, 0)
    updateIntroCamera(0.72)
    assert.ok(cs.introOpacity > 0 && cs.introOpacity < 1)
    updateIntroCamera(0.6)
    assert.equal(cs.introOpacity, 1)
    assert.equal(main.virtualCameraEntity, 42)
    if (!leave) {
      updateIntroCamera(0.55)
      assert.equal(main.virtualCameraEntity, undefined)
      assert.equal(cs.introOpacity, 1)
      updateIntroCamera(0.3)
      assert.equal(cs.introOpacity, 1)
      updateIntroCamera(0.1)
      assert.equal(cs.introOpacity, 0.5)
      assert.equal(input.mode.disableAll, true)
    }
    cs.inGame = !leave
    updateIntroCamera(leave ? 0.5 : 0)
    assert.equal(main.virtualCameraEntity, undefined)
    assert.equal(input, previous)
    assert.equal(cs.introOpacity, null)
  }
})

test('opening physics staggers the rain, bounces, spins and scatters cubes without networking', () => {
  const physics = loadTs('src/sim/physics.ts')
  const world = loadTs('src/shared/world.ts', { '../config': config, './env': {} })
  const { IntroPile } = loadTs('src/client/introPile.ts', {
    '../config': config, '../shared/world': world, '../sim/physics': physics
  })
  const pile = new IntroPile(0)
  const ids = Array.from({ length: config.CUBES_PER_ROUND }, (_, i) => i)
  pile.advance(1 / 30)
  assert.equal(pile.count, 40)
  pile.advance(5)
  assert.equal(pile.count, 160, 'a long frame costs at most three physics steps')
  for (let i = 0; i < 4; i++) pile.advance(1 / 30)
  const start = ids.map(id => pile.pose(id))
  assert.ok(start.every(Boolean))
  let previous = start
  const rebounds = new Set()
  for (let i = 0; i < 80; i++) {
    pile.advance(1 / 30)
    const poses = ids.map(id => pile.pose(id))
    poses.forEach((p, j) => {
      assert.ok(Math.hypot(p.x, p.z) >= config.STAGE_RADIUS + config.CUBE_HALF * Math.sqrt(3),
        'even a tilted corner clears the stage')
      if (p.y > previous[j].y + 0.02) rebounds.add(j)
    })
    previous = poses
  }
  assert.ok(rebounds.size > 50)
  const moved = previous.filter((p, i) => Math.hypot(p.x - start[i].x, p.z - start[i].z) > 0.5)
  const tumbled = previous.filter((p, i) => Math.abs(p.pitch - start[i].pitch) > 0.5 &&
    Math.abs(p.roll - start[i].roll) > 0.5 && Math.abs(p.yaw - start[i].yaw) > 0.1)
  assert.ok(moved.length > 180, 'most cubes scatter at least half a metre')
  assert.ok(tumbled.length > 120, 'visible rotations on all three axes')
  for (let i = ids.length - 1; i >= 0; i--) assert.deepEqual(pile.pose(ids[i]), previous[i])

  // The camera should still be clear after the visible rebounds have died out.
  for (let frame = 88; frame < Math.floor((config.INTRO_SECONDS - 0.85) * 30); frame++) {
    pile.advance(1 / 30)
    const poses = ids.map(id => pile.pose(id))
    if (frame >= 150) {
      const moving = poses.filter((p, i) => Math.abs(p.y - previous[i].y) > 0.04 ||
        Math.abs(p.pitch - previous[i].pitch) + Math.abs(p.roll - previous[i].roll) > 0.05)
      assert.ok(moving.length < 15, 'at least 95% settled before the fade')
    }
    previous = poses
  }
  for (const p of previous) {
    const r = Math.hypot(p.x, p.z)
    assert.ok(r > config.STAGE_RADIUS + config.CUBE_HALF * Math.SQRT2)
    assert.ok(r + config.CUBE_RADIUS + config.PLAYER_RADIUS < config.GAME_SPAWN_RADIUS)
  }
  const onFace = angle => Math.abs(Math.sin(2 * angle)) < 0.05
  assert.ok(previous.filter(p => onFace(p.pitch) && onFace(p.roll)).length > 280)
})

test('the entire shot plays without a single game cube and disposes all props under black', () => {
  const physics = loadTs('src/sim/physics.ts')
  const world = loadTs('src/shared/world.ts', { '../config': config, './env': {} })
  const introPile = loadTs('src/client/introPile.ts', {
    '../config': config, '../shared/world': world, '../sim/physics': physics
  })
  let next = 0
  const models = new Map()
  const transforms = new Map()
  const { drawIntroPile } = loadTs('src/client/introProps.ts', {
    '@dcl/sdk/ecs': {
      engine: { addEntity: () => ++next, removeEntity: e => { models.delete(e); transforms.delete(e) } },
      Transform: { create: (e, t) => transforms.set(e, t), getMutable: e => transforms.get(e) },
      GltfContainer: { create: (e, g) => models.set(e, g) }
    },
    '@dcl/sdk/math': {
      Vector3: { create: (x, y, z) => ({ x, y, z }), One: () => ({}), scale: (_, n) => n },
      Quaternion: { fromEulerDegrees: (pitch, yaw, roll) => ({ pitch, yaw, roll }) }
    },
    '../config': config, '../shared/env': { envOrigin: () => ({ x: 100, y: 20, z: 0 }) },
    '../shared/lang': loadTs('src/shared/lang.ts'), '../shared/schemas': { modelFor: letter => letter },
    './introPile': introPile
  })
  for (let i = 0; i < 8; i++) drawIntroPile(1, 1 / 30)
  assert.equal(models.size, config.CUBES_PER_ROUND)
  for (const [id, model] of models) {
    assert.match(model.src, /^[A-Z]$/)
    assert.equal(model.visibleMeshesCollisionMask, 0)
    assert.ok(transforms.get(id).position.x > 85)
  }
  const tilting = [...transforms.values()].filter(t => Math.abs(t.rotation.pitch) > 5 && Math.abs(t.rotation.roll) > 5)
  assert.ok(tilting.length > 150, 'pitch and roll reach the rendered models')
  drawIntroPile(null, 1 / 30)
  assert.equal(models.size, 0)
  assert.equal(transforms.size, 0)
  drawIntroPile(2, 1 / 30)
  assert.equal(models.size, 40, 'next room starts from scratch')
  drawIntroPile(null, 1 / 30)
  assert.equal(models.size, 0)
})

test('a resting off-centre cube stops sliding in the shot but gameplay still clears the stack', () => {
  const physics = loadTs('src/sim/physics.ts')
  const world = loadTs('src/shared/world.ts', { '../config': config, './env': {} })
  const { IntroPile } = loadTs('src/client/introPile.ts', {
    '../config': config, '../shared/world': world, '../sim/physics': physics
  })
  const shot = new IntroPile(0)
  for (let i = 0; i < 135; i++) shot.advance(1 / 30)
  function slide(params) {
    const w = physics.createWorld(params)
    const base = physics.addBody(w, 8, config.CUBE_HALF, 0)
    const top = physics.addBody(w, 8.3, 3 * config.CUBE_HALF, 0)
    base.yaw = top.yaw = 0
    base.asleep = true
    for (let i = 0; i < 30; i++) physics.step(w, 1 / 30)
    return top.x - 8.3
  }
  assert.equal(slide(shot.world.params), 0)
  assert.ok(slide(world.worldParams()) > 0.3)
})
