const { test, registerFixture, markLegacyAnonymousFixture } = require('./isolatedTest.cjs');
const { expect } = require('@playwright/test');
const api = `http://127.0.0.1:${process.env.BOLHA_E2E_API_PORT || 5290}/api`;
const web = `http://127.0.0.1:${process.env.BOLHA_E2E_WEB_PORT || 5291}`;

test('busca pelo HUD não revela publicações anônimas de uma pessoa', async ({ browser }) => {
  const owner = await browser.newContext();
  const reader = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  try {
    for (const [context, username] of [[owner, 'autoranonimo'], [reader, 'leitoranonimo']]) {
      const response = await registerFixture(context.request, api + '/auth/register', {
        headers: { Origin: web }, data: { username, email: username + '@example.test', password: 'BolhaLocal123' },
      });
      expect(response.status()).toBe(201);
    }
    for (const [title, isAnonymous] of [['Ideia reservada', true], ['Ideia pública', false]]) {
      const response = await owner.request.post(api + '/bubbles', { headers: { Origin: web },
        data: { title, content: 'Uma ideia de cinema', subject: 'Cinema' } });
      expect(response.status()).toBe(201);
      if (isAnonymous) await markLegacyAnonymousFixture((await response.json()).bubble._id);
    }
    const page = await reader.newPage();
    await page.goto(web + '/feed');
    await page.getByRole('button', { name: /Abrir navegação/ }).click();
    await page.getByRole('menuitem', { name: 'Explorar' }).click();
    const search = page.getByRole('searchbox', { name: 'Buscar pessoas, bolhas ou temas' });
    await search.fill('@autoranonimo');
    await expect(page.getByRole('button', { name: 'Publicação: Ideia pública' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Publicação: Ideia reservada' })).toHaveCount(0);
    await search.fill('Ideia reservada');
    await expect(page.getByRole('button', { name: 'Publicação: Ideia reservada' })).toBeVisible();
    await page.getByRole('button', { name: 'Publicação: Ideia reservada' }).click();
    await expect(page.getByText('Por @anonimo').filter({ visible: true }).first()).toBeVisible();
  } finally { await owner.close(); await reader.close(); }
});

test('mapa visitante e detalhe autenticado preservam anonimato', async ({ browser }) => {
  const owner = await browser.newContext();
  const reader = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const guest = await browser.newContext({ viewport: { width: 320, height: 844 }, hasTouch: true });
  try {
    for (const [context, username] of [[owner, 'autor_oculto'], [reader, 'leitor_teste']]) {
      const response = await registerFixture(context.request, api + '/auth/register', {
        headers: { Origin: web }, data: { username, email: username + '@example.test', password: 'BolhaLocal123' },
      });
      expect(response.status()).toBe(201);
    }
    const rejected = await owner.request.post(api + '/bubbles', { headers: { Origin: web },
      data: { title: 'Tentativa anônima', content: 'Texto de teste', isAnonymous: true } });
    expect(rejected.status()).toBe(422);
    const created = await owner.request.post(api + '/bubbles', { headers: { Origin: web },
      data: { title: 'Conversa anônima de teste', content: 'Uma ideia sobre cinema', subject: 'Cinema' } });
    expect(created.status()).toBe(201);
    const id = (await created.json()).bubble._id;
    await markLegacyAnonymousFixture(id);
    const publicPage = await guest.newPage();
    const mapResponse = publicPage.waitForResponse(response => new URL(response.url()).pathname === '/api/bubbles' && response.ok());
    await publicPage.goto(web + '/feed');
    const map = await (await mapResponse).json();
    expect(map.bubbles.some(b => b._id === id)).toBe(true);
    expect(JSON.stringify(map)).not.toContain('autor_oculto');
    expect(map.bubbles.find(b => b._id === id)).not.toHaveProperty('author');
    const page = await reader.newPage();
    await page.goto(`${web}/bubble/${id}`);
    await expect(page.getByText('Por @anonimo').filter({ visible: true }).first()).toBeVisible();
    await expect(page.getByText('Por @autor_oculto')).toHaveCount(0);
  } finally { await owner.close(); await reader.close(); await guest.close(); }
});
