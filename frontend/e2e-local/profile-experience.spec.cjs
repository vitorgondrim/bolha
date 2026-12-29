const { registerFixture } = require('./isolatedTest.cjs');
const { test, seedProfileFixture, expireProfileFixtureBubble } = require('./isolatedTest.cjs');
const { expect } = require('@playwright/test');
const path = require('node:path');
const api = 'http://127.0.0.1:' + (process.env.BOLHA_E2E_API_PORT || 5290) + '/api';
const web = 'http://127.0.0.1:' + (process.env.BOLHA_E2E_WEB_PORT || 5291);
const cover = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="400"><path fill="#28594d" d="M0 0h800v400H0z"/><circle fill="#7fae93" cx="240" cy="130" r="90"/></svg>');
const bio = 'Uma bio de teste com informações completas para conferir a leitura do perfil em telas pequenas e grandes. '.repeat(2).slice(0, 150);

test('nome, conquistas e histórico persistem pelo Perfil', async ({ browser }) => {
  const context = await browser.newContext();
  const other = await browser.newContext();
  try {
    const register = async (ctx, username) => {
      const res = await registerFixture(ctx.request, api + '/auth/register', { headers: { Origin: web }, data: { username, email: username + '@example.test', password: 'BolhaLocal123' } });
      expect(res.status()).toBe(201); return (await res.json()).user;
    };
    const owner = await register(context, 'perfil_visual');
    await register(other, 'perfil_interacao');
    await seedProfileFixture(owner.id, { coverUrl: cover, bio, commonThemes: ['Cinema', 'Praia', 'Música', 'Habbo'], totalBubblesCreated: 25, totalSoprosGiven: 15, timesLeaked: 5, maxBubbleLifeMinutes: 1440 });
    const bubble = await context.request.post(api + '/bubbles', { headers: { Origin: web }, data: { title: 'Conversa de teste', content: 'Ideia fictícia', subject: 'Cinema' } });
    expect(bubble.status()).toBe(201);
    const id = (await bubble.json()).bubble._id;
    const headers = { Origin: web };
    expect((await other.request.patch(api + '/bubbles/' + id + '/like', { headers })).status()).toBe(200);
    expect((await other.request.post(api + '/bubbles/' + id + '/sopro', { headers })).status()).toBe(200);
    expect((await other.request.post(api + '/bubbles/' + id + '/comment', { headers, data: { text: 'Comentário fictício' } })).status()).toBe(201);
    await expireProfileFixtureBubble(id);
    const page = await context.newPage();
    for (const width of [1440, 390, 320]) {
      await page.setViewportSize({ width, height: width === 1440 ? 900 : 844 });
      await page.goto(web + '/feed');
      await page.getByRole('button', { name: /Abrir navegação/ }).click();
      await page.getByRole('menuitem', { name: 'Perfil' }).click();
      await expect(page.getByRole('button', { name: 'Editar perfil' })).toBeVisible();
      await page.getByRole('button', { name: 'Editar perfil' }).click();
      await page.getByLabel('Nome de exibição').fill('Nome de Exibição');
      const badgeGroup = page.getByRole('group', { name: 'Conquistas em destaque' });
      if (!await badgeGroup.getByRole('checkbox', { name: /Sobrevivente/ }).isChecked()) {
        await badgeGroup.getByRole('checkbox', { name: /O estouro/i }).uncheck();
      }
      await badgeGroup.getByRole('checkbox', { name: /Sobrevivente/ }).check();
      const move = badgeGroup.getByRole('button', { name: /Mover Sobrevivente para cima/ });
      if (await move.isEnabled()) await move.click();
      await page.getByRole('button', { name: 'Salvar', exact: true }).click();
      const identity = page.locator(width < 768 ? '.profile-mobile-spheres__identity h1' : '.profile-sphere__display-name');
      await expect(identity).toHaveText('Nome de Exibição');
      await page.reload();
      await expect(page.getByRole('button', { name: 'Editar perfil' })).toBeVisible();
      const persisted = await (await context.request.get(api + '/users/me')).json();
      expect(persisted.user.displayName).toBe('Nome de Exibição');
      expect(persisted.user.featuredBadges).toEqual(width === 1440
        ? ['fura_bolha', 'sobrevivente', 'soprador_lendario']
        : ['sobrevivente', 'fura_bolha', 'soprador_lendario']);
      expect(persisted.user.receivedInteractions).toMatchObject({ likes: 1, sopros: 1, comments: 1 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      const section = page.locator(width < 768 ? '.profile-mobile-spheres' : '.profile-sphere');
      await expect(section).toContainText('Nome de Exibição');
      await expect(section).toContainText(bio);
      if (process.env.BOLHA_SCREENSHOT_DIR) await page.screenshot({ fullPage: true, path: path.join(process.env.BOLHA_SCREENSHOT_DIR, 'profile-refined-' + width + '.png') });
    }
  } finally { await context.close(); await other.close(); }
});
