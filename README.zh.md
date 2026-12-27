# Zombie Rush · 僵尸狂潮

[English](README.md) | **简体中文**

Boxhead 风格的浏览器低多边形 3D 僵尸射击游戏。支持单人、1–4 人本地同屏和 P2P 联机，包含生存合作与死斗模式；画面、音效和模型全部程序化生成。

![Zombie Rush 游戏画面](assets/screenshot.png)

## 特性

- **两种模式**：生存合作（波次、Boss、武器升级与卡牌词条）和玩家死斗
- **最多 4 人**：本地分屏（键盘 / 手柄）或 WebRTC P2P 联机
- **内容**：10 种武器（4 级）、7 种僵尸 + 3 种 Boss、4 张地图
- **全程序化**：Three.js 低多边形模型 + WebAudio 音效，无外部美术/音频资源
- **多端适配**：键鼠、手柄、触屏虚拟摇杆，中 / 英双语

## 立即游玩

在线体验：<https://zombie-rush.wanghuan.me/>

本地运行：

```bash
npm install
npm run dev
```

| 命令 | 说明 |
| --- | --- |
| `npm run dev` | 启动开发服务器 |
| `npm run build` | 构建生产版本到 `dist/` |
| `npm test` | 运行 Vitest 单元 / 模拟 / 网络测试 |
| `npm run e2e` | 运行 Playwright 冒烟测试 |

## 操作

- **移动**：`WASD`（本地双人右玩家：方向键）
- **瞄准 / 射击**：鼠标 + 左键
- **切换武器 / 放置道具**：`1`–`0`、滚轮 / `Q`、`E`
- **自动瞄准**：`T`（手柄 `R3` / 触屏 AUTO）
- **暂停**：`Esc`

更多玩法与架构细节见 [`docs/gameplay.md`](docs/gameplay.md) 和 [`docs/architecture.md`](docs/architecture.md)。

## License

MIT
