const { test } = require('node:test')
const assert = require('node:assert/strict')
const { loadTs, loadI18n } = require('./load-ts.cjs')

// The platform module talks to the SDK: stub the canvas it reads and the renderer it drives.
function sdkStubs(canvasInfo, rendererCalls = []) {
  return {
    '~system/Runtime': { getExplorerInformation: async () => ({ platform: 'desktop' }) },
    '@dcl/sdk/ecs': { engine: { RootEntity: 0, addSystem() {} }, UiCanvasInformation: { getOrNull: () => canvasInfo } },
    '@dcl/sdk/react-ecs': { ReactEcsRenderer: { setUiRenderer: (render, options) => rendererCalls.push(options) } }
  }
}

// phone: true/false; canvas: the screen the explorer reports (pixels), defaults to the virtual canvas at pixel ratio 1
function harness(phone, canvas, opts = {}) {
  // the HUD under test is the real one, whatever the dev-only UI preview flag is set to
  const config = { ...loadTs('src/config.ts'), UI_PREVIEW: false }
  const state = loadTs('src/client/state.ts', { '../config': config })
  const info = canvas ?? (phone ? { width: 1600, height: 720, devicePixelRatio: 1 } : { width: 1920, height: 1080, devicePixelRatio: 1 })
  const platform = loadTs('src/client/ui/platform.ts', sdkStubs(info))
  platform.forceMobile(phone)
  const createElement = (type, props, ...children) => ({ type, props: props || {}, children: children.flat() })
  const react = { default: { createElement }, UiEntity: 'UiEntity', Label: 'Label' }
  const noop = () => {}
  let currentGame = null
  const tutorialStarts=[]
  // opts.realTheme: the real cards, buttons, coin and labels (a crash inside them would freeze the scene in-world)
  const theme = opts.realTheme
    ? loadTs('src/client/ui/theme.tsx', { '@dcl/sdk/react-ecs': react, '@dcl/sdk/math': { Color4: { create: (r, g, b, a) => ({ r, g, b, a }) } }, './platform': platform, '../audio': { SFX: {}, playSfx() {} } })
    : { PAL: {}, Frame: 'Frame', OutlineLabel: 'OutlineLabel', PillButton: 'PillButton',
      LetterTile: 'LetterTile', CoinIcon: 'CoinIcon', c: noop, darken: x => x, lighten: x => x, OUTLINE: {}, hovered: {}, hover: () => ({}),
      clamp: (n, min, max) => Math.min(max, Math.max(min, n)) }
  const netMon = { allowed: false, open: false }
  const netstats = { netMon, toggleNetMonitor: () => { if (netMon.allowed) netMon.open = !netMon.open } }
  const hud = loadTs('src/client/ui/hud.tsx', {
    '@dcl/sdk/react-ecs': react, '@dcl/sdk/ecs': { engine: { getEntitiesWith: () => currentGame ? [[0, currentGame]] : [] } },
    '../../shared/schemas': {}, '../gamestate': { myState: () => currentGame || undefined, boardText: () => '' }, '../state': state, '../cubes': { heldLetter: () => opts.held || '' },
    '../netstats': netstats, '../tutorial': { startTutorial: () => tutorialStarts.push(true) },
    '../../ui/TutorialOverlay': { CubbyStrip: 'CubbyStrip', NameTab: 'NameTab', CartoonButton: 'CartoonButton', BUTTON_ASPECT: 2.6 },
    '../../config': config, '../../shared/messages': { room: { send: noop } },
    '../lobby': { returnToLobby: noop, gameLang: () => '' }, '../../shared/lang': loadTs('src/shared/lang.ts'),
    '../i18n': { t: (key, args) => loadI18n().format('en', key, args, phone), uiLang: () => 'en', pickUiLang: noop }, './flags': { Flag: 'Flag' }, '../arena': { clickSlot: opts.clickSlot }, './platform': platform,
    '../audio': { SFX: {}, playSfx: noop, onItems: noop, onProfileLoaded: noop, talkSfx: noop },
    './theme': theme, './debug': { dbg: { screen: 'game' }, debugWord: () => ({ answer: 'PARIS', question: 'Capital of France?' }) }, './rank': loadTs('src/client/ui/rank.ts', { '../../config': config }), '../ranktags': {}, '@dcl/sdk/players': {},
    '../../../assets/scene/entity-names': {}
  }, 'exports.testing = { WordPanel, SidePanel, ItemBar, VoteScreen, BottomArea, LockoutBanner, snapshot: () => ({ seenRound, prev, prevPhase, failAt, winAt, lastDifficulty, levelAt, myVote, votedRound }) }')
  return { tutorialStarts, hud: hud.testing, module: hud, config, state, platform, react, theme, netstats, setGame: g => { currentGame = g } }
}

const longGame = { phase: 'playing', length: 14, masked: '_'.repeat(14), question: 'A long question '.repeat(10), hint: '', frozen: 0, difficulty: 1 }

// Every mobile case: a 14-letter word and all four items, at pixel ratio 1 (the tightest canvas) and on a real phone.
for (const [name, canvas] of [['pixel ratio 1', undefined], ['a 2400x1080 phone at pixel ratio 3', { width: 2400, height: 1080, devicePixelRatio: 3 }]]) {
  test(`mobile HUD fits on ${name}: one slim top bar, clear of the app buttons and native controls`, () => {
    const h = harness(true, canvas)
    Object.assign(h.state.cs.items, { wildcard: 1, freeze: 1, reroll: 1, bomb: 1 })
    const { w, h: height } = h.platform.view()
    for (const g of [longGame, { ...longGame, length: 3, masked: '___', question: 'A pet?' }]) {
      const L = h.module.hudLayout(g)
      assert.ok(L.rowW <= L.panelW, 'the tiles fit in the bar')
      assert.equal(L.left + L.panelW, w, 'the bar reaches the device safe-area edge without an extra margin')
      if (g.length === 3) assert.ok(L.left > w / 2, 'short words leave the centre clear')
      assert.ok(L.left >= Math.round(w * h.config.MOBILE_APP_BUTTONS_RIGHT), 'the bar starts right of the app buttons at the top left')
      assert.ok(L.barH <= Math.round(height * 0.12), 'the bar is one slim row')
      assert.equal(L.top, Math.round(height * h.config.MOBILE_TOP_BAR_TOP), 'bar aligns with the native top row')
      assert.equal(L.barH, Math.round(height * h.config.MOBILE_TOP_BAR_HEIGHT), 'bar matches the native button height')
      const word = h.hud.WordPanel({ g })
      assert.equal(word.props.pad.left, L.clueLeft, 'the layer starts at the wider of the bar and the question panel')
      assert.ok(L.clueLeft <= L.left, 'the question panel is at least as wide as the bar')
      assert.ok(L.clueLeft >= Math.round(w * h.config.MOBILE_APP_BUTTONS_RIGHT), 'the question panel stays right of the app buttons')
      assert.equal(word.props.pad.right, L.reserve)
      const bar = word.children[0]
      assert.equal(bar.props.dir, 'row', 'time and level | tiles | coins on one row')
      assert.equal(bar.props.width, L.panelW)
      const clue = word.children.at(-1)
      assert.equal(clue.type, 'Frame', 'the question sits on a cream panel under the bar, not as bare text over the world (#98)')
      assert.equal(clue.props.width, L.clueW, 'the question panel ends at the same right edge as the bar')
      assert.ok([].concat(clue.children)[0].props.fontSize >= h.platform.S(32), 'the question is as big as on desktop')
      assert.ok(clue.props.height <= Math.round(h.platform.S(32) * 1.35 * 3) + h.platform.S(16), 'a very long question stops at three lines')
    }
    // the longest clue in the bank (61 characters) keeps the panel in the top quarter of the screen
    const real = h.hud.WordPanel({ g: { ...longGame, length: 3, masked: '___', question: 'Ave que corre por el desierto, famosa en los dibujos animados' } })
    const Lr = h.module.hudLayout({ length: 3 })
    assert.ok(Lr.top + Lr.barH + h.platform.S(6) + real.children.at(-1).props.height <= Math.round(height * 0.3), 'the question panel stays near the top')
    assert.equal(h.hud.SidePanel({ g: longGame }), null, 'no side column on phones: the stats are in the bar')
    assert.equal(h.hud.ItemBar({ g: longGame }), null, 'phones open the items from a native button')
    const bottom = h.hud.BottomArea()
    assert.ok(bottom.props.pad.bottom >= Math.round(height * 0.08), 'help line starts above the app bottom controls')
    // messages are toasts at the safe-area top left, left of the top bar
    const toast = h.module.Toast({ text: 'Wrong cube! The whole word collapsed.' })
    assert.equal(toast.props.pad.left, 0, 'toast starts at the device safe-area edge without an extra margin')
    const L = h.module.hudLayout(longGame)
    assert.equal(toast.props.pad.top, L.top + L.barH + h.platform.S(24), 'toast sits below the native top row with a gap')
    assert.ok(toast.props.pad.left + toast.children[0].props.width <= Math.min(L.left, L.clueLeft, Lr.clueLeft), 'toast stays left of the top bar and its question panel')
    assert.equal(h.module.Toast({ text: '' }), null)
    // How to play: centred in the free middle, clear of the native buttons on the right and of the top bar
    const card = h.module.HowToPlay().children[0]
    assert.ok(card.props.width <= Math.round(w * 0.52) + 1, 'how to play leaves the native buttons free')
    assert.ok(card.props.height <= Math.round(height * 0.64) + 1, 'how to play stays under the top bar')
    h.state.cs.dialog = { name: 'Lexi', pages: ['Ranks go from Letter to Author.'], page: 0 }
    for (const [name, panel] of [['shop', h.module.ShopPanel()], ['NPC dialog', h.module.NpcDialog()]]) {
      const frame = panel.children[0]
      assert.ok(frame.props.width <= Math.round(w * 0.52) + 1, `${name} leaves the native buttons free`)
      assert.ok(frame.props.height <= Math.round(height * 0.64) + 1, `${name} stays under the top bar`)
    }
    // the lobby's coins and rank: the same slim bar, in the same place as the game's
    const bar = h.module.LobbyHud() // on phones: <LobbyBar />
    const lobby = bar.type(bar.props)
    assert.equal(lobby.props.pad.left + lobby.children[0].props.width, w, 'lobby bar reaches the device safe-area edge without an extra margin')
    assert.equal(lobby.props.pad.top, L.top)
    assert.equal(lobby.children[0].props.height, L.barH, 'lobby and game bars have the same height')
    assert.equal(lobby.children[0].props.dir, 'row')
    // the desktop keys in server texts become the native buttons' icons; the letter in your hand stays a letter
    const pieces = h.module.toastPieces('That letter is needed. Place it or throw it back with F.')
    assert.ok(pieces.at(-1).icon.endsWith('cartoon-toss.png') && pieces.at(-1).after === '.')
    const held = h.module.toastPieces('Holding E. Click a frame to throw it, E to break, F to throw away.')
    assert.equal(held[1].text, 'E.', 'Holding E. is the letter, not the break key')
    assert.equal(held[2].text, 'Tap')
    assert.equal(held.filter((p) => p.icon).length, 2)
    assert.equal(h.module.NpcDialog().props.justify, 'flex-end', 'phones: the NPC dialog sits at the bottom like on desktop, between the joystick and the native buttons')
  })
}

test('desktop power-ups are always shown as a 2x2 tile grid under the buttons, greyed out at zero', () => {
  const h = harness(false)
  const g = { phase: 'playing' }
  const render = n => !n || typeof n !== 'object' ? [] : typeof n.type === 'function' ? render(n.type(n.props)) : [n, ...(n.children || []).flatMap(render)]
  const empty = h.hud.ItemBar({ g })
  assert.ok(empty, 'the tiles show even with no power-ups')
  assert.equal(empty.props.uiTransform.flexDirection, 'column')
  assert.equal(empty.props.uiTransform.width, h.platform.S(250))
  const icons = render(empty).filter(n => n.props.key === 'tile-icon')
  assert.equal(icons.length, 4, 'one tile per power-up')
  assert.ok(icons.every(n => n.props.uiTransform.opacity < 1), 'greyed out at zero')
  Object.assign(h.state.cs.items, { wildcard: 2, freeze: 0, reroll: 3, bomb: 1 })
  const tiles = render(h.hud.ItemBar({ g })).filter(n => String(n.props.key).startsWith('item-') && n.props.onMouseDown)
  assert.equal(tiles.length, 4)
  const lit = render(h.hud.ItemBar({ g })).filter(n => n.props.key === 'tile-icon').map(n => n.props.uiTransform.opacity)
  assert.equal(JSON.stringify(lit), JSON.stringify([1, 0.45, 1, 1]))
  // hovering a tile (desktop) names the power-up, even one you have none of
  assert.ok(!render(h.hud.ItemBar({ g })).some(n => n.props.key === 'tile-tooltip'))
  h.theme.hovered['item-freeze'] = true
  const tip = render(h.hud.ItemBar({ g })).filter(n => n.props.key === 'tile-tooltip')
  assert.equal(tip.length, 1)
  assert.ok(render(tip[0]).some(n => n.type === 'Label' && n.props.value === 'Time Freeze'))
  delete h.theme.hovered['item-freeze']
  assert.equal(h.module.hudLayout(g).itemsBeside, false)
  assert.equal(h.hud.ItemBar({ g: { phase: 'vote' } }), null)
})

test('renderer starts on the desktop canvas and switches to the phone canvas once the platform resolves', async () => {
  const calls = []
  const platform = loadTs('src/client/ui/platform.ts', {
    ...sdkStubs({ width: 2400, height: 1080, devicePixelRatio: 2 }, calls),
    '~system/Runtime': { getExplorerInformation: async () => ({ platform: 'mobile' }) }
  })
  platform.setupResponsiveUi(() => null)
  await new Promise((r) => setTimeout(r, 0))
  assert.equal(calls.length, 2)
  // the options come from the scene's own realm: compare as plain data
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [
    { virtualWidth: 1920, virtualHeight: 1080, screenInset: 'none' },
    { virtualWidth: 3200, virtualHeight: 1440, screenInset: 'device' }
  ])
})

test('HUD renders do not mutate animation state or reset a vote; the system advances both', () => {
  const h = harness(false)
  const game = { round: 1, masked: '___', length: 3, question: 'A pet?', hint: '', phase: 'playing', difficulty: 1 }
  h.setGame(game)
  h.module.updateHud()
  const initial = h.hud.snapshot()
  game.masked = 'D__'
  game.phase = 'vote'
  game.difficulty = 2
  h.module.GameHud()
  h.hud.VoteScreen({ g: game })
  h.module.GameHud()
  assert.deepEqual(h.hud.snapshot(), initial, 'rendering new state must not perform transitions')
  h.module.updateHud()
  assert.equal(h.hud.snapshot().prev, 'D__')
  assert.equal(h.hud.snapshot().lastDifficulty, 2)
  const screen = h.hud.VoteScreen({ g: game })
  const sameButton = screen.children[0].children[2].children[1].children[0]
  sameButton.props.onClick()
  assert.equal(h.hud.snapshot().myVote, 0)
  h.module.GameHud()
  h.hud.VoteScreen({ g: game })
  h.module.updateHud()
  assert.equal(h.hud.snapshot().myVote, 0)
  game.round = 2
  h.module.GameHud()
  h.hud.VoteScreen({ g: game })
  assert.equal(h.hud.snapshot().myVote, 0, 'the render must not reset the previous choice')
  h.module.updateHud()
  assert.equal(h.hud.snapshot().myVote, null)
  game.phase = 'playing'
  h.module.updateHud()
  assert.equal(h.hud.snapshot().myVote, null)
})

test('holding a cube expands the mobile word and keeps slot indices and feedback intact (#113)', () => {
  for (const canvas of [undefined, { width: 2400, height: 1080, devicePixelRatio: 3, screenInsetArea: { left: 90, right: 60 } }]) {
    const taps = []
    const opts = { held: '', clickSlot: i => taps.push(i) }
    const h = harness(true, canvas, opts)
    const g = { ...longGame, masked: 'A_____________', hint: '_B____________' }
    h.setGame(g)
    const compact = h.module.hudLayout(g)
    opts.held = 'B'
    h.module.updateHud(0.1)
    const halfway = h.module.hudLayout(g)
    h.module.updateHud(0.1)
    const wide = h.module.hudLayout(g)
    assert.ok(halfway.tile > compact.tile && halfway.tile < wide.tile)
    assert.ok(halfway.rowTop > compact.rowTop && halfway.rowTop < wide.rowTop)
    assert.ok(halfway.rowRight < compact.rowRight && halfway.rowRight > wide.rowRight)
    assert.equal(wide.rowRight, 0)
    assert.ok(wide.tile > compact.tile * 2)
    assert.ok(wide.rowW <= h.platform.view().w * 0.9)
    const panel = h.hud.WordPanel({ g })
    assert.equal(panel.props.pad.left, 0)
    const row = panel.children[1]
    for (const length of [5, 14]) {
      const word = h.hud.WordPanel({ g: { ...g, length } })
      const letters = word.children[1]
      assert.equal(word.props.align, 'flex-end')
      assert.equal(letters.props.uiTransform.justifyContent, 'flex-end')
      assert.equal(letters.children.at(-1).props.margin.right, 0)
      assert.equal(letters.children.at(-1).props.margin.left, wide.gap)
    }
    assert.equal(row.children.length, 14)
    assert.equal(row.children[0].props.onClick, undefined)
    assert.equal(row.children[1].props.letter, 'B')
    assert.equal(row.children[13].props.size, wide.tile)
    row.children[1].props.onClick()
    row.children[13].props.onClick()
    assert.deepEqual(taps, [1, 13])
    assert.ok(h.module.Toast({ text: 'Holding B' }).props.pad.top > wide.top + wide.barH + wide.gap + wide.tile)
    assert.equal(h.module.hudLayout({ ...g, phase: 'won' }).expanded, false)
    h.state.cs.lockoutUntil = Date.now() + 10000
    assert.equal(h.module.hudLayout(g).expanded, false)
    h.state.cs.lockoutUntil = 0
    opts.held = ''
    h.module.updateHud(0.08)
    const closing = h.module.hudLayout(g)
    assert.equal(closing.tile, halfway.tile)
    assert.equal(closing.rowTop, halfway.rowTop)
    assert.equal(h.hud.WordPanel({ g }).children[1].children[1].props.onClick, undefined)
    opts.held = 'B'
    h.module.updateHud(0.04)
    const reopening = h.module.hudLayout(g)
    assert.ok(reopening.tile > closing.tile && reopening.tile < wide.tile)
    opts.held = ''
    h.module.updateHud(0.16)
    assert.deepEqual(h.module.hudLayout(g), compact)
  }
  assert.equal(harness(false, undefined, { held: 'B' }).module.hudLayout(longGame).expanded, false)
})

test('mobile layout uses device insets and follows safe-area changes', () => {
  const canvas = { width: 2400, height: 1080, devicePixelRatio: 3, screenInsetArea: { left: 90, right: 60, top: 12, bottom: 24 } }
  const h = harness(true, canvas)
  assert.equal(h.platform.getUiRendererConfig().screenInset, 'device')
  const scale = 0.5
  assert.equal(h.platform.view().w, (2400 - 90 - 60) / scale)
  assert.equal(h.platform.view().h, (1080 - 12 - 24) / scale)
  const layout = h.module.hudLayout(longGame)
  assert.equal(layout.left + layout.panelW, h.platform.view().w)
  canvas.screenInsetArea.right = 120
  assert.equal(h.platform.view().w, (2400 - 90 - 120) / scale)
  const desktop = harness(false, canvas)
  assert.equal(desktop.platform.getUiRendererConfig().screenInset, 'none')
  assert.equal(desktop.platform.view().w, 2400)
})

test('power-up broadcasts preserve mobile holding tutorials and resume after release', () => {
  const h = harness(true)
  for (let grab = 0; grab < 3; grab++) {
    h.state.showMessage('Holding X. Click a frame to throw it.', 0)
    h.state.cs.messageSticky = true
    for (const item of h.config.ITEMS) {
      h.state.showPowerupToast(`Alice#abcd used ${item.name}!`)
      assert.equal(h.state.cs.message, 'Holding X. Click a frame to throw it.')
      assert.equal(h.state.cs.messageTime, 0)
      assert.equal(h.state.cs.messageSticky, true)
    }
    h.state.cs.messageSticky = false // release, placement or leaving clears the tutorial
    h.state.showPowerupToast('Alice#abcd used Bomb!')
    assert.equal(h.state.cs.message, 'Alice#abcd used Bomb!')
    assert.equal(h.state.cs.messageTime, 3)
    assert.equal(h.state.cs.messageKind, 'powerup')
  }
})

test('power-up player names render as plain text on phones', () => {
  const h = harness(true)
  const toast = h.module.Toast({ text: 'E F Click#abcd used Bomb!', plain: true })
  const frame = toast.children[0]
  const label = frame.children.find(child => child && child.type === 'Label')
  assert.equal(label.props.value, 'E F Click#abcd used Bomb!')
})

test('desktop toast layout does not depend on mobile app button tuning', () => {
  const h = harness(false)
  const before = h.module.Toast({ text: 'Alice#abcd used Bomb!' })
  h.config.MOBILE_APP_BUTTONS_Y = 0.8
  h.config.MOBILE_APP_BUTTONS_RIGHT = 0.9
  const after = h.module.Toast({ text: 'Alice#abcd used Bomb!' })
  assert.deepEqual(after.props.pad, before.props.pad)
  assert.equal(after.children[0].props.width, before.children[0].props.width)
})

function nodes(tree) {
  if (!tree || typeof tree !== 'object') return []
  return [tree, ...(tree.children || []).flatMap(nodes)]
}

for (const [name, phone, canvas] of [
  ['desktop', false, undefined],
  ['dpr-1 phone', true, undefined],
  ['dpr-3 phone', true, { width: 2400, height: 1080, devicePixelRatio: 3 }]
]) {
  test(`developer Settings toggle is gated and fits on ${name}`, () => {
    const h = harness(phone, canvas)
    const off = h.module.SettingsPanel()
    assert.ok(!nodes(off).some(n => n.props.id === 'set-dev-toggle'))
    assert.equal(off.children[0].props.width, Math.min(h.platform.S(820), Math.round(h.platform.view().w * 0.92)), 'ordinary Settings keeps its original size')
    h.netstats.netMon.allowed = true
    const panel = h.module.SettingsPanel()
    const button = nodes(panel).find(n => n.props.id === 'set-dev-toggle')
    assert.ok(button)
    assert.ok(nodes(panel).some(n => n.props.value === 'Activate dev panel'))
    if (phone) assert.ok(panel.children[0].props.height <= h.platform.view().h * 0.64 + 1)
    h.state.cs.showSettings = true
    button.props.onClick()
    assert.equal(h.netstats.netMon.open, true)
    assert.equal(h.state.cs.showSettings, false)
    nodes(h.module.SettingsPanel()).find(n => n.props.id === 'set-dev-toggle').props.onClick()
    assert.equal(h.netstats.netMon.open, false)
    h.config.NET_STATS = false
    assert.ok(!nodes(h.module.SettingsPanel()).some(n => n.props.id === 'set-dev-toggle'))
  })

  test(`all diagnostics and warnings remain reachable on ${name}`, () => {
    const h = harness(phone, canvas)
    Object.assign(h.theme.PAL, { pink: 'warning', text: 'normal' })
    const source = Array.from({ length: 60 }, (_, i) => `row ${i} ${'data '.repeat(12)}`)
    source[59] = 'NO ANSWER WAITING FULL STATE'
    let reasons = ['NO connection ' + 'reason '.repeat(20)]
    const monitor = loadTs('src/client/ui/netstats.tsx', {
      '@dcl/sdk/react-ecs': h.react, './platform': h.platform, './theme': h.theme,
      '../netstats': { ...h.netstats, netLines: () => source, health: () => ({ level: 'fail', reasons }), logSummary() {} }
    })
    assert.equal(monitor.NetMonitor(), null)
    Object.assign(h.netstats.netMon, { allowed: true, open: true })
    const seen = new Set()
    let pages
    for (let page = 0; page < 100; page++) {
      const tree = monitor.NetMonitor()
      const all = nodes(tree)
      assert.ok(!all.some(n => n.props.uiTransform?.pointerFilter === 'block'), 'only buttons intercept input')
      assert.ok(tree.props.uiTransform.position.top + tree.props.uiTransform.height <= h.platform.view().h - h.platform.BOTTOM_RESERVE() + 1)
      const data = all.filter(n => n.type === 'Label' && n.props.font === 'monospace')
      data.forEach(n => seen.add(n.props.value))
      const content = tree.children[2]
      assert.ok(data.length * h.platform.S(19) <= content.props.uiTransform.height)
      const pageLabel = all.find(n => /^\d+ \/ \d+$/.test(n.props.value || ''))
      pages = Number(pageLabel.props.value.split(' / ')[1])
      if (page === pages - 1) break
      all.find(n => n.props.id === 'net-next').props.onClick()
    }
    for (let i = 0; i < 59; i++) assert.ok([...seen].some(text => text.startsWith(`row ${i} `)), `row ${i} reachable`)
    assert.ok(seen.has(source[59]), 'last server row reachable')
    const last = nodes(monitor.NetMonitor()).find(n => n.props.value === source[59])
    assert.equal(last.props.color, 'warning')
    source.splice(0, source.length, 'short')
    reasons = []
    assert.ok(nodes(monitor.NetMonitor()).some(n => n.props.value === '1 / 1'), 'page clamps when data shrinks')
    nodes(monitor.NetMonitor()).find(n => n.props.id === 'net-close').props.onClick()
    assert.equal(monitor.NetMonitor(), null)
    h.netstats.netMon.open = true
    h.netstats.netMon.allowed = false
    assert.equal(monitor.NetMonitor(), null)
  })
}

test('mobile detection recognizes the Godot phone emulator even with a desktop host platform', async () => {
  const stubs=sdkStubs({width:1600,height:720,devicePixelRatio:1})
  stubs['~system/Runtime'].getExplorerInformation=async()=>({platform:'desktop',agent:'Godot'})
  const platform=loadTs('src/client/ui/platform.ts',stubs)
  platform.resolvePlatform()
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(platform.mobile(),true)
  assert.equal(platform.getUiRendererConfig().virtualWidth,1600)
  for(const info of [{platform:'ios'},{platform:'Android'},{platform:'desktop',agent:'godot-explorer'}]) assert.equal(platform.isMobileExplorer(info),true)
  for(const info of [{platform:'desktop',agent:'Unity'},{platform:'web',agent:'bevy'}]) assert.equal(platform.isMobileExplorer(info),false)
})

test('phone side safe insets select mobile layout before explorer metadata arrives', () => {
  const platform=loadTs('src/client/ui/platform.ts',sdkStubs({width:1600,height:720,devicePixelRatio:1,screenInsetArea:{left:44,right:0,top:0,bottom:0}}))
  assert.equal(platform.mobile(),true)
  assert.equal(platform.getUiRendererConfig().screenInset,'device')
})

test('a failed platform lookup retries instead of keeping the phone on desktop layout', async () => {
  const calls=[],systems=[]
  const stubs=sdkStubs({width:1600,height:720,devicePixelRatio:1},calls)
  stubs['@dcl/sdk/ecs'].engine.addSystem=fn=>systems.push(fn)
  let attempts=0
  stubs['~system/Runtime'].getExplorerInformation=async()=>{
    if(++attempts===1) throw Error('temporary startup failure')
    return {platform:'desktop',agent:'Godot'}
  }
  const platform=loadTs('src/client/ui/platform.ts',stubs)
  platform.setupResponsiveUi(()=>null)
  await new Promise(resolve=>setImmediate(resolve))
  systems[0](1.1)
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(attempts,2)
  assert.equal(platform.mobile(),true)
  assert.equal(calls.at(-1).virtualWidth,1600)
})


for(const phone of [false,true]) test(`tutorial replay lives in How to Play (${phone?'mobile':'desktop'})`,()=>{
  const h=harness(phone)
  h.state.cs.showHowTo=true
  assert.ok(!nodes(h.module.SettingsPanel()).some(n=>n.props.id==='settings-tutorial'))
  const replay=nodes(h.module.HowToPlay()).find(n=>n.props.id==='howto-tutorial')
  assert.ok(replay)
  replay.props.onClick()
  assert.equal(h.state.cs.showHowTo,false)
  assert.equal(h.tutorialStarts.length,1)
  h.state.cs.inGame=true
  assert.ok(!nodes(h.module.HowToPlay()).some(n=>n.props.id==='howto-tutorial'))
})


for(const phone of [false,true]) test(`Cubby asks before replaying the tutorial (${phone?'mobile':'desktop'})`,()=>{
  const h=harness(phone)
  // the prompt is its own component: render function elements too
  const expand=t=>!t||typeof t!=='object'?[]:typeof t.type==='function'?expand(t.type(t.props)):[t,...(t.children||[]).flatMap(expand)]
  const prompt=()=>{h.state.cs.dialog={name:'Cubby',pages:['Replay the tutorial?'],page:0,replayTutorial:true}}
  prompt()
  expand(h.module.NpcDialog()).find(n=>n.props.id==='npc-close').props.onClick()
  assert.equal(h.state.cs.dialog,null)
  assert.equal(h.tutorialStarts.length,0)
  prompt()
  expand(h.module.NpcDialog()).find(n=>n.props.id==='npc-next').props.onClick()
  assert.equal(h.state.cs.dialog,null)
  assert.equal(h.tutorialStarts.length,1)
  prompt()
  const all=expand(h.module.NpcDialog()), {w}=h.platform.view()
  assert.ok(all.some(n=>n.type==='CubbyStrip')&&all.some(n=>n.type==='NameTab'),'the replay prompt uses the tutorial\'s strip and name tab')
  const buttons=all.filter(n=>n.type==='CartoonButton')
  assert.equal(buttons.length,2)
  assert.ok(!all.some(n=>n.type==='PillButton'),'no old-style pills')
  assert.equal(buttons.find(b=>b.props.id==='npc-close').props.variant,'secondary','"not now" is the quieter cream button')
  assert.notEqual(buttons.find(b=>b.props.id==='npc-next').props.variant,'secondary')
  for(const b of buttons){assert.ok(b.props.left>=0&&b.props.left+b.props.w<=w,'both buttons fit on screen');assert.ok(Math.abs(b.props.w/b.props.h-2.6)<0.05)}
})

test('the lockout banner gives the reason and the seconds left, with a bar that runs down', () => {
  const h = harness(false)
  const texts = (node, out = []) => {
    if (!node || typeof node !== 'object') return out
    if (node.props && typeof node.props.value === 'string') out.push(node.props.value)
    for (const c of node.children || []) texts(c, out)
    return out
  }
  const widths = (node, out = []) => {
    if (!node || typeof node !== 'object') return out
    if (node.props?.uiTransform?.width !== undefined) out.push(node.props.uiTransform.width)
    for (const c of node.children || []) widths(c, out)
    return out
  }
  h.state.cs.lockoutTotal = 20
  h.state.cs.lockoutUntil = Date.now() + 10000 // half of it left
  const banner = h.hud.LockoutBanner()
  assert.ok(texts(banner).some(v => /^Wrong letter · locked 1[01]s$/.test(v)), 'one line: why and how long')
  const ws = widths(banner).filter(w => typeof w === 'number')
  const track = Math.max(...ws.filter(w => w < banner.props.width))
  assert.ok(ws.some(w => w > 0 && w < track && Math.abs(w - track / 2) < track * 0.1), 'the bar is about half full with half the time left')
})

test('while locked out the help line is hidden: the banner replaces it', () => {
  const h = harness(true)
  const texts = (node, out = []) => {
    if (!node || typeof node !== 'object') return out
    if (node.props && typeof node.props.value === 'string') out.push(node.props.value)
    for (const c of node.children || []) texts(c, out)
    return out
  }
  h.state.cs.lockoutUntil = 0
  assert.ok(texts(h.hud.BottomArea()).includes('Tap a cube to grab it'), 'the help line shows normally')
  h.state.cs.lockoutUntil = Date.now() + 10000
  h.state.cs.lockoutTotal = 25
  const bottom = h.hud.BottomArea()
  assert.ok(!texts(bottom).includes('Tap a cube to grab it'), 'no "tap a cube" while you cannot grab')
  const has = (node, type) => !!node && typeof node === 'object' && (node.type === type || (node.children || []).some(c => has(c, type)))
  assert.ok(has(bottom, h.hud.LockoutBanner), 'the banner is there')
})

// Every screen drawn with the real UI kit pieces, fully expanded, in every state a player can reach: any exception
// here would stop the scene's update loop in-world (frozen "Connecting..." HUD, dropped server connection).
for (const phone of [false, true]) test(`every HUD screen renders with the real kit pieces without throwing (${phone ? 'mobile' : 'desktop'})`, () => {
  const h = harness(phone, undefined, { realTheme: true })
  const expand = n => !n || typeof n !== 'object' ? [] : Array.isArray(n) ? n.flatMap(expand) : typeof n.type === 'function' ? expand(n.type(n.props)) : [n, ...(n.children || []).flatMap(expand)]
  const cs = h.state.cs
  cs.myAddress = '0xabc'
  for (const items of [{}, { wildcard: 2, freeze: 0, reroll: 3, bomb: 1 }]) {
    cs.items = { ...items }
    for (const g of [{ ...longGame, length: 3, masked: 'S__', question: 'What shines?', timeLeft: 42, phase: 'playing', difficulty: 2 }, { ...longGame, length: 3, masked: '___', question: '', phase: 'playing' }, { ...longGame, phase: 'vote', voteLeft: 5 }]) {
      h.setGame(g)
      cs.game = 0; cs.inGame = true
      h.module.updateHud()
      expand(h.module.GameHud())
      cs.itemsOpen = true
      expand(h.module.ItemsRow())
      cs.itemsOpen = false
    }
    cs.game = -1; cs.inGame = false; h.setGame(null)
    expand(h.module.LobbyHud())
    expand(h.module.PadCard())
    cs.shop = true; expand(h.module.ShopPanel()); cs.shop = false
    cs.showSettings = true; expand(h.module.SettingsPanel()); cs.showSettings = false
    cs.showHowTo = true; expand(h.module.HowToPlay()); cs.showHowTo = false
    cs.dialog = { name: 'Lexi', pages: ['One', 'Two'], page: 0 }; expand(h.module.NpcDialog())
    cs.dialog = { name: 'Cubby', pages: ['Replay?'], page: 0, replayTutorial: true }; expand(h.module.NpcDialog())
    cs.dialog = null
  }
})

test('in-game rank row fits the side panel card for every rank, level and language', () => {
  const h = harness(false)
  const { format } = loadI18n()
  for (const lang of ['en', 'es', 'pt']) {
    for (let r = 0; r < h.config.MAX_DIFFICULTY; r++) {
      for (let n = 1; n <= h.config.MAX_DIFFICULTY; n++) {
        const name = format(lang, `rank.${r}`)
        const row = h.module.sideRankRow(format(lang, 'hud.level', { n }), name)
        assert.ok(row.total <= row.inner, `${lang} level ${n} ${name}: ${row.total} > ${row.inner}`)
        assert.ok(row.nameFont >= h.platform.S(14), `${lang} ${name} stays readable`)
        assert.ok(row.nameFont <= h.platform.S(22))
      }
    }
  }
})

for (const [name, phone, canvas] of [
  ['a 1920x1080 desktop', false, undefined],
  ['a short 1280x600 desktop window', false, { width: 1280, height: 600, devicePixelRatio: 1 }],
  ['a phone at pixel ratio 1', true, undefined],
  ['a 2400x1080 phone at pixel ratio 3', true, { width: 2400, height: 1080, devicePixelRatio: 3 }]
]) {
  test(`rank table fits on ${name}`, () => {
    const h = harness(phone, canvas)
    const L = h.module.ranksLayout()
    const v = h.platform.view()
    assert.ok(L.h <= v.h, `panel height ${L.h} fits the ${v.h} canvas`)
    assert.ok(L.w <= v.w)
    assert.ok(L.rowContent <= L.inner, `the highlighted row (${L.rowContent}) fits inside the card (${L.inner})`)
    assert.ok(L.content <= L.innerH, `title, rows and Close (${L.content}) fit inside the card (${L.innerH})`)
  })
}
