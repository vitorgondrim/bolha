const { test, registerFixture } = require('./isolatedTest.cjs');
const { expect } = require('@playwright/test');
const api = `http://127.0.0.1:${process.env.BOLHA_E2E_API_PORT || 5290}/api`;
const web = `http://127.0.0.1:${process.env.BOLHA_E2E_WEB_PORT || 5291}`;

for (const width of [320, 390, 1440]) {
  test(`mapa vazio e retorno à criação em ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/');
    await expect(page.getByText('O mapa está tranquilo por aqui.')).toBeVisible();
    await page.getByRole('button', { name: 'Criar uma bolha' }).click();
    await expect(page).toHaveURL(/\/access/);
    const registration = await registerFixture(page.request, api + '/auth/register', {
      headers: { Origin: web }, data: { username: 'mapa_teste', email: 'mapa@example.test', password: 'BolhaLocal123' },
    });
    expect(registration.status()).toBe(201);
    await page.context().clearCookies();
    await page.getByRole('button', { name: 'Entrar', exact: true }).first().click().catch(() => {});
    await page.locator('#identifier').fill('mapa_teste');
    await page.locator('#password').fill('BolhaLocal123');
    await page.getByRole('button', { name: 'Entrar', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Criar Bolha' })).toBeVisible({ timeout: 15000 });
    await page.goto('/feed');
    await page.getByRole('button', { name: 'Criar uma bolha' }).click();
    await expect(page.getByRole('dialog', { name: 'Criar Bolha' })).toBeVisible();
  });
}

test('carregamento e falha não são mapa vazio', async ({ page }) => {
  test.setTimeout(30000);
  let release;
  const wait = new Promise(resolve => { release = resolve; });
  await page.route('**/api/bubbles?*', async route => {
    await wait;
    await route.fulfill({ status: 503, json: { message: 'Falha simulada' } });
  });
  await page.goto('/feed');
  await expect(page.getByText('As conversas estão chegando…')).toBeVisible();
  await expect(page.getByText('O mapa está tranquilo por aqui.')).toHaveCount(0);
  release();
  await expect(page.getByText('Não foi possível carregar as conversas agora.')).toBeVisible({ timeout: 20000 });
  await expect(page.getByRole('button', { name: 'Tentar novamente' })).toBeVisible();
});
