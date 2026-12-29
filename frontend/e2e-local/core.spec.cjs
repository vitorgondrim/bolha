const { test, readTestCode } = require('./isolatedTest.cjs');
const { expect } = require('@playwright/test');
const path = require('node:path');

const api = `http://127.0.0.1:${process.env.BOLHA_E2E_API_PORT || 5290}/api`;
const artifacts = process.env.BOLHA_SCREENSHOT_DIR;

test('public map, registration, creation, account menu and session', async ({ page, browser }) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: /Abrir navegação/ })).toBeVisible();
  await page.goto('/profile');
  await expect(page).toHaveURL(/\/access/);
  await page.goto('/access?mode=register');
  await page.getByLabel('Código de convite').fill('fixture-private-invite-code-only');
  await page.locator('#username').fill('local_vitor');
  await page.locator('#email').fill('local-vitor@example.test');
  await page.locator('#password').fill('BolhaLocal123');
  await page.getByRole('button', { name: 'Criar conta', exact: true }).click();
  await expect(page.getByLabel('Código de 6 dígitos')).toBeVisible();
  await page.getByLabel('Código de 6 dígitos').fill(await readTestCode('local-vitor@example.test'));
  await page.getByLabel('Senha', { exact: true }).fill('BolhaLocal123');
  await page.getByRole('button', { name: 'Confirmar', exact: true }).click();
  await expect(page).toHaveURL(/\/feed/, { timeout: 15000 });
  await page.getByRole('button', { name: /Abrir navegação/ }).click();
  await page.getByRole('menuitem', { name: 'Criar bolha' }).click();
  await page.getByPlaceholder('O que você quer dizer?').fill('Conversa local de teste');
  await page.getByPlaceholder('Escreva sua ideia aqui...').fill('Conteúdo de teste isolado.');
  const created = page.waitForResponse((response) =>
    response.url() === api + '/bubbles' && response.request().method() === 'POST'
  );
  await page.getByRole('button', { name: 'Criar bolha', exact: true }).click();
  const response = await created;
  expect(response.status()).toBe(201);
  await expect(page).toHaveURL(/\/feed$/, { timeout: 10000 });
  const navigation = page.getByRole('button', { name: /Abrir navegação/ });
  await navigation.click();
  const menu = page.getByRole('menu', { name: 'Navegação principal' });
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: 'Perfil' })).toBeVisible();
  await menu.evaluate((element) => Promise.all(element.getAnimations().map((animation) => animation.finished)));
  if (artifacts) await page.screenshot({ path: path.join(artifacts, 'bolha-menu-desktop.png') });
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(navigation).toBeFocused();
  await navigation.click();
  await menu.getByRole('menuitem', { name: 'Perfil' }).click();
  await expect(page.getByRole('button', { name: 'Editar perfil' })).toBeVisible();
  await expect(page).toHaveURL(/\/profile/);
  // O modo atual não exibe Sair no HUD. Encerra a sessão pela API isolada.
  const logout = await page.request.post(api + '/auth/logout', {
    headers: { Origin: `http://127.0.0.1:${process.env.BOLHA_E2E_WEB_PORT || 5291}` },
  });
  expect(logout.ok()).toBeTruthy();
  await page.context().clearCookies();
  await page.goto('/profile');
  await expect(page).toHaveURL(/\/access/);
  await page.goto('/access?mode=login');
  await page.locator('#identifier').fill('local_vitor');
  await page.locator('#password').fill('BolhaLocal123');
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await expect(page).toHaveURL(/\/feed/, { timeout: 15000 });
  await page.reload();
  await expect(navigation).toBeVisible();

  const mobile = await browser.newContext({ viewport: { width: 320, height: 720 }, isMobile: true, hasTouch: true });
  try {
    await mobile.addCookies(await page.context().cookies());
    const narrow = await mobile.newPage();
    await narrow.goto(`http://127.0.0.1:${process.env.BOLHA_E2E_WEB_PORT || 5291}/feed`);
    await narrow.getByRole('button', { name: /Abrir navegação/ }).click();
    const dialog = narrow.getByRole('menu', { name: 'Navegação principal' });
    await expect(dialog).toBeVisible();
    await dialog.evaluate((element) => Promise.all(element.getAnimations().map((animation) => animation.finished)));
    expect(await narrow.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    if (artifacts) await narrow.screenshot({ path: path.join(artifacts, 'bolha-menu-320.png') });
    await narrow.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await narrow.getByRole('button', { name: /Abrir navegação/ }).click();
    await dialog.getByRole('menuitem', { name: 'Explorar' }).click();
    await expect(narrow.getByRole('searchbox', { name: 'Buscar pessoas, bolhas ou temas' })).toBeVisible();
  } finally {
    await mobile.close();
  }
});

test('visitor API cannot read private conversations or publish', async ({ request }) => {
  const summaries = await request.get(api + '/bubbles');
  expect(summaries.status()).toBe(200);
  const data = await summaries.json();
  for (const bubble of data.bubbles || []) {
    expect(bubble).not.toHaveProperty('content');
    expect(bubble).not.toHaveProperty('comments');
  }
  expect((await request.post(api + '/bubbles', { data: { title: 'Teste', content: 'Teste' } })).status()).toBe(401);
  expect((await request.get(api + '/messages')).status()).toBe(410);
});
