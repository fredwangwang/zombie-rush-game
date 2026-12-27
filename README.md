# Zombie Rush

**English** | [简体中文](README.zh.md)

A Boxhead-inspired, low-poly 3D browser zombie shooter. Play solo, 1–4 player local co-op, or P2P online multiplayer in Survival Co-op and Deathmatch. All visuals, models, and audio are procedurally generated.

![Zombie Rush gameplay](assets/screenshot.png)

## Features

- **Two modes**: Survival co-op (waves, bosses, weapon upgrades & perk cards) and Deathmatch
- **Up to 4 players**: local split-screen (keyboard / gamepad) or WebRTC P2P online
- **Content**: 10 weapons (4 levels), 7 zombie types + 3 bosses, 4 maps
- **100% procedural**: Three.js low-poly models + WebAudio sound effects, no external art/audio assets
- **Multi-input & bilingual**: keyboard/mouse, gamepad, touch controls; English / Chinese

## Play Now

Live demo: <https://zombie-rush.wanghuan.me/>

Run locally:

```bash
npm install
npm run dev
```

| Command | Description |
| --- | --- |
| `npm run dev` | Start the Vite dev server |
| `npm run build` | Build production bundle into `dist/` |
| `npm test` | Run Vitest unit / sim / net tests |
| `npm run e2e` | Run Playwright smoke tests |

## Controls

- **Move**: `WASD` (local co-op right player: arrow keys)
- **Aim / Fire**: mouse + left button
- **Weapons / Placeables**: `1`–`0`, wheel / `Q`, `E`
- **Auto-aim**: `T` (gamepad `R3` / touch AUTO)
- **Pause**: `Esc`

See [`docs/gameplay.md`](docs/gameplay.md) and [`docs/architecture.md`](docs/architecture.md) for more details.

## License

MIT
