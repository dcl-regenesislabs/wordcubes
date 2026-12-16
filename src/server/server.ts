import { engine, Entity } from '@dcl/sdk/ecs'
import { syncEntity } from '@dcl/sdk/network'
import * as C from '../config'
import { retain, profileOf, touch, saveSome, release as releaseProfile, allCached, forgetFailures } from './profiles'
import { room } from '../shared/messages'
import { arenaAt } from '../shared/env'
import { CubeData, GameState, PlayerRanks } from '../shared/schemas'
import { Storage } from '@dcl/sdk/server'
import { players, giveCoins, sendProfile } from './common'
import { createGame } from './game'
import { prepareHeaps, heapTick } from './heaps'
import { toLang, LANGS } from '../shared/lang'
import { say } from './say'
import type { Args } from '../shared/i18n'
import { setupNetStats, recordTick, netAccessTick, forgetNetAccess, isPreview } from './netstats'
import type { Game } from './game'
import { PRACTICE_GAME } from '../shared/tutorial'

// The server runs GAME_COUNT independent games (see game.ts). This module owns what they share: the player list,
// saved profiles, the leaderboard and the rank labels, and it routes each player's messages to the game they sit in.

const BOARD_KEY = 'wc:board'
let board: { a: string; r: number }[] = []
let boardDirty = false
let ranksEntity: Entity
const rankPages: Entity[] = [] // small synced batches; include every present player without a profile-count cutoff
let lastRanks = ''
const absent = new Map<string, number>() // address -> housekeeping checks without finding the player
const lastEject = new Map<string, number>()
let saveAcc = 0
let housekeepAcc = 0
let heartbeatAcc = 0
let clock = 0
const games: Game[] = []

const toastTo = (key: string, args: Args, to: string) => room.send('toast', say(key, args), { to: [to] })

const gameOf = (addr: string): Game | undefined => games.find((g) => g.hasSeat(addr))

const boardText = () => board.map((b) => `${b.a}:${b.r}`).join(',')

// Top 5 by rating, across all games. Updated when someone's rating changes, saved with the profiles, shown on the lobby sign.
function updateBoard(address: string, rating: number) {
  const r = Math.round(rating)
  const at = board.findIndex((b) => b.a === address)
  if (at >= 0) board[at].r = r
  else board.push({ a: address, r })
  board.sort((x, y) => y.r - x.r)
  board = board.slice(0, 5)
  boardDirty = true
  publishBoard()
}

function publishBoard() {
  const text = boardText()
  for (const g of games) if (GameState.get(g.stateEntity).board !== text) GameState.getMutable(g.stateEntity).board = text
}

function publishRanks() {
  const entries = players()
    .map(({ address }) => `${address}:${Math.round(profileOf(address)?.rating ?? 0)}`)
    .sort()
  const data = entries.join(',')
  if (data === lastRanks) return
  lastRanks = data
  const pages = Math.max(1, Math.ceil(entries.length / 60))
  for (let page = 0; page < pages; page++) {
    const text = entries.slice(page * 60, (page + 1) * 60).join(',')
    if (page >= rankPages.length) {
      const entity = engine.addEntity()
      PlayerRanks.create(entity, { data: text })
      syncEntity(entity, [PlayerRanks.componentId])
      rankPages.push(entity)
    } else if (PlayerRanks.get(rankPages[page]).data !== text) {
      PlayerRanks.getMutable(rankPages[page]).data = text
    }
  }
  while (rankPages.length > pages) engine.removeEntity(rankPages.pop()!)
}

const itemOf = (id: string) => C.ITEMS.find((i) => i.id === id)

type State = ReturnType<typeof GameState.get>
const ENTER_EARLY_MS = 1000 // a client's clock may run this far ahead of ours at the end of a start countdown
/** A game that runs with players in it: newcomers join it mid-round instead of starting it. */
const isRunning = (game: Game) => GameState.get(game.stateEntity).active !== 0 && game.seats.size > 0
/** Milliseconds left on a game's start countdown (negative once it has ended, 0 when none runs). */
const countdownLeft = (g: State) => (Number(g.startAt) > 0 ? Number(g.startAt) - Date.now() : 0)

// ---------- local-preview test coins ----------
// Local preview only (never a deployed world): the owner's test wallets start with plenty of coins so every power-up
// can be bought while testing. The grant is not saved on its own; purchases save as usual in the preview.
const TEST_WALLET_SUFFIX = '4a5d'
const TEST_WALLETS = new Set(['0x9cb0d44ee1dad61cf3f4d5e1550c4edb25a704b8'])
const TEST_COINS = 99999
function grantTestCoins(addr: string) {
  const wallet = addr.toLowerCase()
  if (!isPreview() || !(wallet.endsWith(TEST_WALLET_SUFFIX) || TEST_WALLETS.has(wallet))) return
  const p = profileOf(addr)
  if (p && p.coins < TEST_COINS) p.coins = TEST_COINS
}

// ---------- messages ----------

function init() {
  room.onMessage('join', (_data, ctx) => {
    if (!ctx) return
    const addr = ctx.from.toLowerCase()
    if (C.NET_STATS) forgetNetAccess(addr)
    void retain(addr).then(() => { grantTestCoins(addr); sendProfile(addr) })
  })

  // Start game on the pad of a game nobody plays: one countdown for everyone on that pad. The server only writes when it
  // ends (GameState.startAt); each client counts down on its own and asks for a seat ('enter') when it reaches zero.
  room.onMessage('start', (data, ctx) => {
    if (!ctx) return
    const addr = ctx.from.toLowerCase()
    const index = Math.round(data.game)
    const game = games[index]
    if (!game) return
    const g = GameState.get(game.stateEntity)
    if (isRunning(game)) return toastTo('srv.alreadyRunning', { n: index + 1 }, addr)
    if (countdownLeft(g) > 0) return // someone pressed it first: that countdown is everyone's
    const lang = toLang(data.lang)
    const state = GameState.getMutable(game.stateEntity)
    state.startAt = Date.now() + C.LOBBY_COUNTDOWN_SECONDS * 1000
    state.lang = lang // the game is played in it until it goes idle again
    console.log('[START]', addr, 'game', index, 'lang', lang, 'countdown', C.LOBBY_COUNTDOWN_SECONDS)
  })

  // The start pad asks for a seat before the client teleports. At most MAX_PLAYERS_PER_GAME per game.
  room.onMessage('enter', (data, ctx) => {
    if (!ctx) return
    const addr = ctx.from.toLowerCase()
    const index = Math.round(data.game)
    const game = games[index]
    if (!game) return
    // during the start countdown nobody goes in early: the group enters together when it ends
    if (countdownLeft(GameState.get(game.stateEntity)) > ENTER_EARLY_MS) {
      return toastTo('srv.startsWhenCountdown', { n: index + 1 }, addr)
    }
    // a full game leaves you where you are: only give up your current seat once the new one is granted
    const current = gameOf(addr)
    const ok = game.requestSeat(addr)
    if (ok && current && current !== game) current.leaveSeat(addr)
    console.log('[ENTER]', addr, 'game', index, ok ? 'seat granted' : 'full')
    room.send('entered', { game: index, ok: ok ? 1 : 0 }, { to: [addr] })
    if (!ok) toastTo('srv.fullPlayers', { n: index + 1, max: C.MAX_PLAYERS_PER_GAME }, addr)
  })

  room.onMessage('leave', (_data, ctx) => {
    if (!ctx) return
    const addr = ctx.from.toLowerCase()
    gameOf(addr)?.leaveSeat(addr)
  })

  // Everything below belongs to the game the player sits in; a message from anyone else is ignored.
  for (const name of ['grab', 'place', 'toss', 'breakCube', 'settle', 'vote', 'useItem', 'hint', 'cubeSync'] as const) {
    room.onMessage(name, (data, ctx) => {
      if (!ctx) return
      const addr = ctx.from.toLowerCase()
      gameOf(addr)?.handle(name, addr, data)
    })
  }

  room.onMessage('cheat', (_data, ctx) => {
    if (!ctx || !C.CHEATS_ENABLED) return
    const addr = ctx.from.toLowerCase()
    giveCoins(addr, C.CHEAT_COINS)
    toastTo('srv.cheat', { coins: C.CHEAT_COINS }, addr)
  })

  room.onMessage('setSetting', (data, ctx) => {
    if (!ctx) return
    const addr = ctx.from.toLowerCase()
    const p = profileOf(addr)
    if (!p) return
    if (C.VOLUMES.some((v) => v.id === data.key)) p.settings[data.key] = Math.max(0, Math.min(C.VOLUME_MAX, Math.round(data.value)))
    else if (C.SETTINGS.some((s) => s.id === data.key)) p.settings[data.key] = data.value === 1 // only entries listed in config
    else if (data.key === 'tutorialComplete' && data.value === 1) p.settings.tutorialComplete = true // local tutorial completion; no gameplay validation
    else if (data.key === 'lang') p.settings.lang = Math.max(0, Math.min(LANGS.length - 1, Math.round(data.value))) // desktop language picker: index into LANGS
    else return
    touch(addr)
    if (data.key === 'tutorialComplete') sendProfile(addr)
  })

  room.onMessage('buy', (data, ctx) => {
    if (!ctx) return
    const addr = ctx.from.toLowerCase()
    const item = itemOf(data.item)
    const p = profileOf(addr)
    if (!item || !p) return
    if ((p.items[item.id] ?? 0) >= 9) return toastTo('srv.carry9', { item: `@item.${item.id}.name` }, addr)
    if (p.coins < item.price) return toastTo('srv.itemCost', { item: `@item.${item.id}.name`, price: item.price, have: p.coins }, addr)
    giveCoins(addr, -item.price)
    p.items[item.id] = (p.items[item.id] ?? 0) + 1
    touch(addr)
    sendProfile(addr)
    toastTo('srv.bought', { item: `@item.${item.id}.name` }, addr)
  })
}

// ---------- main loop ----------

function serverSystem(dt: number) {
  clock += dt
  const t0 = Date.now()
  heapTick() // the ready-made cube heaps after the first, a little at a time
  for (const g of games) g.tick(dt)
  if (C.NET_STATS) recordTick(dt, Date.now() - t0)

  housekeepAcc += dt
  if (housekeepAcc >= 1) {
    housekeepAcc = 0
    const list = players()
    const present = new Set(list.map((p) => p.address))
    // Seat expiry belongs to game.tick(): a missing presence/Transform can be temporary during a reconnect.
    // Dropping seats here bypassed SEAT_LEAVE_SECONDS and shut down an occupied room after a single missing sample.
    for (const g of games) g.housekeep()
    // a start countdown that ended a while ago is over: the players who were on the pad are in (or nobody stayed)
    for (const g of games) {
      if (countdownLeft(GameState.get(g.stateEntity)) < -C.START_GRACE_SECONDS * 1000) {
        const state = GameState.getMutable(g.stateEntity)
        state.startAt = 0
        if (!g.isActive()) state.lang = '' // nobody went in: the pad is free to pick again
      }
    }
    // standing in an arena without a seat (walked in, or the game was full): back to the lobby
    for (const p of list) {
      const at = arenaAt(p.pos.x, p.pos.y, p.pos.z)
      if (at < 0 || at === PRACTICE_GAME || games[at]?.hasSeat(p.address)) continue // laboratory is client-only
      if (clock - (lastEject.get(p.address) ?? -Infinity) < 3) continue
      lastEject.set(p.address, clock)
      room.send('eject', { n: at }, { to: [p.address] })
    }
    for (const addr of Array.from(lastEject.keys())) if (!present.has(addr)) lastEject.delete(addr)
    // Presence also recovers profiles if the client's one-shot join message was missed, and retries a failed read.
    forgetFailures(present)
    for (const addr of present) {
      const loaded = profileOf(addr) !== undefined
      void retain(addr).then(() => {
        if (loaded) return
        grantTestCoins(addr)
        sendProfile(addr)
      })
    }
    for (const [addr] of allCached()) {
      if (present.has(addr)) absent.delete(addr)
      else if ((absent.get(addr) ?? 0) >= 2) {
        absent.delete(addr)
        releaseProfile(addr)
      } else absent.set(addr, (absent.get(addr) ?? 0) + 1)
    }
    publishRanks()
    if (C.NET_STATS) netAccessTick(Array.from(present))
    saveAcc += 1
    if (saveAcc >= C.PROFILE_SAVE_SECONDS) {
      saveAcc = 0
      saveSome()
      if (boardDirty) {
        boardDirty = false
        void Storage.set(BOARD_KEY, board).then((ok) => {
          if (!ok) boardDirty = true
        })
      }
    }
  }

  heartbeatAcc += dt
  if (heartbeatAcc >= 2) {
    heartbeatAcc = 0
    const now = Date.now()
    for (const g of games) GameState.getMutable(g.stateEntity).heartbeat = now
  }
}

// A restarted server can inherit entities from the previous run's snapshot: clear the old ones.
function clearStaleEntities() {
  for (const [entity] of engine.getEntitiesWith(CubeData)) {
    if (((entity as number) & 0xffff) < 512) continue
    engine.removeEntity(entity)
  }
  for (const [entity] of engine.getEntitiesWith(GameState)) {
    if (((entity as number) & 0xffff) < 512) continue
    engine.removeEntity(entity)
  }
  for (const [entity] of engine.getEntitiesWith(PlayerRanks)) {
    if (((entity as number) & 0xffff) < 512) continue
    engine.removeEntity(entity)
  }
}

export function initServer() {
  clearStaleEntities()
  prepareHeaps() // the first cube heap, before anyone can start a game
  for (let i = 0; i < C.GAME_COUNT; i++) {
    const stateEntity = engine.addEntity()
    GameState.create(stateEntity, {
      game: i,
      active: 0,
      lang: '',
      phase: 'playing',
      round: 0,
      difficulty: C.START_DIFFICULTY,
      timeLeft: 0,
      board: '',
      frozen: 0,
      players: 0,
      builders: 0,
      voteLeft: 0,
      voteDown: 0,
      voteSame: 0,
      voteUp: 0,
      completed: 0,
      question: '',
      length: 0,
      masked: '',
      hint: '',
      hintCost: C.HINT_BASE_COST,
      heartbeat: Date.now(),
      introUntil: 0,
      startAt: 0
    })
    syncEntity(stateEntity, [GameState.componentId], 10 + i)
    games.push(createGame(i, stateEntity, { onRating: updateBoard }))
  }
  ranksEntity = engine.addEntity()
  PlayerRanks.create(ranksEntity, { data: '' })
  rankPages.push(ranksEntity)
  syncEntity(ranksEntity, [PlayerRanks.componentId], 2)
  void Storage.get<{ a: string; r: number }[]>(BOARD_KEY)
    .then((stored) => {
      if (stored && Array.isArray(stored)) {
        board = stored.slice(0, 5)
        publishBoard()
      }
    })
    .catch((e) => console.log('[SERVER] board read failed', e))
  init()
  if (C.NET_STATS) setupNetStats(games)
  engine.addSystem(serverSystem, 1, 'word-cubes-server')
  console.log(`[SERVER] Word Cubes server started with ${C.GAME_COUNT} games`)
}
