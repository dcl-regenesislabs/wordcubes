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
      assert.ok(impact + first + second <= config.INTRO_SECONDS)
      assert.equal(a.dropOffset(id, config.INTRO_SECONDS), 0)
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
  const ids = Array.from({ length: config.CUBES_PER_ROUND }, (_, i) => 5000 + i)
  pile.advance(1 / 30)
  assert.equal(ids.filter(id => pile.pose(id)).length, 40)
  pile.advance(5)
  assert.equal(ids.filter(id => pile.pose(id)).length, 160, 'a long frame costs at most three physics steps')
  for (let i = 0; i < 4; i++) pile.advance(1 / 30)
  const start = ids.map(id => pile.pose(id))
  assert.ok(start.every(Boolean))
  let previous = start
  const rebounds = new Set()
  for (let i = 0; i < 80; i++) {
    pile.advance(1 / 30)
    const poses = ids.map(id => pile.pose(id))
    poses.forEach((p, j) => {
      if (p.y > previous[j].y + 0.02) rebounds.add(j)
    })
    previous = poses
  }
  assert.ok(rebounds.size > 50)
  assert.ok(previous.some((p, i) => Math.abs(p.yaw - start[i].yaw) > 0.1))
  assert.ok(previous.some((p, i) => Math.hypot(p.x - start[i].x, p.z - start[i].z) > 0.5))
  for (let i = ids.length - 1; i >= 0; i--) assert.deepEqual(pile.pose(ids[i]), previous[i])
})

test('only the letter model moves during the shot and it reattaches at blackout', () => {
  const cs = { game: 1 }
  const cube = { id: 7, game: 1, letter: 'A', mode: 'free', holder: '', slot: -1, born: 1000 }
  const origin = { x: 100, y: 20, z: 0 }
  let model = { parent: 12 }
  let remaining = 3
  const noop = () => {}
  const { cubesSystem } = loadTs('src/client/cubes.ts', {
    '@dcl/sdk/ecs': {
      engine: { RootEntity: 0, getEntitiesWith: () => [[12, cube]], addEntity: () => 14 },
      Transform: {
        create: noop,
        getMutable: e => { assert.equal(e, 13); return model },
        createOrReplace: (e, value) => { assert.equal(e, 13); model = value }
      },
      MeshCollider: { setBox: noop, deleteFrom: noop }, ColliderLayer: {}, InputAction: {},
      pointerEventsSystem: { onPointerDown: noop }
    },
    '@dcl/sdk/math': {
      Vector3: { create: (x, y, z) => ({ x, y, z }), Zero: noop, One: noop, scale: (_, n) => n },
      Quaternion: { fromEulerDegrees: (_, yaw) => yaw }
    },
    '../config': config, '../shared/tutorial': {}, './i18n': { t: noop }, '../shared/i18n': { letterArg: noop },
    '../shared/schemas': {}, '../shared/messages': {}, './arena': {}, '../shared/env': { envOrigin: () => origin },
    './emotes': {}, './actions': {}, './cubenet': {}, './state': { cs }, './audio': {}, './predict': { isPredicted: () => false },
    './gamestate': { trackServerClock: noop, introRemaining: () => remaining, dropAge: () => null },
    './intro': { updateIntroCamera: t => t > 0.55 },
    './introPile': { IntroPile: class { advance() {} pose() { return { x: 5, y: 8, z: 1, yaw: Math.PI } } } },
    './cubemodel': { addCubeModel: () => 13 }
  })
  cubesSystem(1 / 30)
  assert.equal(model.parent, 0)
  assert.deepEqual(model.position, { x: 105, y: 28, z: 1 })
  assert.equal(model.rotation, 180)
  remaining = 0.55
  cubesSystem(1 / 30)
  assert.deepEqual({ ...model }, { parent: 12 })
  remaining = 0
  cubesSystem(1 / 30)
  assert.equal(model.parent, 12)
})
