const { registerFixture } = require('./isolatedTest.cjs');
const { test } = require('./isolatedTest.cjs');
const { expect, request } = require('@playwright/test');
const path = require('node:path');
const api = `http://127.0.0.1:${process.env.BOLHA_E2E_API_PORT || 5290}/api`;
const web = `http://127.0.0.1:${process.env.BOLHA_E2E_WEB_PORT || 5291}`;

test('ações seguem o arco com espaço para toque em desktop e celular', async ({ page }) => {
  const registered = await registerFixture(page.request, api + '/auth/register', {
    headers: { Origin: web },
    data: { username: 'arc_reader', email: 'arc-reader@example.test', password: 'BolhaLocal123' },
  });
  expect(registered.status()).toBe(201);
  const author = await request.newContext({ extraHTTPHeaders: { Origin: web } });
  let id;
  try {
    expect((await registerFixture(author, api + '/auth/register', {
      data: { username: 'arc_author', email: 'arc-author@example.test', password: 'BolhaLocal123' },
    })).status()).toBe(201);
    const created = await author.post(api + '/bubbles', {
      data: { title: 'Conversa sobre decoração', subject: 'Humor', content: 'Texto fictício para conferir os controles.' },
    });
    expect(created.status()).toBe(201);
    id = (await created.json()).bubble._id;
  } finally { await author.dispose(); }

  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${web}/bubble/${id}`);
    const actions = page.locator('.scene-actions > *');
    await expect(actions).toHaveCount(3);
    const positions = await actions.evaluateAll(elements => {
      const scene = elements[0].closest('.scene-idea').getBoundingClientRect();
      return elements.map(el => {
        const r = el.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2, size: r.width,
          sceneX: scene.left + scene.width / 2, sceneY: scene.top + scene.width / 2, radius: scene.width / 2 };
      });
    });
    for (let i = 0; i < positions.length; i++) {
      const p = positions[i];
      const expectedRadius = p.radius + (width <= 700 ? p.size * .12 : 0);
      expect(Math.abs(Math.hypot(p.x - p.sceneX, p.y - p.sceneY) - expectedRadius)).toBeLessThan(2);
      expect(p.x - p.size / 2).toBeGreaterThanOrEqual(0);
      expect(p.x + p.size / 2).toBeLessThanOrEqual(width);
      if (i) {
        const prev = positions[i - 1];
        expect(p.x).toBeGreaterThan(prev.x);
        expect(p.y).toBeGreaterThan(prev.y);
        expect(Math.hypot(p.x - prev.x, p.y - prev.y)).toBeGreaterThanOrEqual((p.size + prev.size) / 2);
      }
    }
    if (process.env.BOLHA_SCREENSHOT_DIR && width <= 700) {
      const baseline = await page.addStyleTag({ content: `
        .scene-idea { --scene-mobile-radius: 50cqw !important; --scene-action-step: atan2(calc(var(--scene-action-size) * 1.14), 50cqw) !important; }
      ` });
      await page.screenshot({ path: path.join(process.env.BOLHA_SCREENSHOT_DIR, `arc-mobile-previous-${width}.png`) });
      await baseline.evaluate(el => el.remove());
      await page.screenshot({ path: path.join(process.env.BOLHA_SCREENSHOT_DIR, `arc-mobile-refined-${width}.png`) });
    }
    if (width === 1440) {
      const like = page.getByRole('button', { name: /Curtir, \d+ curtidas/ });
      await like.click();
      const gain = page.locator('.scene-gain--desktop.scene-gain--like');
      await expect(gain).toHaveText('+30s');
      const origin = await gain.evaluate(el => {
        for (const animation of el.getAnimations()) { animation.pause(); animation.currentTime = 0; }
        const a = el.getBoundingClientRect();
        const b = el.closest('.scene-idea').querySelector('.scene-actions button').getBoundingClientRect();
        return Math.hypot(a.left + a.width / 2 - b.left - b.width / 2, a.top + a.height / 2 - b.top - b.height / 2);
      });
      expect(origin).toBeLessThan(2);
      await like.click();
      await expect(like).toHaveAttribute('aria-pressed', 'false');
    }
  }
  await page.getByRole('button', { name: /Curtir, \d+ curtidas/ }).click();
  await expect(page.locator('.scene-gain--mobile')).toHaveText('+30s');
  await page.getByRole('button', { name: /Penso assim, \d+ sopros/ }).click();
  await expect(page.locator('.scene-gain--mobile')).toHaveText('+15min');
  await page.getByRole('button', { name: 'Comentários' }).click();
  await expect(page.getByRole('heading', { name: 'Discussão coletiva' })).toBeVisible();
});
