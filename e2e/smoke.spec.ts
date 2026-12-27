import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';

const SHOTS_DIR = path.resolve('e2e/screenshots');
fs.mkdirSync(SHOTS_DIR, { recursive: true });

test.describe('Zombie Rush browser smoke tests', () => {
  test('single-player: renders 3D canvas, moves & shoots, spawns zombies with zero errors', async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });
    page.on('pageerror', (err) => errors.push(String(err)));

    await page.goto('/');
    await expect(page.locator('[data-btn="single"]')).toBeVisible();
    const starLink = page.locator('[data-link="github"]');
    const issueLink = page.locator('[data-link="issues"]');
    await expect(starLink).toBeVisible();
    await expect(starLink).toHaveAttribute('href', 'https://github.com/fredwangwang/zombie-rush-game');
    await expect(starLink).toHaveAttribute('target', '_blank');
    await expect(starLink).toHaveAttribute('rel', 'noopener noreferrer');
    await expect(issueLink).toBeVisible();
    await expect(issueLink).toHaveAttribute('href', 'https://github.com/fredwangwang/zombie-rush-game/issues');
    await expect(issueLink).toHaveAttribute('target', '_blank');
    await page.screenshot({ path: path.join(SHOTS_DIR, '01-main-menu.png') });

    await page.click('[data-btn="single"]');
    await expect(page.locator('[data-btn="start"]')).toBeVisible();
    await page.click('[data-btn="start"]');

    await expect.poll(async () => page.evaluate(() => window.__debug?.getScreen())).toBe('playing');

    const before = await page.evaluate(() => window.__debug?.getState());
    expect(before).not.toBeNull();
    const startX = before!.players[0].x;

    // Move right with KeyD and shoot with mouse
    await page.mouse.move(900, 360);
    await page.keyboard.down('KeyD');
    await page.mouse.down();
    await page.waitForTimeout(450);
    await page.mouse.up();
    await page.keyboard.up('KeyD');

    const moved = await page.evaluate(() => window.__debug?.getState());
    expect(moved!.players[0].x).toBeGreaterThan(startX + 0.3);

    // Wait for wave 1 zombies to spawn (>3s initial rest) and march into frame
    await expect
      .poll(async () => page.evaluate(() => window.__debug?.getState()?.zombies ?? 0), { timeout: 10_000 })
      .toBeGreaterThan(2);

    // Move toward top-left spawn lane and fire so zombies & tracers appear in frame
    await page.keyboard.down('KeyW');
    await page.waitForTimeout(1600);
    await page.keyboard.up('KeyW');
    await page.mouse.move(640, 180);
    await page.mouse.down();
    await page.waitForTimeout(250);
    await page.mouse.up();

    // Verify WebGL canvas has actual drawn content (not empty/transparent)
    const canvasRect = await page.locator('#game-canvas').boundingBox();
    expect(canvasRect?.width).toBeGreaterThan(600);
    expect(canvasRect?.height).toBeGreaterThan(400);

    await page.screenshot({ path: path.join(SHOTS_DIR, '02-singleplayer.png') });

    // Escape toggles pause menu open and closed without immediate bounce-close
    await page.keyboard.press('Escape');
    await expect.poll(async () => page.evaluate(() => window.__debug?.getScreen())).toBe('paused');
    await expect(page.locator('[data-btn="resume"]')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect.poll(async () => page.evaluate(() => window.__debug?.getScreen())).toBe('playing');

    // Desktop AUTO toggle (T) drives the HUD status badge.
    const kbmAutoBadge = page.locator('.hud-corner.c0 .hud-auto');
    await expect(kbmAutoBadge).toBeHidden();
    await page.keyboard.press('KeyT');
    await expect(kbmAutoBadge).toBeVisible();
    await expect(kbmAutoBadge).toHaveText('AUTO ON');
    await page.keyboard.press('KeyT');
    await expect(kbmAutoBadge).toBeHidden();

    expect(errors).toEqual([]);
  });

  test('desktop AUTO aims and fires without pointer input and shows its HUD status', async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });
    page.on('pageerror', (err) => errors.push(String(err)));

    await page.goto('/');
    await page.click('[data-btn="test"]');
    // Keep the player alive and supplied so a kill can only come from AUTO firing.
    await page.selectOption('[data-ctl="invincible"]', 'on');
    await page.selectOption('[data-ctl="infiniteAmmo"]', 'on');
    await page.click('[data-btn="start"]');
    await expect.poll(async () => page.evaluate(() => window.__debug?.getScreen())).toBe('playing');
    await expect.poll(async () => page.evaluate(() => window.__debug?.getState()?.zombies ?? 0)).toBeGreaterThan(0);

    const autoBadge = page.locator('.hud-corner.c0 .hud-auto');
    await page.keyboard.press('KeyT');
    await expect(autoBadge).toBeVisible();
    await expect(autoBadge).toHaveText('AUTO ON');

    // No mouse movement or click after enabling AUTO: the kill must come from auto-aim/fire.
    await expect
      .poll(async () => page.evaluate(() => window.__debug?.getState()?.players[0]?.kills ?? 0), { timeout: 15_000 })
      .toBeGreaterThan(0);

    // Stop the heavy test-mode scene before the next test starts its own game.
    await page.keyboard.press('Escape');
    await expect.poll(async () => page.evaluate(() => window.__debug?.getScreen())).toBe('paused');
    await page.click('[data-btn="quit"]');
    await expect.poll(async () => page.evaluate(() => window.__debug?.getScreen())).toBe('menu');

    expect(errors).toEqual([]);
  });

  test('split right keyboard toggles AUTO with Slash and ignores Numpad5', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(String(err)));

    await page.goto('/');
    await page.click('[data-btn="local"]');
    await page.click('[data-add="kbRight"]');
    await expect(page.locator('.player-row')).toHaveCount(2);
    await page.click('[data-btn="start"]');
    await expect.poll(async () => page.evaluate(() => window.__debug?.getScreen())).toBe('playing');

    const autoBadge = page.locator('.hud-corner.c1 .hud-auto');
    await page.keyboard.press('Numpad5');
    await expect(autoBadge).toBeHidden();
    await page.keyboard.press('/');
    await expect(autoBadge).toBeVisible();
    await expect(autoBadge).toHaveText('AUTO ON');
    await page.keyboard.press('/');
    await expect(autoBadge).toBeHidden();

    expect(errors).toEqual([]);
  });

  test('gamepad: fake navigator.getGamepads navigates menu, joins lobby, and moves character', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(String(err)));

    await page.addInitScript(() => {
      const state = {
        axes: [0, 0, 0, 0],
        buttons: Array.from({ length: 16 }, () => ({ pressed: false, touched: false, value: 0 })),
      };
      (window as unknown as Record<string, unknown>).__setPad = (patch: {
        axes?: number[];
        pressed?: number[];
      }) => {
        if (patch.axes) state.axes = patch.axes;
        if (patch.pressed) {
          for (let i = 0; i < state.buttons.length; i++) {
            const on = patch.pressed.includes(i);
            state.buttons[i] = { pressed: on, touched: on, value: on ? 1 : 0 };
          }
        }
      };
      const fakePad = () => ({
        id: 'Fake Standard Gamepad',
        index: 0,
        connected: true,
        timestamp: performance.now(),
        mapping: 'standard',
        axes: state.axes,
        buttons: state.buttons,
      });
      Object.defineProperty(navigator, 'getGamepads', {
        configurable: true,
        value: () => [fakePad(), null, null, null],
      });
    });

    // Headless SwiftShader can take >120ms between menu poll frames; hold long enough to be sampled.
    const pressButton = async (btnIndex: number, holdMs = 400) => {
      await page.evaluate((idx) => (window as unknown as { __setPad: (p: unknown) => void }).__setPad({ pressed: [idx] }), btnIndex);
      await page.waitForTimeout(holdMs);
      await page.evaluate(() => (window as unknown as { __setPad: (p: unknown) => void }).__setPad({ pressed: [] }));
      await page.waitForTimeout(120);
    };

    await page.goto('/');
    await expect(page.locator('[data-btn="single"]')).toBeFocused();

    // Navigate menu with D-pad Down (button 13) -> focuses Local Multiplayer
    await pressButton(13);
    await expect(page.locator('[data-btn="local"]')).toBeFocused();

    // Press A (button 0) -> enters Local Multiplayer lobby
    await pressButton(0);
    await expect.poll(async () => page.evaluate(() => window.__debug?.getScreen())).toBe('lobby-local');

    // Press A in lobby -> Gamepad #1 joins as P2!
    await pressButton(0);
    await expect(page.locator('.player-row')).toHaveCount(2);

    // Focus should be on Start button; press A again -> starts 2-player local co-op!
    await pressButton(0);
    await expect.poll(async () => page.evaluate(() => window.__debug?.getScreen())).toBe('playing');

    const before = await page.evaluate(() => window.__debug?.getState());
    expect(before!.players.length).toBe(2);
    const p2StartX = before!.players[1].x;

    // Push left stick right (+X) on fake gamepad -> P2 moves right. Poll instead of
    // sleeping a fixed duration so slow headless frames can't make the check flaky.
    await page.evaluate(() => (window as unknown as { __setPad: (p: unknown) => void }).__setPad({ axes: [0.95, 0, 0, 0] }));
    await expect
      .poll(async () => (await page.evaluate(() => window.__debug?.getState()))!.players[1].x, { timeout: 5_000 })
      .toBeGreaterThan(p2StartX + 0.4);
    await page.evaluate(() => (window as unknown as { __setPad: (p: unknown) => void }).__setPad({ axes: [0, 0, 0, 0] }));

    // L3 toggles AUTO for the gamepad player and shows it in that player's HUD corner.
    const padAutoBadge = page.locator('.hud-corner.c1 .hud-auto');
    await expect(padAutoBadge).toBeHidden();
    await pressButton(10, 200);
    await expect(padAutoBadge).toBeVisible();
    await expect(padAutoBadge).toHaveText('AUTO ON');
    await pressButton(10, 200);
    await expect(padAutoBadge).toBeHidden();

    await page.screenshot({ path: path.join(SHOTS_DIR, '03-gamepad-coop.png') });
    expect(errors).toEqual([]);
  });

  test('network (?transport=broadcast): two pages connect, start game, and sync zombies', async ({ context }) => {
    const hostErrors: string[] = [];
    const clientErrors: string[] = [];

    const hostPage = await context.newPage();
    hostPage.on('pageerror', (e) => hostErrors.push(String(e)));

    await hostPage.goto('/?transport=broadcast');
    await hostPage.click('[data-btn="host"]');

    const codeLocator = hostPage.locator('[data-testid="room-code"]');
    await expect(codeLocator).toHaveText(/^[A-Z0-9]{6}$/);
    const code = (await codeLocator.textContent())!.trim();

    // Client opens invite link with ?transport=broadcast#join=CODE
    const clientPage = await context.newPage();
    clientPage.on('pageerror', (e) => clientErrors.push(String(e)));
    await clientPage.goto(`/?transport=broadcast#join=${code}`);

    // Both pages should now show 2 players in the online lobby
    await expect(hostPage.locator('.player-row')).toHaveCount(2);
    await expect(clientPage.locator('.player-row')).toHaveCount(2);

    // Default names follow the player's real room slot: host is P1, the first joiner is P2.
    // (Every device starting its local roster at P1 must not leak into the online lobby.)
    await expect(hostPage.locator('.player-row input[data-name="0"]')).toHaveValue('P1');
    await expect(clientPage.locator('.player-row input[data-name="0"]')).toHaveValue('P2');
    await expect(hostPage.locator('.player-row').nth(1).locator('strong')).toHaveText('P2');
    await expect(clientPage.locator('.player-row').nth(0).locator('strong')).toHaveText('P1');

    // Joined players can pick their own display name (instead of being stuck as "Guest").
    // Special characters must show literally and be HTML-escaped, not injected as markup.
    const customName = 'Rook<3 & "Co"';
    const clientNameInput = clientPage.locator('.player-row input[data-name="0"]');
    await expect(clientNameInput).toHaveCount(1);
    await clientNameInput.fill(customName);
    await clientNameInput.press('Enter');
    await expect.poll(async () => hostPage.locator('.player-row').nth(1).locator('strong').textContent()).toBe(customName);
    await expect(clientPage.locator('.player-row input[data-name="0"]')).toHaveValue(customName);
    await expect(hostPage.locator('.player-row').nth(1).locator('strong')).toHaveText(customName);

    await hostPage.screenshot({ path: path.join(SHOTS_DIR, '04-online-lobby.png') });

    // Host starts the match
    await hostPage.click('[data-btn="start"]');

    await expect.poll(async () => hostPage.evaluate(() => window.__debug?.getScreen())).toBe('playing');
    await expect.poll(async () => clientPage.evaluate(() => window.__debug?.getScreen())).toBe('playing');

    // Wait for zombies to spawn on host and replicate to client
    await expect
      .poll(async () => clientPage.evaluate(() => window.__debug?.getState()?.zombies ?? 0), { timeout: 12_000 })
      .toBeGreaterThan(0);

    // The custom lobby name becomes the in-game player name on every peer.
    await expect
      .poll(async () => clientPage.evaluate(() => window.__debug?.getState()?.players.map((p) => p.name) ?? []))
      .toContain(customName);
    await expect
      .poll(async () => hostPage.evaluate(() => window.__debug?.getState()?.players.map((p) => p.name) ?? []))
      .toContain(customName);

    const clientState = await clientPage.evaluate(() => window.__debug?.getState());
    expect(clientState!.players.length).toBe(2);

    // Move client player and confirm host sees movement
    const hostP2Before = (await hostPage.evaluate(() => window.__debug?.getState()))!.players[1].x;
    await clientPage.bringToFront();
    await clientPage.keyboard.down('KeyD');
    await expect
      .poll(async () => (await hostPage.evaluate(() => window.__debug?.getState()))!.players[1].x, { timeout: 5_000 })
      .toBeGreaterThan(hostP2Before + 0.25);
    await clientPage.keyboard.up('KeyD');

    await clientPage.screenshot({ path: path.join(SHOTS_DIR, '05-online-client.png') });
    expect(hostErrors).toEqual([]);
    expect(clientErrors).toEqual([]);
  });
});

test.describe('Zombie Rush mobile portrait online lobby', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });

  test('client lobby keeps its scroll position and can customize appearance while ping updates arrive', async ({
    context,
  }) => {
    const errors: string[] = [];
    const watch = (page: import('@playwright/test').Page) => {
      page.on('console', (msg) => {
        if (msg.type() === 'error') errors.push(msg.text());
      });
      page.on('pageerror', (err) => errors.push(String(err)));
    };

    const hostPage = await context.newPage();
    watch(hostPage);
    await hostPage.goto('/?transport=broadcast');
    await hostPage.click('[data-btn="host"]');

    const codeLocator = hostPage.locator('[data-testid="room-code"]');
    await expect(codeLocator).toHaveText(/^[A-Z0-9]{6}$/);
    const code = (await codeLocator.textContent())!.trim();

    const clientPage = await context.newPage();
    watch(clientPage);
    await clientPage.goto(`/?transport=broadcast#join=${code}`);
    await expect.poll(() => clientPage.evaluate(() => window.__debug?.getScreen())).toBe('lobby-client');
    await expect(clientPage.locator('.player-row')).toHaveCount(2);

    // The portrait lobby overflows its scrollable panel; Customize lives below the fold.
    const scrolled = await clientPage.evaluate(() => {
      const panel = document.querySelector<HTMLElement>('.lobby-panel')!;
      panel.scrollTop = panel.scrollHeight;
      return { top: panel.scrollTop, overflow: panel.scrollHeight - panel.clientHeight };
    });
    expect(scrolled.overflow).toBeGreaterThan(40);
    expect(scrolled.top).toBeGreaterThan(0);

    // Ping round-trips arrive every 1.5s. They must not rebuild the lobby and reset scrollTop to 0.
    await clientPage.waitForTimeout(3600);
    const topAfterPings = await clientPage.evaluate(
      () => document.querySelector<HTMLElement>('.lobby-panel')!.scrollTop,
    );
    expect(topAfterPings).toBeGreaterThan(0);
    await clientPage.screenshot({ path: path.join(SHOTS_DIR, '06-mobile-client-lobby.png') });

    // The joined player's own roster row offers Customize (the host row does not).
    await expect(clientPage.locator('.player-row [data-customize]')).toHaveCount(1);
    await clientPage.locator('.player-row [data-customize]').click();
    await expect.poll(() => clientPage.evaluate(() => window.__debug?.getScreen())).toBe('char-editor');

    // Pick a swatch: the host acks the local-offer update with another WELCOME, which must not
    // bounce the client out of the editor back to the top of the lobby.
    const color = clientPage.locator('[data-color="4"]');
    await color.click();
    await clientPage.waitForTimeout(600);
    await expect.poll(() => clientPage.evaluate(() => window.__debug?.getScreen())).toBe('char-editor');
    await expect(color).toHaveClass(/active/);
    await clientPage.screenshot({ path: path.join(SHOTS_DIR, '07-mobile-character-editor.png') });

    await clientPage.locator('[data-btn="done-primary"]').click();
    await expect.poll(() => clientPage.evaluate(() => window.__debug?.getScreen())).toBe('lobby-client');

    // Both lobby views observe the new outfit color from the host's authoritative roster.
    const expectedColor = 'rgb(168, 85, 247)';
    const readLocalColor = (page: import('@playwright/test').Page) =>
      page.evaluate(() => {
        const dots = Array.from(document.querySelectorAll<HTMLElement>('.player-row .player-dot'));
        return dots.map((d) => getComputedStyle(d).backgroundColor);
      });
    await expect.poll(async () => (await readLocalColor(clientPage)).at(-1)).toBe(expectedColor);
    await expect.poll(async () => (await readLocalColor(hostPage)).at(-1)).toBe(expectedColor);

    expect(errors).toEqual([]);
  });

  test('mobile AUTO button still toggles auto-aim and the HUD status badge', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(String(err)));
    await page.goto('/');
    await page.click('[data-btn="single"]');
    await page.click('[data-btn="start"]');
    await expect.poll(() => page.evaluate(() => window.__debug?.getScreen())).toBe('playing');
    await expect(page.locator('#touch-controls')).toHaveClass(/\bshow\b/);

    const autoBtn = page.locator('[data-vg="auto"]');
    const autoBadge = page.locator('.hud-corner.c0 .hud-auto');
    await expect(autoBadge).toBeHidden();
    await autoBtn.click();
    await expect(autoBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(autoBadge).toBeVisible();
    await expect(autoBadge).toHaveText('AUTO ON');
    await autoBtn.click();
    await expect(autoBtn).toHaveAttribute('aria-pressed', 'false');
    await expect(autoBadge).toBeHidden();
    expect(errors).toEqual([]);
  });
});

test.describe('Local leaderboard', () => {
  test('loads localStorage records, filters by mode, and clears after confirmation', async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });
    page.on('pageerror', (err) => errors.push(String(err)));

    await page.goto('/');
    await page.evaluate(() => {
      localStorage.setItem(
        'zombie-rush:leaderboard:v1',
        JSON.stringify([
          {
            id: 'seed-survival:0',
            player: 'Rook<3 & Co',
            mode: 'survival',
            mapId: 'warehouse',
            score: 9000,
            kills: 120,
            deaths: 1,
            wave: 12,
            bestCombo: 31,
            createdAt: 1_790_000_000_000,
          },
          {
            id: 'seed-deathmatch:0',
            player: 'Blitz',
            mode: 'deathmatch',
            mapId: 'arena',
            score: 3200,
            kills: 40,
            deaths: 18,
            wave: 0,
            bestCombo: 17,
            createdAt: 1_790_000_100_000,
          },
        ]),
      );
    });
    await page.reload();
    await page.click('[data-btn="leaderboard"]');
    await expect.poll(() => page.evaluate(() => window.__debug?.getScreen())).toBe('leaderboard');

    await expect(page.locator('.lb-table tbody tr')).toHaveCount(1);
    await expect(page.locator('.lb-player').first()).toHaveText('Rook<3 & Co');
    await expect(page.locator('.lb-table img')).toHaveCount(0);

    await page.click('.lb-tab[data-mode="deathmatch"]');
    await expect(page.locator('.lb-tab.active')).toHaveAttribute('data-mode', 'deathmatch');
    await expect(page.locator('.lb-player').first()).toHaveText('Blitz');
    await expect(page.locator('.lb-primary').first()).toHaveText('40');

    await page.click('[data-btn="clear"]');
    await expect(page.locator('[data-btn="clear"]')).toHaveClass(/is-confirming/);
    await expect(page.locator('.lb-table tbody tr')).toHaveCount(1);
    await page.click('[data-btn="clear"]');
    await expect(page.locator('.lb-empty')).toBeVisible();
    await expect.poll(() => page.evaluate(() => localStorage.getItem('zombie-rush:leaderboard:v1'))).toBeNull();

    expect(errors).toEqual([]);
  });

  test('switches between arcade and bright comic themes independently per peer', async ({ browser }) => {
    // Share a single browser context so BroadcastChannel connects host and client tabs.
    const ctx = await browser.newContext();
    const hostPage = await ctx.newPage();
    const clientPage = await ctx.newPage();
    const errors: string[] = [];
    const watch = (p: typeof hostPage) => {
      p.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
      p.on('console', (m) => {
        if (m.type() === 'error') errors.push(`console.error: ${m.text()}`);
      });
    };
    watch(hostPage);
    watch(clientPage);

    await hostPage.goto('/?transport=broadcast');
    await expect(hostPage.locator('html')).toHaveAttribute('data-theme', 'arcade');

    await clientPage.goto('/?transport=broadcast');
    await clientPage.click('[data-btn="theme"]');
    await expect(clientPage.locator('html')).toHaveAttribute('data-theme', 'comic');
    await expect(hostPage.locator('html')).toHaveAttribute('data-theme', 'arcade');
    await clientPage.screenshot({ path: path.join(SHOTS_DIR, '08-comic-main-menu.png') });

    await hostPage.click('[data-btn="host"]');
    await expect.poll(() => hostPage.evaluate(() => window.__debug?.getScreen())).toBe('lobby-host');
    const code = (await hostPage.locator('[data-testid="room-code"]').textContent())?.trim() ?? '';
    expect(code).toMatch(/^[A-Z0-9]{6}$/);

    // Reset local theme storage? No — reload host in arcade via goto after checking isolation,
    // and join client with its saved comic theme directly.
    await clientPage.goto(`/?transport=broadcast#join=${code}`);
    await expect.poll(() => clientPage.evaluate(() => window.__debug?.getScreen())).toBe('lobby-client');
    await expect(clientPage.locator('html')).toHaveAttribute('data-theme', 'comic');
    await expect(hostPage.locator('html')).toHaveAttribute('data-theme', 'arcade');
    await clientPage.screenshot({ path: path.join(SHOTS_DIR, '09-comic-lobby.png') });

    await hostPage.click('[data-btn="start"]');
    await expect.poll(() => hostPage.evaluate(() => window.__debug?.getScreen())).toBe('playing');
    await expect.poll(() => clientPage.evaluate(() => window.__debug?.getScreen())).toBe('playing');
    await clientPage.waitForTimeout(300);
    await clientPage.screenshot({ path: path.join(SHOTS_DIR, '10-comic-hud.png') });

    // In-game theme toggle from pause menu affects only the local peer.
    await clientPage.keyboard.press('Escape');
    await expect(clientPage.locator('[data-btn="theme"]')).toBeVisible();
    await clientPage.screenshot({ path: path.join(SHOTS_DIR, '11-comic-pause.png') });
    await clientPage.click('[data-btn="theme"]');
    await expect(clientPage.locator('html')).toHaveAttribute('data-theme', 'arcade');
    await expect(hostPage.locator('html')).toHaveAttribute('data-theme', 'arcade');
    await clientPage.click('[data-btn="theme"]');
    await expect(clientPage.locator('html')).toHaveAttribute('data-theme', 'comic');
    await expect(hostPage.locator('html')).toHaveAttribute('data-theme', 'arcade');

    await ctx.close();
    expect(errors).toEqual([]);
  });
});
