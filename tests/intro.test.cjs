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
