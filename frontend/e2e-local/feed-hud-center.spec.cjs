const { registerFixture } = require('./isolatedTest.cjs');
const { test } = require('./isolatedTest.cjs');
const { expect } = require('@playwright/test');
const path = require('node:path');
const web = `http://127.0.0.1:${process.env.BOLHA_E2E_WEB_PORT || 5291}`;
const api = `http://127.0.0.1:${process.env.BOLHA_E2E_API_PORT || 5290}/api`;

test('Centralizar some apenas com o HUD móvel aberto', async ({ browser, request }) => {
  const username = 'hud' + String(Date.now()).slice(-8);
  const headers = { Origin: web };
  expect((await registerFixture(request, api + '/auth/register', {
    headers, data: { username, email: username + '@example.test', password: 'BolhaLocal123' },
  })).status()).toBe(201);
  expect((await request.post(api + '/bubbles', {
    headers, data: { title: 'Conversa do mapa local', subject: 'Geral', content: 'Exemplo isolado.' },
  })).status()).toBe(201);
  for (const width of [320, 390, 1440]) {
    const mobile = width < 768;
    const context = await browser.newContext({
      viewport: { width, height: mobile ? 844 : 900 },
      isMobile: mobile, hasTouch: mobile,
    });
    try {
      const page = await context.newPage();
      await page.goto(`${web}/feed`);
      await expect(page.getByRole('button', { name: 'Abrir conversa: Conversa do mapa local' })).toBeVisible();
      const center = page.getByRole('button', { name: 'Centralizar mapa' });
      const toggle = page.getByRole('button', { name: /Abrir navegação/ });
      await expect(center).toBeVisible();
      const initial = await center.boundingBox();
      await capture(page, `feed-hud-${width}-closed`);
      if (mobile) await toggle.tap(); else await toggle.click();
      const menu = page.getByRole('menu', { name: 'Navegação principal' });
      await expect(menu).toBeVisible();
      await menu.evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)));
      if (mobile) {
        await expect(center).toBeHidden();
        expect(await page.locator('.map-center-controls button').evaluate(el => el.getClientRects().length)).toBe(0);
        const box = await menu.boundingBox();
        expect(Math.abs(box.x + box.width / 2 - width / 2)).toBeLessThan(2);
        expect(box.width).toBeLessThanOrEqual(width - 16);
      } else {
        await expect(center).toBeVisible();
        expect(await center.boundingBox()).toEqual(initial);
      }
      await capture(page, `feed-hud-${width}-open`);
      await page.keyboard.press('Escape');
      await expect(menu).toBeHidden();
      await expect(center).toBeVisible();
      expect(await center.boundingBox()).toEqual(initial);
      if (mobile) await center.tap(); else await center.click();
      await expect(page.locator('.map-center-pulse')).toBeAttached();
    } finally {
      await context.close();
    }
  }
});

async function capture(page, name) {
  if (process.env.BOLHA_SCREENSHOT_DIR) {
    await page.screenshot({ path: path.join(process.env.BOLHA_SCREENSHOT_DIR, name + '.png') });
  }
}
