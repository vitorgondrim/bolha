const { test, registerFixture } = require('./isolatedTest.cjs');
const { expect } = require('@playwright/test');
const api = `http://127.0.0.1:${process.env.BOLHA_E2E_API_PORT || 5290}/api`;
const web = `http://127.0.0.1:${process.env.BOLHA_E2E_WEB_PORT || 5291}`;

for (const width of [320, 360, 390, 1440]) {
  test(`entrada pública e autenticada em ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const nav = page.getByRole('button', { name: /Abrir navegação/ });
    for (const entry of ['/', '/feed']) {
      await page.goto(entry);
      await expect(nav).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }
    const response = await registerFixture(page.request, api + '/auth/register', {
      headers: { Origin: web },
      data: { username: 'route_test', email: 'route@example.test', password: 'BolhaLocal123' },
    });
    expect(response.status()).toBe(201);
    for (const entry of ['/', '/feed']) {
      await page.goto(entry);
      await expect(nav).toBeVisible();
      await nav.focus();
      await page.keyboard.press('Enter');
      await expect(page.getByRole('menu', { name: 'Navegação principal' })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(nav).toBeFocused();
    }
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior)).toBe('auto');
  });
}
