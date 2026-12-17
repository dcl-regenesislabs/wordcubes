// Central tuning values. All positions below are LOCAL to the "GameEnv" entity (see shared/env.ts):
// x/z = 0 is the centre of the arena, y = 0 is the top of GameFloor.glb.
// Keep these in step with the environment models (GameFloor / GameWalls / MidPlatform).
export const ARENA_RADIUS = 14 // inner face of GameWalls (collider ~14.0)
// Each game's island (EnvFloor, ~44 m round the arena centre): the arena, the vendor (~31 m out) and the scenery around.
// The whole island counts as being in the game (arenaAt), so walking to the shop keeps your seat.
export const ISLAND_RADIUS = 44
// Invisible fence round each island's edge (client/arena.ts): you can walk anywhere on it, but not jump to another
// island or fall off during a game; only the HUD button takes you back to the lobby.
export const FENCE_RADIUS = 43.8 // m: inner face, just inside where the island floor ends (~44), outside the scenery (~42.7)
export const FENCE_HEIGHT = 30 // m: far above any jump
export const FENCE_THICKNESS = 0.6
export const FENCE_SEGMENTS = 48
export const FLOOR_Y = 0 // top of GameFloor

// MidPlatform (cubes are kept out of it, slots float above it). Single cylinder, solid for the sim.
export const STAGE_RADIUS = 5
export const STAGE_TOP = 1.5
export const STAGE_UPPER_RADIUS = 0 // no second tier any more
export const STAGE_UPPER_TOP = STAGE_TOP
export const SLOT_Y = 3.1 // letter frames float about head height over the platform
export const SLOT_SPACING = 1.15
// Invisible click area of a letter frame (metres, world size). Bigger than the frame itself so it is easy to hit from any angle,
// but narrower than SLOT_SPACING so neighbouring frames do not overlap. Depth is generous so a ray from the side still hits.
export const SLOT_HIT_WIDTH = 1.05
export const SLOT_HIT_HEIGHT = 1.05
export const SLOT_HIT_DEPTH = 1.4
// PathArrow marker standing left of the first frame, level with its centre, tip pointing at it.
export const START_ARROW_SCALE = 1
export const START_ARROW_GAP = 0.15 // metres between the arrow's tip and the first frame

// Cubes (GLB collider is a 0.5m box, visual ~0.51m)
export const CUBE_SCALE = 1.6 // GLB is ~0.51m, so cubes are ~0.82m in the world
export const CUBE_HALF = 0.255 * CUBE_SCALE
export const CUBE_RADIUS = 0.26 * CUBE_SCALE // sphere radius used by the sim
export const HOLD_SCALE = CUBE_SCALE // carried cubes keep their full size (use a smaller number to shrink them in the hands)
export const CUBES_PER_ROUND = 300
export const SPAWN_MIN_RADIUS = STAGE_RADIUS + 1.5
export const SPAWN_MAX_RADIUS = 10 // piled in a heap around the stage, not spread to the wall
export const SPAWN_MIN_Y = 3
export const SPAWN_MAX_Y = 22 // local to GameEnv
export const DROP_SPREAD = 1.2 // s: a fresh pile's cubes start their (client-side) fall spread over this long

// Interaction
// The Carry_Box pose holds the box overhead in both raised hands, so the cube rides above the head bone.
// Offset is in the head bone's space: raise/lower y to meet the hands, z moves it forward/back.
export const CARRY_OFFSET = { x: 0, y: 0.65, z: 0.05 }
export const HAND_FORWARD = 0.05 // approximate world launch point for drop / throw
export const HAND_RIGHT = 0
export const HAND_HEIGHT = 2.2
export const THROW_RELEASE_DELAY = 0.2 // seconds from triggering the throw emote to release
export const TOSS_SPEED = 7 // F: forward speed of a cube you throw away (not at a frame)
export const TOSS_UP = 3.5
export const THROW_FLIGHT_TIME = 0.75
export const THROW_ARC_HEIGHT = 1.6
export const HOLD_EMOTE = 'models/carry_box_emote.glb'
export const THROW_EMOTE = 'models/throw_ball_emote.glb'
// Clients measure reach to the pointer box surface; the server measures to its centre.
export const PICKUP_DISTANCE = 2
export const PICKUP_CENTER_DISTANCE = PICKUP_DISTANCE + Math.sqrt(3) * 0.25 * CUBE_SCALE
export const INTERACT_DISTANCE = 10
// Cubes don't block the player: the player pushes them instead (see PLAYER_RADIUS). If true, settled
// cubes would get a hard physics collider on top of that.
export const CUBES_BLOCK_PLAYER = false

// Economy / rules
// Difficulty: one level per room (1..7), set by the players' vote after every round (see docs/round-system-design.md).
// Level 1 is easy. Each level has its own word list (server/words.ts) and round timer; the table can grow more levers later.
export const START_DIFFICULTY = 1
export const LEVELS: { seconds: number }[] = [
  { seconds: 240 }, // 1
  { seconds: 240 }, // 2
  { seconds: 210 }, // 3
  { seconds: 210 }, // 4
  { seconds: 180 }, // 5
  { seconds: 180 }, // 6
  { seconds: 150 } // 7
]
export const MAX_DIFFICULTY = LEVELS.length

// Rating (Elo style, see docs/round-system-design.md). Level L counts as an opponent rated in the middle of rank L.
export const RATING_PER_RANK = 200
export const RATING_K = 40 // points a fully surprising win or loss is worth
export const PROVISIONAL_ROUNDS = 5 // new players: bigger gains and very small losses for their first rounds
export const VOTE_BONUS_COINS = 3 // only voters who placed a correct cube in this round
export const PROFILE_SAVE_SECONDS = 15 // changed profiles are written to storage at most this often

// Player settings (saved with the profile, on/off). Add a line here and it shows up in the Settings panel and is saved.
export const SETTINGS: { id: string; label: string; desc: string; default: boolean }[] = [
  { id: 'showRanks', label: 'Rank over heads', desc: 'Show the rank label floating over each player', default: true }
]

// Volume sliders in the Settings panel (saved with the profile like the switches). Level 0..VOLUME_MAX, 0 = off.
export const VOLUME_MAX = 10
export const VOLUMES: { id: string; label: string; desc: string; default: number }[] = [
  { id: 'musicVol', label: 'Music', desc: 'Background music volume', default: 3 },
  { id: 'sfxVol', label: 'Sound effects', desc: 'Game sounds volume', default: 6 }
]

// TESTING ONLY: a hidden cheat. In the lobby, clicking the S cube of the "WORD CUBES" blocks gives CHEAT_COINS coins every time.
// The server checks this flag too. Set CHEATS_ENABLED to false before a release.
export const CHEATS_ENABLED = false
export const CHEAT_COINS = 500
export const CHEAT_ENTITY = 'CubeS.glb'

// Vendor items. Bought with coins, kept in each player's inventory (saved), used in the arena.
export type ItemId = 'wildcard' | 'reroll' | 'freeze' | 'bomb'
export const ITEMS: { id: ItemId; name: string; price: number; desc: string }[] = [
  { id: 'wildcard', name: 'Wildcard', price: 250, desc: 'A box that fits any frame and stays put when the word collapses. One per round.' },
  { id: 'freeze', name: 'Time Freeze', price: 90, desc: 'Stops the round timer for 20 seconds.' },
  { id: 'reroll', name: 'Reroll', price: 60, desc: 'Drops a fresh pile. Breaking its cubes gives no coins.' },
  { id: 'bomb', name: 'Bomb', price: 70, desc: 'Blasts away the extra letters around you.' }
]
export const ITEM_COOLDOWN = 30 // seconds between power-ups for one player (wildcards are limited to one per round instead)
export const FREEZE_SECONDS = 20
export const BOMB_RADIUS = 7

// Anti-troll: whoever's cube makes the word collapse cannot place cubes for this long (they can still grab, break and throw away).
export const COLLAPSE_LOCKOUT_SECONDS = 25
// Hints cost coins; every extra hint in the same round costs one step more (10, 20, 30...). The requester pays, the room sees the letter.
export const HINT_BASE_COST = 10
export const HINT_COST_STEP = 10

export const COINS_PER_BREAK = 5
export const COINS_PER_WORD = 25
export const NEXT_ROUND_DELAY = 4 // seconds the result (won / time's up) stays on screen before the vote
export const VOTE_SECONDS = 12 // how long the Easier / Same / Harder vote stays open (ends early once everyone present voted)

// Physics
export const GRAVITY = -14
// Short visual drop for rerolls and subsequent rounds.
export const DROP_BOUNCES = [0.58, 0.28]
export const DROP_BOUNCE_SECONDS = DROP_BOUNCES.reduce((a, b) => a + b, 0)
export const MAX_DROP_SECONDS = DROP_SPREAD + Math.sqrt(2 * SPAWN_MAX_Y / -GRAVITY) + DROP_BOUNCE_SECONDS
export const INTRO_SECONDS = 6.5 // opening camera and fade, independent of gameplay cube motion
export const RESTITUTION = 0.35
export const FLOOR_FRICTION = 2.5 // 1/s horizontal damping when grounded
export const AIR_DRAG = 0.1

// Placed cubes snap to this orientation. The letter models have the glyph's top pointing sideways on their
// +Z face, so a roll of -90 stands the letters upright for a viewer on the +Z (spawn) side.
// If letters come out upside down instead, use 90. If they face away, use a yaw of 180.
export const PLACED_YAW = 0
export const PLACED_ROLL = 90

// Player as a pusher: walking into cubes shoves them aside.
export const PLAYER_RADIUS = 0.6 // m: how far around the avatar cubes are shoved
export const PLAYER_HEIGHT = 1.2 // only legs/waist shove cubes, so stacks above you are left alone

// Network feel (server -> clients). Cubes go only to the players of their game (server/cubesync.ts).
export const NEAR_RADIUS = 10 // moving cubes this close to any player are written every server tick (30 Hz)...
export const FAR_SEND_INTERVAL = 0.1 // ...the rest at 10 Hz
export const MOVE_SEND_INTERVAL = 1 / 15 // s: the cubes written since the last send go out together, at most this often
export const REFRESH_PER_SEND = 4 // resting cubes sent again with every moves message, in turn (300 cubes: every ~5 s)
export const CUBE_SYNC_COOLDOWN = 1 // s: a player gets the full cube state at most this often
export const CUBE_SMOOTH_RATE = 18 // 1/s: how fast a client's cube glides to the latest position it was sent
export const CUBE_SNAP_DISTANCE = 3 // m: further than this and the cube jumps there instead of gliding
// Your own grab and throw show at once (client/cubenet.ts guesses them); the server confirms a round trip later. With no
// answer in this long, the guess was refused and the cube goes back to where the server has it.
export const GUESS_CONFIRM_SECONDS = 1.5
// A cube thrown away (F) flies from your hand on your screen at once; the server's cube takes over (gliding from where
// yours is to where the server's is) once it has answered and yours has flown at least this long.
export const TOSS_SHOW_SECONDS = THROW_RELEASE_DELAY + 0.6
export const GUESS_PARK_Y = -30 // where a guessed grab hides the real cube until the server parks it there (as game.ts does)
export const PUSH_LOOKAHEAD = 0.05 // seconds: pushers are predicted ahead to hide the player-position latency
// Client-side smoothing of moving free cubes (hides the real cube and shows a local copy). Off: a copy created on the
// fly can take a moment to load, so cubes blink out and pop back in. client/cubenet.ts glides the real cubes instead.
export const SMOOTH_FREE_CUBES = false

// Local push prediction: cubes you walk into move on your screen right away (same sim as the server, run locally on
// a copy), then glide to where the server put them once you stop touching them. Other players still see your pushes
// through the server, as before.
export const PREDICT_PUSHES = true
// Also predict other players' pushes from where their avatar is drawn here (it arrives before the server's cubes).
export const PREDICT_REMOTE_PUSHES = true
export const PREDICT_RADIUS = 4 // m around you: free cubes mirrored into the local sim
export const PREDICT_HANDOFF = 0.35 // s after your last touch before a cube starts following the server again
export const PREDICT_BLEND_RATE = 6 // 1/s: how fast a predicted cube glides to the server's position
export const PREDICT_SNAP = 3 // m: further than this from the server's position and the prediction is dropped
export const PREDICT_MAX_TIME = 6 // s: a prediction never lasts longer than this
// Cubes you push yourself stay where your prediction left them: the client reports the resting spot and the server
// adopts it (if it is plausible) instead of gliding the cube back to the server's own result.
export const SETTLE_REPORTS = true
export const SETTLE_WAIT = 1 // s: a reported cube holds still this long waiting for the server to confirm it
export const SETTLE_REACH = PREDICT_RADIUS + 2 // m: the server ignores reports of cubes further than this from the player
// A report is only taken from a player whose own path (as the server saw it) came within touching distance of the cube
// recently. Measured against the path, not the server sim's pushes: those are what miss in the first place.
export const SETTLE_TOUCH_WINDOW = 3 // s of each player's path the server keeps for this check
export const SETTLE_TOUCH_SLACK = 0.6 // m added to the touching distance (player positions are late and sparse)
export const SETTLE_COOLDOWN = 0.5 // s: a cube takes at most one report per this interval

// Grass (client-only decoration). Children of the composite entity named "Grass" sway in the wind and bend away from players.
export const GRASS_ENTITY_NAME = 'Grass'
export const GRASS_LEAN_AXIS: 'x' | 'z' = 'x' // the model's OWN local axis that both wind sway and player push rotate around
export const GRASS_WIND_SPEED = 1.4 // rad/s of the main sway
export const GRASS_WIND_AMPLITUDE = 4 // degrees
export const GRASS_WIND_WAVELENGTH = 9 // metres between wind crests (phase shift across the field)
export const GRASS_PUSH_RADIUS = 2.2 // metres: players closer than this bend the grass
export const GRASS_PUSH_ANGLE = 14 // degrees of lean at point-blank range
export const GRASS_SPRING = 12 // stiffness: higher snaps back faster
export const GRASS_DAMPING = 6 // lower = more wobble after a player passes

// Lobby: one start pad per game. On the pad of a game that has not started, a Start game button starts a countdown shared
// by everyone on that pad; when it ends they are all teleported in together. Once the game runs, the pad shows Join game
// instead: a short countdown of your own, then you are in, mid-round.
// Several games run side by side, up to GAME_COUNT. Pad i (child of "Lobby") sends players to game i, whose arena is the
// composite entity GAME_ENV_NAMES[i]. Every arena is a copy of the "GameEnv" subtree placed somewhere else in the scene.
export const GAME_COUNT = 7
export const MAX_PLAYERS_PER_GAME = 5
export const LOBBY_PAD_NAMES = [
  // Physical left-to-right order, starting at the original room 1 pad.
  'StartPad.glb',
  'StartPad.glb_5',
  'StartPad.glb_3',
  'StartPad.glb_6',
  'StartPad.glb_2',
  'StartPad.glb_7',
  'StartPad.glb_4'
]
// Game 0 plays in the composite's "GameEnv". The other arenas are not in the composite: each client builds one on the fly (client/arenas.ts)
// as a copy of GameEnv's models, shifted by these offsets (metres), only while it takes part in that game.
export const ARENA_TEMPLATE = 'GameEnv'
export const GAME_OFFSETS: [number, number, number][] = [
  [0, 0, 0],
  [0, 0, 100],
  [0, 0, 200],
  [0, 0, 300],
  [260, 0, 0],
  [260, 0, 100],
  [260, 0, 200],
  [260, 0, 300] // private Cubby laboratory (no public pad)
]
export const ARENA_LOAD_TIMEOUT = 10 // s to wait for a new arena's models before teleporting in anyway
export const ARENA_KEEP_SECONDS = 4 // s an arena stays built after you stop needing it
export const LOBBY_LEAVE_SECONDS = 1.5 // s in the lobby island before a seated player loses the seat (outside arenas elsewhere: SEAT_LEAVE_SECONDS)
export const SEAT_HOLD_SECONDS = 20 // a seat granted at the pad is kept this long for the player to arrive
export const SEAT_LEAVE_SECONDS = 10 // seconds outside the arena before a seated player loses the seat (falls, reconnects)
export const LOBBY_LIGHTS_MODEL = 'assets/models/environment/StartPadLight.glb' // lights spawned over that pad
export const PAD_RADIUS = 4.4 // m from the pad centre that counts as standing on it
export const PAD_LEAVE_MARGIN = 1 // extra metres before you count as having left (no flicker on the rim)
export const PAD_HEIGHT_RANGE = 6 // m: vertical window around the pad
export const LOBBY_COUNTDOWN_SECONDS = 10 // Start game: shared countdown before everyone on the pad enters
export const JOIN_COUNTDOWN_SECONDS = 3 // Join game (the game is already running): your own countdown
export const START_GRACE_SECONDS = 5 // the server forgets a finished start countdown this long after it ends
export const GAME_SPAWN_RADIUS = 12.5 // five local gaps in the baked heap, one for each seat
export const spawnAngle = (seat: number) => seat * 2 * Math.PI / MAX_PLAYERS_PER_GAME
export const LOBBY_LIGHTS_SPIN_SLOW = 30 // deg/s with someone on the pad
export const LOBBY_LIGHTS_SPIN_FAST = 540 // deg/s at the end of the countdown
export const LOBBY_LIGHTS_TALL = 1.5 // vertical stretch for the last 3 seconds

// Falling off the floating lobby / arena: below this many metres under the floor you are sent back
export const LOBBY_ENTITY_NAME = 'Lobby'
export const LOBBY_RADIUS = 60 // m from the Lobby centre that counts as "in the lobby" (for choosing where to respawn)
export const FALL_RESPAWN_DEPTH = 15 // m below the floor
export const LOBBY_RESPAWN_HEIGHT = 2.8 // m above the Lobby origin (top of the island floor)
export const PAD_LABEL_HEIGHT = 6.8 // m above the pad centre to the number cube's centre
// The title over each pad ("GAME THREE") is spelled with small letter cubes (client/lobby.ts).
export const PAD_NUMBER_CUBE_SCALE = 7.2 // the number GLB is ~0.51 m like the letters, so a ~3.7 m cube (seen from afar)
export const PAD_NUMBER_SPIN = 40 // degrees per second the number cube turns
export const padNumberModel = (game: number) => `assets/models/Cube${game + 1}.glb`
export const PAD_INFO_GAP = 2.9 // m from the number cube's centre down to the status line under it
// The plate behind the status line: a 4:1 image, as wide as the longest line ("In progress - Level 7 - 5/5") needs.
// The rank badge over every player's head (src/client/ranktags.ts): one picture per rank, rank 0 = Letter.
const RANK_BADGE_FILES = ['rank1_letter', 'rank2_syllable', 'rank3_word', 'rank4_phrase', 'rank5_sentence', 'rank6_paragraph', 'rank7_author']
export const RANK_BADGE_IMAGES = RANK_BADGE_FILES.map((file) => `assets/images/sign_plates/${file}.png`)
export const rankBadgeImage = (rank: number) => RANK_BADGE_IMAGES[rank]
export const RANK_BADGE_SIZE = 0.6 // m across
export const RANK_BADGE_HEIGHT = 0.35 // m from the name tag up to the badge's centre (phones)
export const RANK_BADGE_HEIGHT_DESKTOP = 0.6 // desktop and Bevy draw a taller name tag: higher, so the badge clears it
export const RANK_BADGE_GLOW = 0.5 // how much the badge lights itself (1 = full glow, 0 = only the scene's light)

// The top players written on the lobby's Leaderboard sign (src/client/leaderboard.ts). Positions are in the sign
// model's own units (it is placed at scale 2.3); sizes are in metres.
export const LEADERBOARD_ROWS = 5 // the server keeps the top 5
export const LEADERBOARD_TOP_Y = 4.35 // top of the planks, just under the LEADERBOARD title
export const LEADERBOARD_FRONT_Z = 0.3 // just in front of the planks and the frame's rim (the sign faces +Z)
export const LEADERBOARD_TEXT_YAW: number = 180 // text reads from its -Z side, so turn it to face the way the sign faces
export const LEADERBOARD_WIDTH = 7.6 // m between the place number's left edge and the rank's right edge
export const LEADERBOARD_ROW_HEIGHT = 1.65 // m
export const LEADERBOARD_FONT = 5.5
export const LEADERBOARD_LINE_OFFSET = 0.34 // m above and below the centre of each plank
export const LEADERBOARD_NAME_X = 1 // m from the place number to the name
export const LEADERBOARD_NAME_CHARS = 12 // name portion only; the wallet suffix is always kept

export const PAD_PLATE_IMAGE = 'assets/images/sign_plate.png'
export const PAD_PLATE_WIDTH = 5.6 // m
export const PAD_PLATE_GLOW = 0.3 // how much the plate lights itself (1 = full glow, 0 = only the scene's light)
export const PAD_PLATE_DEPTH = 0.05 // m behind the text (towards +Z: the title faces the camera with its -Z side)
export const PAD_FLAG_HEIGHT = 0.9 // m: the game's language flag, just left of the status plate (hidden while the game is idle)
export const PAD_FLAG_GAP = 0.25 // m between the plate's edge and the flag
export const PAD_TITLE_YAW: number = 180 // with PAD_TITLE_ROLL, stands the number upright on the cube's side faces
export const PAD_TITLE_ROLL = -90 // (the frames' PLACED_ROLL comes out upside down here)

// DEV ONLY: UI debug mode. A picker on the left (client/ui/debug.tsx) switches between every UI (game HUD, vote, round
// result, lobby, pads, countdown, panels) with fake data, no server or game needed. Starts on the game HUD.
// Set to false before merging.
export const UI_PREVIEW = false

// Phones: where the app's own buttons at the top left (profile, console, reload) sit, as a share of the screen. The game's
// top bar starts just right of them (RIGHT = where the reload button ends) and is centred on their line (Y).
export const MOBILE_APP_BUTTONS_RIGHT = 0.295
export const MOBILE_APP_BUTTONS_Y = 0.105
// Top-row dimensions relative to the device-safe height, estimated from the mobile reference capture.
export const MOBILE_TOP_BAR_TOP = 0.02
export const MOBILE_TOP_BAR_HEIGHT = 0.09

// DEV ONLY: on phones, show every custom native button at once (break, toss, hint, how to play, settings, back to
// lobby), whatever you are doing, to check their icons and layout. Set to false before merging.
export const TOUCH_CONTROLS_DEBUG = false

// Live network / game monitor: opt-in via Activate dev panel in Settings.
// Enabled by default, closed until opened; this flag is an operational kill switch.
// Only the wallets in the NET_MONITOR_WALLETS env var see it (everyone in the local preview):
//   npx sdk-commands storage env set NET_MONITOR_WALLETS --value '["0xabc...","0xdef..."]'
// false turns it off for everybody.
export const NET_STATS = true
export const NET_MONITOR_REFRESH_SECONDS = 60 // how often the server reads the allow-list again

// DEV ONLY: skip the "Connecting to the server" gate (client/connection.ts): no freeze, HUD at once. Set to false before merging.
export const SKIP_SERVER_GATE = false
export const SERVER_GATE_HINT_SECONDS = 8 // after this long still connecting, the gate says so
export const JOIN_RETRY_SECONDS = 2 // 'join' goes out again this often until the server answers with your profile
