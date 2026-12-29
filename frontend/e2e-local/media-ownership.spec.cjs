const { test, registerFixture } = require('./isolatedTest.cjs');
const { expect } = require('@playwright/test');
const api = `http://127.0.0.1:${process.env.BOLHA_E2E_API_PORT || 5290}/api`;
const web = `http://127.0.0.1:${process.env.BOLHA_E2E_WEB_PORT || 5291}`;
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64');
const file = { name: 'fixture.png', mimeType: 'image/png', buffer: png };

test('mídia pelo HUD e perfil com duas contas isoladas', async ({ browser }) => {
  const a = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const b = await browser.newContext();
  try {
    for (const ctx of [a, b]) {
      await ctx.route('https://res.cloudinary.com/fixture/**', route => route.fulfill({ contentType: 'image/png', body: png }));
    }
    for (const [ctx, username] of [[a, 'midia_a'], [b, 'midia_b']]) {
      const response = await registerFixture(ctx.request, api + '/auth/register', {
        headers: { Origin: web }, data: { username, email: username + '@example.test', password: 'BolhaLocal123' },
      });
      expect(response.status()).toBe(201);
    }
    const page = await a.newPage();
    await page.goto(web + '/feed');
    await page.getByRole('button', { name: /Abrir navegação/ }).click();
    await page.getByRole('menuitem', { name: 'Criar bolha' }).click();
    const dialog = page.getByRole('dialog', { name: 'Criar Bolha' });
    await dialog.getByPlaceholder('O que você quer dizer?').fill('Foto de teste');
    await dialog.getByPlaceholder('Escreva sua ideia aqui...').fill('Publicação isolada.');
    await dialog.locator('input[type=file]').setInputFiles(file);
    const published = page.waitForResponse(r => r.url() === api + '/bubbles' && r.request().method() === 'POST');
    await dialog.getByRole('button', { name: 'Criar bolha', exact: true }).click();
    const response = await published;
    expect(response.status()).toBe(201);
    const bubble = (await response.json()).bubble;
    expect(bubble.mediaUrl).toContain('/fixture/');
    const headers = { Origin: web };
    expect((await b.request.post(api + '/bubbles', { headers, data: {
      title: 'Tentativa', content: 'Teste', subject: 'Geral', mediaUrl: bubble.mediaUrl,
    } })).status()).toBe(403);
    expect((await b.request.patch(api + '/upload/cover-url', { headers, data: { coverUrl: bubble.mediaUrl } })).status()).toBe(403);
    expect((await b.request.delete(api + '/bubbles/' + bubble._id, { headers })).status()).toBe(403);
    await page.getByRole('button', { name: /Abrir navegação/ }).click();
    await page.getByRole('menuitem', { name: 'Perfil' }).click();
    await page.getByRole('button', { name: 'Editar perfil' }).click();
    const avatar = page.waitForResponse(r => r.url() === api + '/upload/avatar' && r.request().method() === 'PATCH');
    await page.locator('input[type=file]').first().setInputFiles(file);
    expect((await avatar).status()).toBe(200);
    await page.getByRole('button', { name: 'Alterar capa' }).click();
    const cover = page.waitForResponse(r => r.url() === api + '/upload/cover' && r.request().method() === 'PATCH');
    await page.locator('input[type=file]').last().setInputFiles(file);
    expect((await cover).status()).toBe(200);
  } finally { await a.close(); await b.close(); }
});
