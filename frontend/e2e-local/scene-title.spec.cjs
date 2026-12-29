const { registerFixture } = require('./isolatedTest.cjs');
const { test } = require('./isolatedTest.cjs');
const { expect } = require('@playwright/test');
const path = require('node:path');
const api = `http://127.0.0.1:${process.env.BOLHA_E2E_API_PORT || 5290}/api`;
const web = `http://127.0.0.1:${process.env.BOLHA_E2E_WEB_PORT || 5291}`;
const titles = [
  'Olá',
  'Modo programador on 🖥️',
  'O conceito de decoração natalina',
  'Como criar uma decoração de Natal acolhedora em casa',
  '🎄 DecoraçãoNatalinaSuperIluminadaEmCasa ✨',
];

for (const width of [1440, 390, 320]) {
  test(`títulos completos e legíveis em ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const registered = await registerFixture(page.request, api + '/auth/register', {
      headers: { Origin: web },
      data: { username: `title_${width}`, email: `title-${width}@example.test`, password: 'BolhaLocal123' },
    });
    expect(registered.status()).toBe(201);
    for (const title of titles) {
      const created = await page.request.post(api + '/bubbles', {
        headers: { Origin: web }, data: { title, subject: 'Humor', content: 'Conteúdo fictício.' },
      });
      expect(created.status()).toBe(201);
      const id = (await created.json()).bubble._id;
      await page.goto(`${web}/bubble/${id}`);
      const heading = page.locator('.scene-idea__title');
      await expect(heading).toHaveText(title);
      const bounds = await heading.evaluate(el => {
        const rect = el.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(el);
        return {
          size: parseFloat(getComputedStyle(el).fontSize),
          fits: [...range.getClientRects()].every(r => r.left >= rect.left - 1 && r.right <= rect.right + 1),
          noPageOverflow: document.documentElement.scrollWidth <= innerWidth,
        };
      });
      expect(bounds.size).toBeGreaterThanOrEqual(18);
      expect(bounds.fits).toBe(true);
      expect(bounds.noPageOverflow).toBe(true);
      if (title === 'Modo programador on 🖥️' && width === 1440) {
        const lines = await heading.evaluate(el => {
          const range = document.createRange();
          range.selectNodeContents(el);
          return range.getClientRects().length;
        });
        expect(lines).toBe(1);
      }
      if ((title === 'Modo programador on 🖥️' || title === titles[3]) && width === 1440 && process.env.BOLHA_SCREENSHOT_DIR) {
        const sample = title === 'Modo programador on 🖥️' ? 'desktop-mode' : 'desktop-long';
        // Mesma janela e conteúdo, comparando a regra antiga com a nova.
        await heading.evaluate(el => { el.style.textWrap = 'wrap'; el.style.fontSize = ''; });
        await page.screenshot({ path: path.join(process.env.BOLHA_SCREENSHOT_DIR, `title-${sample}-before-${width}.png`) });
        await page.reload();
        await expect(heading).toHaveText(title);
        await page.screenshot({ path: path.join(process.env.BOLHA_SCREENSHOT_DIR, `title-${sample}-after-${width}.png`) });
      }
    }
  });
}
