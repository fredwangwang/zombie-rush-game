# AGENTS.md — Zombie Rush

Concise repository reference for agent sessions. Jump straight to the listed files instead of re-scanning the tree.

> **Context Discipline**: Trust the file map, coordinate rules, and invariants documented here. Start by reading **only** the minimal core files directly required for the task; do **not** speculatively batch-read peripheral files or tests to double-check documented contracts—read extra files only when an actual uncertainty or failure demands it.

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
- `src/main.ts` — App bootstrap, screen state machine (`menu`, lobbies, `playing`, `paused`, `gameover`, `settings`), input/audio/renderer/session wiring, `F3` debug overlay, `window.__debug`, `?transport=broadcast`, and `#join=CODE` invite hash.
- `src/storage.ts` — `localStorage` prefs (`lang`, `quality`, `volume`, `aimAssist`, optional custom PeerJS/TURN) and per-map Survival high scores.

### Config (`src/config/` — pure data, no DOM/three)
- `balance.ts` — `TICK_RATE = 60`, `DT`, `PLAYER`, `COMBO`, `DROPS`, `SURVIVAL`, `DEATHMATCH`, wave scaling formulas (`waveCount`, `spawnInterval`, `hpScale`, `speedScale`, `waveWeights`).
- `weapons.ts` — `WEAPONS` definitions for all 10 `WeaponId`s (`damage`, `fireInterval`, `range`, `pellets`, `spreadDeg`, `knockback`, `placeHp`, `unlockCombo`, etc.) and upgrade helpers (`fireIntervalFor`, `maxAmmoFor`, `damageFor`).
- `zombies.ts` — `ZOMBIES` definitions for all 7 `ZombieKind`s (`hp`, `speed`, `radius`, `scale`, `damage`, `propDamage`, `mass`, `score`, `ranged`, `explode`, colors) and `BOSS_ABILITIES`.
- `maps/` — `types.ts`, `index.ts` (`getMap`, `mapsForMode`), `warehouse.ts`, `town.ts`, `maze.ts`, `arena.ts`. Tile chars: `#` wall, `c` crate, `S` zombie spawn, `P` player spawn, `W` weapon crate spawn.

### Simulation (`src/sim/` — pure deterministic 60Hz tick, no DOM/three)
- `types.ts` — Core types: `WEAPON_ORDER`, `ZOMBIE_KINDS`, `PlayerInput`, `Player`, `Zombie`, `Projectile`, `Placeable`, `Pickup`, `Hazard`, `GameSettings`, `SimEvent`, `ViewState`.
- `World.ts` — Authoritative game state (`implements ViewState`), `step(inputs)`, entity spawning, `damagePlayer`, `damageZombie` (knockback impulse & max speed clamp `13`), `killZombie`.
- `grid.ts` — Static tile map + dynamic placeable occupancy (`OCC_BARRICADE`, `OCC_BARREL`, `OCC_MINE`), `solid()`, `staticSolid()`, `blocksBullets()`, `hasSolidProp()`, DDA `raycast()`, `los()`.
- `flowfield.ts` — Multi-source Dijkstra flow field toward targetable players (`PROP_COST = 120` so zombies route around barricades/barrels when possible and chew through when walled off).
- `rng.ts` — Seeded deterministic PRNG (`world.rng`).
- `spatialHash.ts` — Broadphase grid for crowd separation.
- `modes/survival.ts` & `modes/deathmatch.ts` — Wave lifecycle, boss spawns, co-op down/revive vs deathmatch respawn, weapon crates, win/loss conditions.
- `systems/collision.ts` — `resolveWalls`, sub-stepped `moveCircle`, `rayCircle`, `rayAABB`, `circleOverlapsCell`.
- `systems/combo.ts` — Combo multiplier, decay, weapon unlock & 3-level upgrade thresholds.
- `systems/playerSystem.ts` — `movePlayer` (shared verbatim with client prediction!), weapon switching, `placeItem`, `updatePlayers`, `applyLeash`.
- `systems/projectiles.ts` — `fireHitscan`, `fireRail`, `fireFlame`, `launchProjectile`, `detonateFireball`, `updateProjectiles` (sub-stepped collision).
- `systems/zombieAI.ts` — `updateZombies`, `updateBoss`, `blockingProp`, `fireZombieProjectile`, `separateBodies`.
- `systems/explosions.ts` — `damagePlaceable`, `explodeNow`, queued chain-detonation `processExplosions`, mine arming/triggering (`updatePlaceables`).
- `systems/pickups.ts` — Drop rolls and pickup collection.

### Sessions & Networking (`src/game/`, `src/net/`)
- `src/game/Session.ts` — Common `GameSession` interface.
- `src/game/LocalSession.ts` — Thin wrapper around `World` for singleplayer / local co-op.
- `src/game/HostSession.ts` — Authoritative host (up to 4 players), broadcasts JSON `MSG_EVENTS` (reliable) and binary `MSG_SNAPSHOT` at 20Hz (every 3 ticks, unreliable).
- `src/game/ClientSession.ts` — Sends binary `MSG_INPUT`, applies snapshots to `SnapshotInterpolator` & `PlayerPredictor`, triggers immediate local muzzle/flame feedback.
- `src/game/loop.ts` — Fixed-timestep (`60Hz`) loop with render interpolation alpha & FPS stats.
- `src/net/protocol.ts` — `PROTOCOL_VERSION = 1`, message IDs, JSON helpers, binary `encodeInputs` / `decodeInputs`.
- `src/net/codec.ts` — `SnapshotEncoder` / `encodeSnapshot` / `decodeSnapshot` (quantized binary keyframes + zombie delta compression).
- `src/net/interpolation.ts` — Snapshot ring buffer & ~100ms (`delayTicks = 6`) interpolation reconstructing `ViewState`.
- `src/net/prediction.ts` — `PlayerPredictor` rolling back and replaying `movePlayer` on authoritative `lastSeq`.
- `src/net/Transport.ts`, `PeerTransport.ts`, `BroadcastTransport.ts`, `LoopbackTransport.ts`.

### Rendering, Audio, Input, UI, i18n
- `src/render/Renderer.ts` — `GameRenderer`: Three.js scene, lights/shadows, quality presets (`low`/`medium`/`high`), entity mesh maps, projected DOM world tags (names / downed SOS).
- `src/render/camera.ts` — ~55° oblique top-down camera framing all local players, screen shake, `screenToWorld()` raycast to plane `y = 0.7`.
- `src/render/mapMesh.ts` — Procedural tiled floor `CanvasTexture`, merged walls (vertical AO + seamless exposed-edge baseboards & coping caps to prevent adjacent-tile z-fighting) and framed crates.
- `src/render/effects.ts` — `EffectsManager`: 3D muzzle flash bursts, ejected brass/shell casings, tracers, directional blood & reflected wall/prop sparks, shockwave rings, scorch/blood decals (`MAX_DECALS = 300`), transient point lights.
- `src/render/models/weapons.ts` — `createWeaponArsenal()` (all 10 multi-part procedural weapons + `twoHanded` / `muzzleX` / `shoulderMounted` metadata) and `createFlamerBackpack()`.
- `src/render/models/boxPerson.ts` — `createPlayerRig`/`updatePlayerRig` (gear, two-handed pose, recoil kick) and `ZombieBatchRenderer` (`InstancedMesh` per kind, shaded merged anatomy, glowing eyes, per-kind features, boss cleaver, hit flinch/squash/white flash).
- `src/render/models/props.ts` — Placeables (multi-stage destructible `barricade` with hit flash/jiggle, ribbed `barrel`, `mine`), pickups, projectiles (including Devil crescent `fireball` wave & rocket exhaust), and acid hazards.
- `src/audio/sfx.ts` — `SoundEngine`: throttled procedural WebAudio SFX consuming `SimEvent[]`.
- `src/input/` — `InputManager.ts`, `keyboardMouse.ts`, `keyboardSplit.ts`, `gamepad.ts`, `menuNav.ts`, `types.ts`.
- `src/ui/` — `hud.ts`, `mainMenu.ts`, `lobby.ts`, `pause.ts`, `gameOver.ts`, `settings.ts`, `styles.css`.
- `src/i18n/` — `index.ts`, `zh.ts` (source of truth for `TranslationKey`), `en.ts`.

### Tests
- `tests/` — `collision.test.ts`, `flowfield.test.ts`, `combo.test.ts`, `weapons.test.ts` (hitscan, shotgun, railgun pierce, explosions, barrel chain, knockback/stagger, destructible barricades, indiscriminate devil fireball), `survival.test.ts`, `codec.test.ts`, `determinism.test.ts` (3000-tick hash check), `netSession.test.ts` (1 host + 2 clients under latency/loss).
- `e2e/smoke.spec.ts` — Chromium Playwright tests: singleplayer, fake gamepad co-op, and 2-page `?transport=broadcast` networking.

## Coordinate System
- **Sim 2D**: `1 cell = 1 world unit`; `+x` = right, `+y` = down (toward camera), `angle = atan2(dy, dx)` (`0` = `+x`).
- **Three.js 3D**: sim `(x, y)` maps to world `(x, 0, y)` with `rotation.y = -angle`.
- **Inside character/weapon rigs** (`boxPerson.ts`, `weapons.ts`): `+X` = forward/aim, `+Y` = up, `+Z` = right, `-Z` = left.
- **Mouse aim**: raycast onto horizontal plane `y = 0.7` (`GameCamera.screenToWorld`).

## Key Gameplay Rules
- **Knockback & Stagger**: `World.damageZombie` clamps knockback velocity magnitude to `13`; `updateZombies` decays `vx, vy` at `exp(-8.5 * dt)` and scales voluntary movement during `hurtFlash > 0` or `hypot(vx, vy) > 0.6` (`0.08` standard, `0.35` `brute`, `0.85` `boss`).
- **Destructible Barricades**: `barricade` (`placeHp: 220`) and `barrel` (`placeHp: 25`) block movement and intercept `hitscan`, `railgun`, `flamer`, projectiles, explosions (`1.1x` vs barricades), and zombie melee (`blockingProp` scans full overlapping radius with `circleOverlapsCell`). `muzzleOrigin` falls back to `(p.x, p.y)` if the muzzle is inside a wall or solid prop.
- **Devil's Wave (`fireball`)**: Spawned with `owner: -z.id` and `radius: 1.65`. Skips direct collision with its own shooter (`z.id === -pr.owner`) to avoid tick-0 muzzle self-hit, collides with walls, players, all other zombies, and solid placeables, then triggers `detonateFireball` (indiscriminate AoE blast + knockback + `burn` to zombies, players, and placeables).

## Critical Invariants & Pitfalls
1. **Sim Purity & Determinism**: Never import `three` or touch DOM/window in `src/sim/**` or `src/config/**`. Always use `world.rng` (never `Math.random()`) so `tests/determinism.test.ts` stays green.
2. **Prediction Parity**: `movePlayer()` in `src/sim/systems/playerSystem.ts` is shared verbatim between `World` and `PlayerPredictor` (`src/net/prediction.ts`). Keep movement dependent only on `Grid` (including replicated placeable occupancy) and `PlayerInput`.
3. **Network Replication**: Both `GameRenderer` and `HudView` consume `ViewState`. Any new entity field needed on clients must be added to `src/net/codec.ts` (`encodeSnapshot`/`decodeSnapshot`), `src/net/interpolation.ts`, and `tests/codec.test.ts`.
4. **Render Performance**: Keep static map geometry merged in `mapMesh.ts`, zombies instanced in `ZombieBatchRenderer`, and geometries shared/cached in `weapons.ts`, `props.ts`, and `effects.ts` (dispose transient per-instance materials in `EffectsManager`).
5. **i18n Typing**: `TranslationKey` is derived from `keyof typeof zh`; add new keys to both `src/i18n/zh.ts` and `src/i18n/en.ts`.
6. **E2E & Debug Contracts**: Keep `window.__debug` (`getScreen`, `getState`), `?transport=broadcast`, `#join=CODE`, and `data-btn` / `data-testid="room-code"` selectors compatible with `e2e/smoke.spec.ts`.
7. **Barrel Chain Test**: Keep `WEAPONS.pistol.damage >= 22` and barrel explosion stats compatible with the barrel chain-detonation test in `tests/weapons.test.ts`.
