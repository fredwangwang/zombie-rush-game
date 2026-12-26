---
name: ui-preview
description: Render high-DPI headless Chromium screenshots of real Zombie Rush UI/HUD components and CSS (src/ui/styles.css), self-inspect them visually with view_file, iterate until crisp, and share the verified preview artifact with the user. Use whenever designing, restyling, or previewing HUD elements, badges, menus, lobbies, or CSS effects.
---

# UI Visual Preview Workflow

Use this skill whenever the user asks to preview UI/HUD changes or whenever you build/polish non-trivial CSS/DOM visual effects (e.g., combo art typography, flames, split-screen HUD, lobbies, menus).

## Rules
- Always render using the **actual** `src/ui/styles.css` and real DOM structure from `src/ui/*` (never hand-draw mockups or approximate CSS).
- Put temporary capture scripts in `<artifactDir>/scratch/<name>.mjs` (never leave scratch scripts in the repository).
- Save rendered PNGs directly inside `<artifactDir>/<name>.png` so they can be embedded in artifacts without copying.
- Always **self-inspect** every rendered PNG with `view_file` before presenting it to the user, and iterate if anything looks clipped, blurry, illegible, or off-spec.

## Procedure

1. **Resolve Playwright from the repo**
   Because the capture script lives in `<artifactDir>/scratch/`, resolve Playwright via `createRequire` rooted at the repository's `package.json`:
   ```js
   import fs from 'node:fs';
   import path from 'node:path';
   import { createRequire } from 'node:module';

   const repoDir = '/home/antigravity/fredwangwang/zombie-rush-game';
   const require = createRequire(path.join(repoDir, 'package.json'));
   const { chromium } = require('playwright');
   const css = fs.readFileSync(path.join(repoDir, 'src/ui/styles.css'), 'utf8');
   ```

2. **Build a structured comparison HTML sheet**
   - Inline `css` verbatim into `<style>${css} ...</style>` plus minimal dark stage layout rules (never override the component's own production classes).
   - Showcase meaningful variations side-by-side:
     - All visual states / rarity tiers / variants.
     - Key animation or progression snapshots (e.g., 92% → 55% → 18% → step-down).
     - Realistic in-context HUD layout (e.g., split-screen divider + corner cards over a subtle map-like grid backdrop).

3. **Capture at 2× DPI in headless Chromium**
   ```js
   const browser = await chromium.launch({ headless: true });
   const page = await browser.newPage({ viewport: { width: 1120, height: 820 }, deviceScaleFactor: 2 });
   await page.setContent(html, { waitUntil: 'load' });
   await page.waitForTimeout(250); // let CSS animations settle into mid-motion
   await page.screenshot({ path: outPath, fullPage: true });
   await browser.close();
   ```
   *(For full interactive or Three.js WebGL scenes, start Vite temporarily or run `npm run build` + serve `dist/`, navigate to the URL, drive state via `window.__debug`, and screenshot.)*

4. **Self-inspect & iterate**
   - Call `view_file` on `<artifactDir>/<name>.png`.
   - Check typography legibility over both dark and bright regions, glow/flame silhouette crispness, alignment across Chinese & English labels, and split-screen corner fit.
   - If anything can be improved, edit `src/ui/*`, re-run the capture script, and re-inspect with `view_file`.

5. **Present to the user**
   - Write a user-facing markdown artifact `<artifactDir>/<name>.md` (`UserFacing: true`, `RequestFeedback: false`) embedding `![caption](<artifactDir>/<name>.png)`.
   - Link the artifact in your concise reply.
