const { test, registerFixture } = require('./isolatedTest.cjs');
const { expect } = require('@playwright/test');
const api = `http://127.0.0.1:${process.env.BOLHA_E2E_API_PORT || 5290}/api`;
const web = `http://127.0.0.1:${process.env.BOLHA_E2E_WEB_PORT || 5291}`;

test('publicações identificadas em sessões independentes e mapa visitante', async ({ browser }) => {
  const contexts = [await browser.newContext({ viewport: { width: 1440, height: 900 } }),
    await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true })];
  const guest = await browser.newContext({ viewport: { width: 320, height: 844 }, hasTouch: true });
  try {
    for (const [index, context] of contexts.entries()) {
      const username = `autor_teste_${index}`;
      expect((await registerFixture(context.request, api + '/auth/register', { headers: { Origin: web },
        data: { username, email: username + '@example.test', password: 'BolhaLocal123' } })).status()).toBe(201);
      const page = await context.newPage();
      await page.goto(web + '/feed');
      await page.getByRole('button', { name: /Abrir navegação/ }).click();
      await page.getByRole('menuitem', { name: 'Criar bolha' }).click();
      const dialog = page.getByRole('dialog', { name: 'Criar Bolha' });
      await expect(dialog.getByText(/an[oô]nim/i)).toHaveCount(0);
      await dialog.getByPlaceholder('O que você quer dizer?').fill(`Ideia pública ${index}`);
      await dialog.getByPlaceholder('Escreva sua ideia aqui...').fill('Texto fictício identificado.');
      const response = page.waitForResponse(r => new URL(r.url()).pathname === '/api/bubbles' && r.request().method() === 'POST');
      await dialog.getByRole('button', { name: 'Criar bolha', exact: true }).click();
      const result = await response;
      expect(result.status()).toBe(201);
      const { bubble } = await result.json();
      expect(bubble.isAnonymous).toBe(false);
      expect(bubble.author.username).toBe(username);
      expect(bubble.author).not.toHaveProperty('email');
      await page.goto(`${web}/bubble/${bubble._id}`);
      await expect(page.getByText(`Por @${username}`).filter({ visible: true }).first()).toBeVisible();
    }
    const denied = await guest.request.post(api + '/bubbles', { headers: { Origin: web },
      data: { title: 'Sem sessão', content: 'Texto' } });
    expect(denied.status()).toBe(401);
    const page = await guest.newPage();
    await page.goto(web + '/feed');
    await expect(page.getByRole('button', { name: /Abrir conversa: Ideia pública/ }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: /por @autor_teste_/ }).first()).toBeVisible();
  } finally { await Promise.all([...contexts, guest].map(context => context.close())); }
});
