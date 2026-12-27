# AGENTS.md — Zombie Rush

Concise repository reference for agent sessions. Jump straight to the listed files instead of re-scanning the tree.

> **Docs on demand**: Detailed gameplay rules live in `docs/gameplay.md`. Detailed module/network/UI notes and the test inventory live in `docs/architecture.md`. Read them only when the task touches those areas.
>
> **Self-Maintaining Documentation**: Update `AGENTS.md` only when directory layout, build/test commands, or critical invariants change. Put mechanic/balance/UI details in `docs/` instead of expanding this file.

## Overview & Tech Stack
- **Game**: Boxhead-inspired low-poly 3D browser shooter (Survival Co-op & Deathmatch; singleplayer, 1–4P local split-keyboard/gamepad, and P2P online multiplayer).
- **100% procedural assets**: Three.js `^0.188.0`, WebAudio API (`src/audio/sfx.ts`), PeerJS `^1.5.5` WebRTC (`PeerTransport`) / `BroadcastTransport` / `LoopbackTransport`, Vanilla TS + DOM + CSS (`zh`/`en`), Vite `8`, TypeScript `7`, Vitest `5`, Playwright `1`.

## Commands
| Command | Purpose |
| --- | --- |
| `npm run dev` | Start Vite dev server |
| `npm run typecheck` | Run `tsc --noEmit` |
| `npm test` | Run Vitest unit/sim/net tests (`tests/*.test.ts`) |
| `npm run build` | Build production bundle into `dist/` |
| `npm run e2e` | Run Playwright smoke tests (`e2e/smoke.spec.ts`) |

Environment note: Windows PowerShell 5.1 (use `;` and check `$LASTEXITCODE`, not `&&`/`||`).

## Directory Map
- `src/main.ts` — App bootstrap, screen state machine, wiring, `F2`/`F3`, `window.__debug`, `?transport=broadcast`, `#join=CODE`.
- `src/storage.ts` — `localStorage` prefs, high scores, and local leaderboard (`zombie-rush:leaderboard:v1`).
- `src/config/` (pure data, no DOM/three): `appearance.ts`, `balance.ts`, `weapons.ts` (10 weapons, Lv.1–4), `zombies.ts` (7 kinds + boss), `maps/` (`warehouse`, `town`, `maze`, `arena`).
- `src/sim/` (deterministic 60Hz tick, no DOM/three): `types.ts`, `World.ts`, `grid.ts`, `flowfield.ts`, `rng.ts`, `spatialHash.ts`, `modes/` (`survival.ts`, `deathmatch.ts`, `testMode.ts`), `systems/` (`collision.ts`, `combo.ts`, `playerSystem.ts`, `projectiles.ts`, `zombieAI.ts`, `explosions.ts`, `pickups.ts`).
- `src/game/`: `Session.ts`, `LocalSession.ts`, `HostSession.ts`, `ClientSession.ts`, `loop.ts`.
- `src/net/`: `protocol.ts`, `names.ts`, `codec.ts`, `interpolation.ts`, `prediction.ts`, `Transport.ts`, `PeerTransport.ts`, `BroadcastTransport.ts`, `LoopbackTransport.ts`, `iceServers.ts`.
- `src/render/`: `Renderer.ts`, `camera.ts`, `mapMesh.ts`, `effects.ts`, `models/` (`weapons.ts`, `boxPerson.ts`, `characterPreview.ts`, `props.ts`).
- `src/audio/sfx.ts` — Procedural WebAudio SFX & looping flamethrower.
- `src/input/`: `InputManager.ts`, `keyboardMouse.ts`, `keyboardSplit.ts`, `gamepad.ts`, `virtualGamepad.ts`, `menuNav.ts`, `types.ts`.
- `src/ui/`: `hud.ts`, `mainMenu.ts`, `lobby.ts`, `leaderboard.ts`, `escapeHtml.ts`, `characterEditor.ts`, `help.ts`, `testSetup.ts`, `pause.ts`, `gameOver.ts`, `settings.ts`, `styles.css`.
- `src/i18n/`: `index.ts`, `zh.ts` (`TranslationKey` source of truth), `en.ts`.
- `tests/` — Vitest suites; `e2e/smoke.spec.ts` — Playwright smoke tests; `.agents/skills/ui-preview/SKILL.md` — UI preview skill.

## Coordinate System
- **Sim 2D**: `1 cell = 1 world unit`; `+x` = right, `+y` = down (toward camera), `angle = atan2(dy, dx)` (`0` = `+x`).
- **Three.js 3D**: sim `(x, y)` → world `(x, 0, y)` with `rotation.y = -angle`.
- **Rigs** (`boxPerson.ts`, `weapons.ts`): `+X` = forward/aim, `+Y` = up, `+Z` = right, `-Z` = left.
- **Mouse aim**: raycast onto horizontal plane `y = 0.7` (`GameCamera.screenToWorld`).

## Critical Invariants & Pitfalls
1. **Sim Purity & Determinism**: Never import `three` or touch DOM/window in `src/sim/**` or `src/config/**`. Always use `world.rng` (never `Math.random()`) so `tests/determinism.test.ts` stays green.
2. **Prediction Parity**: `movePlayer()` in `src/sim/systems/playerSystem.ts` is shared verbatim between `World` and `PlayerPredictor` (`src/net/prediction.ts`). Keep movement dependent only on `Grid`, `PlayerInput`, and replicated player state (`p.vx, p.vy`, `p.downed`, `p.beingRevived`).
3. **Network Replication & Bit-Packing**: Any new entity field needed on clients must be added to `src/net/codec.ts`, `src/net/interpolation.ts`, and `tests/codec.test.ts`. Key packs: `appearance` 17 bits (`u32`), `vx/vy` (`i16`), 10 weapon levels (`u32`), `comboTimer` (`u8`), pickup `kind`/`weapon`/`blink` (`u8`), `placeable` coords (`u8`, max 255), player `pflags` (`u8`: alive, downed, hurtFlash, moving, burn, invuln, thorns, beingRevived).
4. **Render Performance & Zero First-Shot Stutter**: Keep static map merged (`mapMesh.ts`), zombies instanced (`ZombieBatchRenderer`), geometries cached. Never toggle `PointLight.visible` during combat (modulate `intensity` instead), and keep `Renderer.precompile()` warmup materials undisposed until `Renderer.dispose()`.
5. **i18n Typing**: `TranslationKey` is derived from `keyof typeof zh`; add new keys to both `src/i18n/zh.ts` and `src/i18n/en.ts`.
6. **E2E & Debug Contracts**: Keep `window.__debug` (`getScreen`, `getState`), `?transport=broadcast`, `#join=CODE`, and `data-btn` / `data-testid="room-code"` selectors compatible with `e2e/smoke.spec.ts`. `Escape` in `KeyboardMouseState` must call `e.stopImmediatePropagation()` when `onPause()` handles `playing <-> paused`.
7. **Test Coordinates & Barrel Chain**: Keep `WEAPONS.pistol.damage >= 22`, `WEAPONS.shotgun.pellets === 7` (Lv.1), and open floor around `y = 14..15, x = 11..23` on `warehouse` compatible with `tests/weapons.test.ts`.
