const { test, registerFixture, expireProfileFixtureBubble } = require('./isolatedTest.cjs');
const { expect } = require('@playwright/test');
const api = `http://127.0.0.1:${process.env.BOLHA_E2E_API_PORT || 5290}/api`;
const web = `http://127.0.0.1:${process.env.BOLHA_E2E_WEB_PORT || 5291}`;

test('mapa e leitura deixam de mostrar uma bolha quando ela expira', async ({ browser }) => {
  const contexts = [
    await browser.newContext({ viewport: { width: 1440, height: 900 } }),
    await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true }),
  ];
  try {
    for (const [index, context] of contexts.entries()) {
      const username = 'expira_teste_' + index;
      expect((await registerFixture(context.request, api + '/auth/register', { headers: { Origin: web },
        data: { username, email: username + '@example.test', password: 'BolhaLocal123' } })).status()).toBe(201);
    }
    const created = await contexts[0].request.post(api + '/bubbles', { headers: { Origin: web },
      data: { title: 'Prazo da conversa', content: 'Conteúdo fictício com prazo.', subject: 'Cinema' } });
    expect(created.status()).toBe(201);
    const { bubble } = await created.json();
    await expireProfileFixtureBubble(bubble._id, new Date(Date.now() + 12000));
    const pages = await Promise.all(contexts.map(context => context.newPage()));
    await Promise.all(pages.map(async page => {
      await page.goto(web + '/feed');
      await expect(page.getByRole('button', { name: /Abrir conversa: Prazo da conversa/ })).toBeVisible();
    }));
    await pages[0].getByRole('button', { name: /Abrir conversa: Prazo da conversa/ }).click();
    await expect(pages[0].getByText('Conteúdo fictício com prazo.').first()).toBeVisible();
    await expect(pages[1].getByRole('button', { name: /Abrir conversa: Prazo da conversa/ })).toHaveCount(0, { timeout: 18000 });
    await expect(pages[0]).toHaveURL(/\/feed/, { timeout: 18000 });
    expect((await contexts[1].request.get(api + '/bubbles/' + bubble._id)).status()).toBe(404);
    expect((await contexts[1].request.post(api + '/bubbles/' + bubble._id + '/sopro', { headers: { Origin: web } })).status()).toBe(410);
  } finally { await Promise.all(contexts.map(context => context.close())); }
});
