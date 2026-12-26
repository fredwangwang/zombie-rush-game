# AGENTS.md — Zombie Rush

Concise repository reference for agent sessions. Jump straight to the listed files instead of re-scanning the tree.

> **Context Discipline**: Trust the file map, coordinate rules, and invariants documented here. Start by reading **only** the minimal core files directly required for the task; do **not** speculatively batch-read peripheral files or tests to double-check documented contracts—read extra files only when an actual uncertainty or failure demands it.
>
> **Self-Maintaining Documentation**: Proactively keep this `AGENTS.md` up to date without waiting for the user to ask. Whenever a change adds/removes/moves files, alters gameplay mechanics/balance contracts, modifies network encoding/bit-packing, introduces new rendering/performance invariants, or changes test assumptions, update the corresponding sections here before finishing the task.

## Overview & Tech Stack
- **Game**: Boxhead-inspired low-poly 3D browser shooter (Survival Co-op & Deathmatch; singleplayer, 1–4P local split-keyboard/gamepad, and P2P online multiplayer).
- **100% procedural assets** — no external models, textures, or audio files.
  - Rendering: Three.js `^0.188.0` (`MeshLambertMaterial` / `MeshBasicMaterial`, `CanvasTexture` floor, merged static map, `InstancedMesh` zombies)
  - Audio: WebAudio API procedural synthesizer (`src/audio/sfx.ts`)
  - Networking: PeerJS (`^1.5.5`) WebRTC P2P (`PeerTransport`), `BroadcastChannel` for multi-tab E2E (`BroadcastTransport`), and deterministic fake-latency hub (`LoopbackTransport`)
  - UI: Vanilla TypeScript + DOM + CSS (`src/ui/*`), bilingual `zh` / `en` (`src/i18n/*`)
  - Build / Test: Vite `8`, TypeScript `7`, Vitest `5`, Playwright `1`

## Commands
| Command | Purpose |
| --- | --- |
| `npm run dev` | Start Vite dev server |
| `npm run typecheck` | Run `tsc --noEmit` |
| `npm test` | Run Vitest unit/sim/net tests (`tests/*.test.ts`) |
| `npm run build` | Build production bundle into `dist/` |
| `npm run e2e` | Run Playwright smoke tests (`e2e/smoke.spec.ts`) and save screenshots to `e2e/screenshots/` |

Environment note: Windows PowerShell 5.1 (do not use `&&` / `||` chaining; use `;` and check `$LASTEXITCODE`).

## Directory & File Map

### Entry & Global
- `src/main.ts` — App bootstrap, screen state machine (`menu`, lobbies, `lobby-test`, `char-editor`, `playing`, `paused`, `test-panel`, `gameover`, `settings`, `help`), input/audio/renderer/session wiring, `VirtualGamepad` visibility & live updates, `F2` live test panel, `F3` debug overlay, `window.__debug`, `?transport=broadcast`, and `#join=CODE` invite hash.
- `src/storage.ts` — `localStorage` prefs (`lang`, `quality`, `volume`, `aimAssist`, `touchControls`: `'auto'|'on'|'off'`, per-slot `appearances`, optional custom PeerJS/TURN) and per-map Survival high scores.

### Config (`src/config/` — pure data, no DOM/three)
- `appearance.ts` — Pure character appearance definitions (`color`, `hat`, `hatColor`, `face`, `skin`, `gear`), 6 presets (`p1`–`p4`, `cyber`, `punk`), `defaultAppearanceForSlot`, `sanitizeAppearance`, `randomAppearance`, 17-bit `packAppearance`/`unpackAppearance`, and color helpers.
- `balance.ts` — `TICK_RATE = 60`, `DT`, `PLAYER` (including `maxArmor`, `kevlarAbsorb`, `thornsAbsorb`, `thornsReflectZombie/Player`, `thornsKnockback`), `COMBO`, `DROPS` (`ammo`, `health`, `armor`, `thorns`, `revive`), `SURVIVAL`, `DEATHMATCH`, wave scaling formulas (`waveCount`, `spawnInterval`, `hpScale`, `speedScale`, `waveWeights`).
- `weapons.ts` — `WEAPONS` definitions for all 10 `WeaponId`s with 4-stage (`MAX_WEAPON_LEVEL = 4`, `UPGRADE_STEP = 15`) per-weapon `upgrades` tiers and stat helpers (`fireIntervalFor`, `maxAmmoFor`, `ammoPerCrateFor`, `damageFor`, `rangeFor`, `pelletsFor`, `spreadDegFor`, `knockbackFor`, `projSpeedFor`, `explosionRadiusFor`, `placeHpFor`, `chargeTimeFor`, `mineArmTimeFor`).
- `zombies.ts` — `ZOMBIES` definitions for all 7 `ZombieKind`s (`hp`, `speed`, `radius`, `scale`, `damage`, `propDamage`, `mass`, `score`, `ranged`, `explode`, colors) and `BOSS_ABILITIES`.
- `maps/` — `types.ts`, `index.ts` (`getMap`, `mapsForMode`), `warehouse.ts` (`56×42`), `town.ts` (`64×44`), `maze.ts` (`55×40`), `arena.ts` (`50×38`). Tile chars: `#` wall, `c` crate, `S` zombie spawn, `P` player spawn, `W` weapon crate spawn.

### Simulation (`src/sim/` — pure deterministic 60Hz tick, no DOM/three)
- `types.ts` — Core types: `WEAPON_ORDER`, `ZOMBIE_KINDS`, `PlayerInput`, `Player`, `Zombie`, `Projectile`, `Placeable`, `Pickup`, `Hazard`, `GameSettings`, `SimEvent`, `ViewState`.
- `World.ts` — Authoritative game state (`implements ViewState`), `step(inputs)`, entity spawning, `damagePlayer`, `damageZombie` (knockback impulse & max speed clamp `13`), `killZombie`.
- `grid.ts` — Static tile map + dynamic placeable occupancy (`OCC_BARRICADE`, `OCC_BARREL`, `OCC_MINE`), `solid()`, `staticSolid()`, `blocksBullets()`, `hasSolidProp()`, DDA `raycast()`, `los()`.
- `flowfield.ts` — Multi-source Dijkstra flow field toward targetable players (`PROP_COST = 120` so zombies route around barricades/barrels when possible and chew through when walled off).
- `rng.ts` — Seeded deterministic PRNG (`world.rng`).
- `spatialHash.ts` — Broadphase grid for crowd separation.
- `modes/survival.ts`, `modes/deathmatch.ts`, & `modes/testMode.ts` — Wave lifecycle, boss spawns, co-op down/revive vs deathmatch respawn, weapon crates, win/loss conditions, and sandbox test mode (per-weapon enable/levels, armor, god mode, infinite ammo, ratio/random/single zombie spawner, live controls).
- `systems/collision.ts` — `resolveWalls`, sub-stepped `moveCircle`, `rayCircle`, `rayAABB`, `circleOverlapsCell`.
- `systems/combo.ts` — Combo multiplier, decay (`updateCombo` / `updateSharedCombo`), weapon unlock & 4-level upgrade thresholds, optional co-op `shareCombo` & `shareUnlock`.
- `systems/playerSystem.ts` — `movePlayer` (shared verbatim with client prediction!), weapon switching, `placeItem`, `updatePlayers` (no leash in split-screen).
- `systems/projectiles.ts` — `fireHitscan`, `fireRail`, `fireFlame`, `launchProjectile`, `detonateFireball`, `updateProjectiles` (sub-stepped collision).
- `systems/zombieAI.ts` — `updateZombies`, `updateBoss`, `blockingProp`, `fireZombieProjectile`, `separateBodies`.
- `systems/explosions.ts` — `damagePlaceable`, `explodeNow`, queued chain-detonation `processExplosions`, mine arming/triggering (`updatePlaceables`).
- `systems/pickups.ts` — Drop rolls and pickup collection.

### Sessions & Networking (`src/game/`, `src/net/`)
- `src/game/Session.ts` — Common `GameSession` interface, including `hasBulletLineOfSight` (wall-only shot-line query used by mobile auto-aim).
- `src/game/LocalSession.ts` — Thin wrapper around `World` for singleplayer / local co-op.
- `src/game/HostSession.ts` — Authoritative host (up to 4 players), broadcasts JSON `MSG_EVENTS` (reliable) and binary `MSG_SNAPSHOT` at 20Hz (every 3 ticks, unreliable).
- `src/game/ClientSession.ts` — Sends binary `MSG_INPUT`, applies snapshots to `SnapshotInterpolator` & `PlayerPredictor`, triggers immediate local muzzle/flame feedback.
- `src/game/loop.ts` — Fixed-timestep (`60Hz`) loop with render interpolation alpha & FPS stats.
- `src/net/protocol.ts` — `PROTOCOL_VERSION = 1`, message IDs, JSON helpers, binary `encodeInputs` / `decodeInputs`.
- `src/net/codec.ts` — `SnapshotEncoder` / `encodeSnapshot` / `decodeSnapshot` (quantized binary keyframes + zombie delta compression).
- `src/net/interpolation.ts` — Snapshot ring buffer & ~100ms (`delayTicks = 6`) interpolation reconstructing `ViewState`.
- `src/net/prediction.ts` — `PlayerPredictor` rolling back and replaying `movePlayer` on authoritative `lastSeq`.
- `src/net/Transport.ts`, `PeerTransport.ts` (PeerJS host/join, `PeerConnectError` codes, 15s signaling / 20s data-channel timeouts), `BroadcastTransport.ts`, `LoopbackTransport.ts`.
- `src/net/iceServers.ts` — `buildIceServers(prefs)` RTCIceServer list: Google/Cloudflare/Twilio STUN + built-in free community TURN relay `turn.evan-brass.net` (UDP, TCP, TURN-over-TLS 443; `user`/`password`) + optional custom TURN URLs from settings (comma/whitespace separated, deduped). PeerJS's own default TURN list is dead and `config` replaces it, so never pass a STUN-only config: without the relay only same-LAN/hole-punched peers can connect. UI maps `PeerConnectError.code` to localized timeout / room-not-found / network hints.

### Rendering, Audio, Input, UI, i18n
- `src/render/Renderer.ts` — `GameRenderer`: Three.js scene, lights/shadows, quality presets (`low`/`medium`/`high`), `precompile()` shader warmup on `loadMap`/`setQuality`, scissor/viewport split-screen (`computeViewports`, 1P full / 2P L-R / 3P 2-top+1-bottom / 4P 2×2) with per-pane `GameCamera` & `screenToWorldForPlayer()`, per-player `flamerTimers` for smooth hold animation, entity mesh maps, viewport-clipped projected DOM world tags tinted by custom appearance color.
- `src/render/camera.ts` — ~55° oblique top-down camera (`GameCamera`, `ShakeTarget`), stays centered on single tracked player through death/respawn, screen shake, `screenToWorld()` raycast to plane `y = 0.7`.
- `src/render/mapMesh.ts` — Procedural tiled floor `CanvasTexture`, merged walls (vertical AO + seamless exposed-edge baseboards & coping caps to prevent adjacent-tile z-fighting) and framed crates.
- `src/render/effects.ts` — `EffectsManager`: exact 3D barrel-tip muzzle alignment (`weaponMuzzleWorldPos` via `ShooterVisualInfo`), thinner tracers, range-scaled flame jets matching upgraded `range`/`spreadDeg`, muzzle flash bursts, ejected brass/shell casings, directional blood & reflected wall/prop sparks, player death blood burst & crimson ring, thorns reflect burst, shockwave rings, scorch/blood decals (`MAX_DECALS = 300`), persistent flash `PointLight`s (`intensity`-modulated, never `visible`-toggled mid-combat) + pinned `warmupGroup`.
- `src/render/models/weapons.ts` — `createWeaponArsenal()` (all 10 multi-part procedural weapons + `WEAPON_MUZZLES` / `weaponMuzzleWorldPos` exact `(muzzleX, muzzleY, shoulderMounted)` metadata + `twoHanded`) and `createFlamerBackpack()`.
- `src/render/models/boxPerson.ts` — `createPlayerRig`/`applyPlayerAppearance`/`updatePlayerRig` (modular hats, faces, outfit/hat/skin colors, chest gear accents, Kevlar & Thorns armor overlays, two-handed pose, smooth `flamerBlend` hold stance with no per-shot recoil jump, recoil kick, `PLAYER_DEATH_ANIM` backward-collapse death animation & respawn reset) and `ZombieBatchRenderer` (`InstancedMesh` per kind, shaded merged anatomy, glowing eyes, per-kind features, boss cleaver, melee/spit/slam/windup animations, physical hit flinch without white highlight).
- `src/render/models/characterPreview.ts` — `mountCharacterPreview()`: lightweight drag-to-spin live 3D character preview using the exact in-game `PlayerRig` (disposes cleanly & gracefully degrades without WebGL).
- `src/render/models/props.ts` — Placeables (multi-stage destructible `barricade` with hit flash/jiggle, ribbed `barrel`, `mine` with fast fuse blink), pickups (`ammo`, `health`, `weapon`, `armor`, `thorns`, `revive`), projectiles (including Devil crescent `fireball` wave & rocket exhaust), and acid hazards.
- `src/audio/sfx.ts` — `SoundEngine`: throttled procedural WebAudio SFX consuming `SimEvent[]`, warm lowpass-smoothed continuous looping flamethrower (`playFlame`, `update`, `stopLoops`, crossfaded noise buffer + subtle LFO), and low-thump downward-whoosh RPG launch SFX.
- `src/input/` — `InputManager.ts`, `keyboardMouse.ts`, `keyboardSplit.ts`, `gamepad.ts`, `virtualGamepad.ts` (mobile multi-touch twin-stick overlay: left floating move stick, right floating aim + auto-fire stick, AUTO nearest wall-visible zombie aim/fire toggle, place/prev/next/pause buttons, diff-updated clickable weapon strip, pure testable helpers), `menuNav.ts`, `types.ts`.
- `src/ui/` — `hud.ts` (includes `.touch-active` compact top-left mobile layout), `mainMenu.ts` (includes `?` help button), `lobby.ts` (includes local player Customize buttons & appearance color dots), `characterEditor.ts` (live 3D preview, P1–P4 & extra presets, part selectors, randomize all), `help.ts` (tabbed bilingual Rules/Weapons/Zombies/Controls modal reading live `config/` values), `testSetup.ts`, `pause.ts`, `gameOver.ts`, `settings.ts` (includes `touchControls` selector), `styles.css`.
- `src/i18n/` — `index.ts`, `zh.ts` (source of truth for `TranslationKey`), `en.ts`.

### Tests & Repo Skills
- `tests/` — `collision.test.ts`, `flowfield.test.ts`, `combo.test.ts`, `weapons.test.ts` (hitscan, shotgun, railgun pierce, explosions, barrel chain, mine delayed trigger & non-chain, player self-blast damage, knockback/stagger, zombie hit-frame melee, cooldown anti-double-shot, staged weapon upgrades, Kevlar & Thorns armor, destructible barricades, indiscriminate devil fireball), `testMode.test.ts` (sandbox weapon levels/loadout, infinite ammo, ratio/random/single zombie spawning, invincibility, codec roundtrip), `appearance.test.ts` (appearance bit-packing, sanitization, P1–P4 presets, randomizer, `PlayerRig` visibility/colors, smooth flamer hold animation), `renderFeedback.test.ts` (no zombie hurt highlight, attack limb animation, client attack timer interpolation, persistent `PointLight`s, split-screen `computeViewports`, player death animation & `pdeath` effects), `virtualGamepad.test.ts` (stick deadzone/fire threshold, touch detection, `auto`/`on`/`off` mode, input merging, nearest-zombie auto-aim target selection/override and wall-occlusion filtering), `survival.test.ts`, `codec.test.ts`, `determinism.test.ts` (3000-tick hash check), `netSession.test.ts` (1 host + 2 clients under latency/loss), `iceServers.test.ts` (STUN + public TURN relay defaults, custom TURN merging/dedupe).
- `e2e/smoke.spec.ts` — Chromium Playwright tests: singleplayer, fake gamepad co-op, and 2-page `?transport=broadcast` networking.
- `.agents/skills/ui-preview/SKILL.md` — Repo skill for rendering & self-inspecting high-DPI headless Chromium previews of real `src/ui/styles.css` & HUD/UI layouts.

## Coordinate System
- **Sim 2D**: `1 cell = 1 world unit`; `+x` = right, `+y` = down (toward camera), `angle = atan2(dy, dx)` (`0` = `+x`).
- **Three.js 3D**: sim `(x, y)` maps to world `(x, 0, y)` with `rotation.y = -angle`.
- **Inside character/weapon rigs** (`boxPerson.ts`, `weapons.ts`): `+X` = forward/aim, `+Y` = up, `+Z` = right, `-Z` = left.
- **Mouse aim**: raycast onto horizontal plane `y = 0.7` (`GameCamera.screenToWorld`).

## Key Gameplay Rules
- **Knockback & Stagger**: `World.damageZombie` clamps knockback velocity magnitude to `13`; `updateZombies` decays `vx, vy` at `exp(-8.5 * dt)` and scales voluntary movement during `hurtFlash > 0` or `hypot(vx, vy) > 0.6` (`0.08` standard, `0.35` `brute`, `0.85` `boss`). Players also receive directional knockback (`p.vx, p.vy`, clamped to `PLAYER.knockbackMaxSpeed = 11`, decayed at `exp(-PLAYER.knockbackDamp * dt)` inside `movePlayer` and replicated via `SnapPlayer.vx/vy` for prediction parity) on zombie melee/boss hits, explosions, direct acid hits, and PvP hits. Do **not** highlight/flash zombies or living players white when hurt or knocked back—use knockback & physical flinch/lean only.
- **Zombie Attacks & Hit Frames**: Melee strikes enter `state = 'attack'` and resolve damage only at the per-kind hit frame (`zombieAttackAnim` / `zombieAttackHitFrac` in `zombieAI.ts`). Standard `walker` zombies use a longer telegraphed windup (`WALKER_ATTACK_ANIM = 0.72s`, `WALKER_ATTACK_HIT_FRAC = 0.60`, ~0.43s before impact) so players can bait a swing and walk away; other melee kinds use `ZOMBIE_ATTACK_ANIM = 0.42s`, `ZOMBIE_ATTACK_HIT_FRAC = 0.42`. Ranged strikes enter `state = 'spit'` (`ZOMBIE_SPIT_ANIM = 0.34s`).
- **Mobile Auto-Aim & Fire Toggle**: The virtual gamepad's `AUTO` button toggles a persistent (until toggled off or a new game starts) nearest-target mode for the touch player. Each 60Hz input sample uses the active session/grid wall-only `hasBulletLineOfSight` query to skip zombies hidden behind solid walls, then picks the closest living visible zombie by straight-line distance (ties go to the lower zombie id). It overrides `aimX/aimY` with a unit vector toward it plus `fire: true`, preserving movement, place, and weapon-switch inputs. Crates do not block bullets and therefore do not filter targets. With no living visible zombie the auto mode leaves manual input untouched. The toggle survives pause/resume, while `enterPlaying()` resets it off for every new game.
- **Survival Wave-Start Checkpoint & Current-Wave Retry**: `updateSurvival` captures `world.survivalCheckpoint` (`SurvivalCheckpoint`) on each wave start (and on wave clear for `wave + 1`), storing players' unlocked weapons, levels, ammo, armor, score, kills, deaths, and `bestCombo`. On Survival Game Over (`gameOver.ts`), local players and online hosts get a primary `data-btn="retry-wave"` option alongside Play Again that restarts `World` from that wave checkpoint with full HP, clean map/entities, and a 2s rest countdown.
- **Weapon Cooldown & Staged Upgrades**: Only decrement `p.cooldown` when `> 0` and clamp negative overshoot to `0` when not firing (no idle negative-cooldown double-shots). All 10 weapons scale across Lv.1–4 (`UPGRADE_STEP = 15`) with per-weapon `upgrades` tiers affecting fire rate, ammo, range, pellets, spread, radius, barricade HP, or charge time.
- **Mines & Explosions**: Only `barrel` chain-detonates from other explosions; `mine` never chain-detonates and only triggers when stepped on, exploding after `MINE_TRIGGER_DELAY = 0.45s`. Explosions (rockets, barrels, mines, grenades) always damage players inside the blast radius (`0.5x` self / co-op non-FF, `1.0x` DM / co-op FF on).
- **Body Armor & Thorns Armor**: `armor` (`kevlar`, 70% absorb) and `thorns` (60% absorb + reflects `2.8x` melee dmg + knockback to attacking zombies and `0.45x` to PvP attackers, non-recursive; Boss always drops `thorns`). Picking up `armor` while wearing `thorns` downgrades it to `kevlar`.
- **Destructible Barricades**: `barricade` (Lv.1 `placeHp: 220`) and `barrel` (`placeHp: 25`) block movement and intercept `hitscan`, `railgun`, `flamer`, projectiles, explosions (`1.1x` vs barricades), and zombie melee (`blockingProp` scans full overlapping radius with `circleOverlapsCell`). `muzzleOrigin` falls back to `(p.x, p.y)` if the muzzle is inside a wall or solid prop.
- **Devil's Wave (`fireball`)**: Spawned with `owner: -z.id` and `radius: 1.65`. Skips direct collision with its own shooter (`z.id === -pr.owner`) to avoid tick-0 muzzle self-hit, collides with walls, players, all other zombies, and solid placeables, then triggers `detonateFireball` (indiscriminate AoE blast + knockback + `burn` to zombies, players, and placeables).
- **Co-op Combo & Unlock Sharing**: In Survival co-op, both `shareCombo` and `shareUnlock` default to `false` (independent per player) and can be toggled in the lobby (`local`/`host`). Combo decay is non-linear via `comboDuration(n)` in `src/config/balance.ts`: low combos hold generously (`5.5s` at `1x`) while higher combos drain progressively faster (`~0.29s` at `50x`, approaching `0.05s`); draining a level steps down `n -> n - 1` and refills `comboTimer` for `n - 1`. In `hud.ts`, combos render purely as compact `{n}x` hollow outlined numerals (`.combo-art` with `paint-order: stroke fill`, `21px` top-center / `14px` corner chip, no "连击"/"COMBO" word or large blur aura) whose interior rarity-colored fill and 50x+ compact white micro-sparks retract right-to-left via `--pct` (`common` 2–4x, `uncommon` 5–9x, `rare` 10–19x, `epic` 20–29x, `legendary` 30–39x, `mythic` 40–49x, `blazing` 50x+ radiant white with subtle CSS micro-sparks). When `shareCombo` is on, kills advance a shared team combo decayed once per tick (`updateSharedCombo`) at `sharedComboDecayRate(world.players.length)` (`1 + 0.35 * (players - 1)`: `1.00x / 1.35x / 1.70x / 2.05x`, matching spawn rate scaling), preserved while any teammate is standing, and shown at top-center; otherwise multiplayer hides the top-center combo and displays per-player `.combo-art.combo-chip` numerals inside each player's persistent HUD corner card. When `shareUnlock` is on, reaching weapon unlock/upgrade thresholds applies to all players while emitting each banner event once.

## Critical Invariants & Pitfalls
1. **Sim Purity & Determinism**: Never import `three` or touch DOM/window in `src/sim/**` or `src/config/**`. Always use `world.rng` (never `Math.random()`) so `tests/determinism.test.ts` stays green.
2. **Prediction Parity**: `movePlayer()` in `src/sim/systems/playerSystem.ts` is shared verbatim between `World` and `PlayerPredictor` (`src/net/prediction.ts`). Keep movement dependent only on `Grid` (including replicated placeable occupancy), `PlayerInput`, and replicated knockback velocity (`p.vx, p.vy`).
3. **Network Replication & Bit-Packing**: Both `GameRenderer` and `HudView` consume `ViewState`. Any new entity field needed on clients must be added to `src/net/codec.ts` (`encodeSnapshot`/`decodeSnapshot`), `src/net/interpolation.ts`, and `tests/codec.test.ts`. Note `codec.ts` packs `Player.appearance` in 17 bits (`u32`), `Player.vx/vy` as quantized `i16`, 10 weapon levels (`1..4`) in 2 bits each (`u32`), `Player.comboTimer` normalized to `comboDuration(p.combo)` (`u8`), pickup `kind` (3 bits) + `weapon` (4 bits) + `blink` (1 bit) in 1 byte (`u8`), and `placeable` coords `(cx, cy)` as `u8` (max map dimension `255`).
4. **Render Performance & Zero First-Shot Stutter**: Keep static map geometry merged in `mapMesh.ts`, zombies instanced in `ZombieBatchRenderer`, and geometries shared/cached in `weapons.ts`, `props.ts`, and `effects.ts`. Never toggle `PointLight.visible` during combat (modulate `intensity` instead so `NUM_POINT_LIGHTS` never triggers shader recompilation), and keep `Renderer.precompile()` warmup materials undisposed until `Renderer.dispose()` so Three.js never evicts/recompiles effect `WebGLProgram`s between shots.
5. **i18n Typing**: `TranslationKey` is derived from `keyof typeof zh`; add new keys to both `src/i18n/zh.ts` and `src/i18n/en.ts`.
6. **E2E & Debug Contracts**: Keep `window.__debug` (`getScreen`, `getState`), `?transport=broadcast`, `#join=CODE`, and `data-btn` / `data-testid="room-code"` selectors compatible with `e2e/smoke.spec.ts`. Keep `Escape` in `KeyboardMouseState` calling `e.stopImmediatePropagation()` when `onPause()` handles `playing <-> paused`, so `MenuNavigator` doesn't consume the same `keydown` event and immediately close the pause menu.
7. **Test Coordinates & Barrel Chain**: Keep `WEAPONS.pistol.damage >= 22`, `WEAPONS.shotgun.pellets === 7` (Lv.1), and open floor around `y = 14..15, x = 11..23` on `warehouse` compatible with `tests/weapons.test.ts`.
