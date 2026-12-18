const { test, expect } = require('@playwright/test');
const { randomBytes } = require('crypto');

test.beforeEach(async ({ page }) => { await page.emulateMedia({ reducedMotion: 'reduce' }); });

function makeUser() {
  const id = randomBytes(7).toString('hex');
  return { username: 'e2e_' + id, email: id + '@bolha.test', password: 'Bolha123' };
}

async function register(page, user = makeUser()) {
  await page.goto('/?mode=register');
  await expect(page.getByRole('heading', { name: 'Criar conta' })).toBeVisible();
  await page.locator('#username').fill(user.username);
  await page.locator('#email').fill(user.email);
  await page.locator('#password').fill(user.password);
  const response = page.waitForResponse(r => r.request().method() === 'POST' && r.url().endsWith('/api/auth/register'));
  await page.getByRole('button', { name: 'Criar conta', exact: true }).click();
  expect((await response).status()).toBe(201);
  await expect(page).toHaveURL(/\/feed$/);
  return user;
}

async function openMenu(page) {
  await page.getByRole('button', { name: /Abrir navegação/ }).click();
  return page.getByRole('menu', { name: 'Navegação principal' });
}

test.describe('Entrada e acesso público', () => {
  test('raiz mostra o mapa sem login', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('.feed-stage')).toBeVisible();
    await expect(page.getByRole('searchbox', { name: 'Pesquisar bolhas publicadas' })).toBeVisible();
  });
  test('área protegida abre a seleção e preserva o destino', async ({ page }) => {
    await page.goto('/profile');
    await expect(page).toHaveURL(/\/access\?returnTo=/);
    await page.getByRole('button', { name: 'Entrar', exact: true }).click();
    await expect(page.locator('#identifier')).toBeVisible();
    expect(new URL(page.url()).searchParams.get('returnTo')).toBe('/profile');
  });
  test('cadastro e links antigos continuam disponíveis', async ({ page }) => {
    await page.goto('/register');
    await expect(page.getByRole('heading', { name: 'Criar conta' })).toBeVisible();
    await expect(page.locator('#username')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Continuar com Google' })).toBeVisible();
  });
  test('senha pode ser exibida e ocultada', async ({ page }) => {
    await page.goto('/?mode=login');
    await page.getByRole('button', { name: 'Mostrar senha' }).click();
    await expect(page.locator('#password')).toHaveAttribute('type', 'text');
    await page.getByRole('button', { name: 'Ocultar senha' }).click();
    await expect(page.locator('#password')).toHaveAttribute('type', 'password');
  });
  test('login inválido permanece no formulário', async ({ page }) => {
    await page.goto('/?mode=login');
    await page.locator('#identifier').fill('inexistente@bolha.test');
    await page.locator('#password').fill('wrongpassword');
    await page.getByRole('button', { name: 'Entrar', exact: true }).click();
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(page).toHaveURL(/mode=login/);
  });
  test('login retorna ao destino protegido', async ({ page }) => {
    const user = await register(page);
    await page.context().clearCookies();
    await page.evaluate(() => localStorage.clear());
    await page.goto('/profile');
    await page.getByRole('button', { name: 'Entrar', exact: true }).click();
    await page.locator('#identifier').fill(user.email);
    await page.locator('#password').fill(user.password);
    await page.getByRole('button', { name: 'Entrar', exact: true }).click();
    await expect(page).toHaveURL(/\/profile$/);
    await expect(page.getByRole('heading', { name: '@' + user.username })).toBeVisible();
  });
});

test.describe('Mapa autenticado', () => {
  test.beforeEach(async ({ page }) => { await register(page); });
  test('mapa e controles disponíveis', async ({ page }) => {
    await expect(page.getByLabel('Mapa interativo de conversas', { exact: false })).toBeVisible();
    await expect(page.getByRole('search', { name: 'Pesquisar bolhas publicadas' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Começar uma conversa' })).toBeVisible();
  });
  test('menu navega e fecha ao escolher destino', async ({ page }) => {
    const menu = await openMenu(page);
    await menu.getByRole('menuitem', { name: 'Notificações' }).click();
    await expect(page).toHaveURL(/\/notifications$/);
    await (await openMenu(page)).getByRole('menuitem', { name: 'Mapa' }).click();
    await expect(page).toHaveURL(/\/feed$/);
  });
  test('conta comum não recebe atalho ADM', async ({ page }) => {
    const menu = await openMenu(page);
    await expect(menu.getByRole('menuitem', { name: 'ADM', exact: true })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
  });
  test('perfil pode ser aberto', async ({ page }) => {
    await page.getByRole('button', { name: /Abrir perfil de/ }).click();
    await expect(page).toHaveURL(/\/profile$/);
    await expect(page.getByRole('heading', { name: /^@e2e_/ })).toBeVisible();
  });
  test('sair encerra acesso protegido', async ({ page }) => {
    await page.getByRole('button', { name: 'Sair da conta' }).click();
    await expect(page).toHaveURL(/\/$/);
    await page.goto('/profile');
    await expect(page).toHaveURL(/\/access\?returnTo=/);
  });
  test('criar abre o painel no mapa e pode fechar', async ({ page }) => {
    await page.getByRole('button', { name: 'Começar uma conversa' }).click();
    const dialog = page.getByRole('dialog', { name: 'Criar conversa' });
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('button[type=submit]')).toBeDisabled();
    await dialog.getByRole('button', { name: 'Fechar criação da conversa' }).click();
    await expect(dialog).toBeHidden();
  });
  test('formulário permite escolher assunto e anexar mídia', async ({ page }) => {
    await page.getByRole('button', { name: 'Começar uma conversa' }).click();
    const dialog = page.getByRole('dialog', { name: 'Criar conversa' });
    await dialog.getByRole('button', { name: 'Desabafo' }).click();
    await dialog.getByTitle('Adicionar imagem ou GIF').click();
    await expect(dialog.locator('input[type=file]')).toBeAttached();
  });
  test('publicação abre no mapa', async ({ page }) => {
    await page.getByRole('button', { name: 'Começar uma conversa' }).click();
    const dialog = page.getByRole('dialog', { name: 'Criar conversa' });
    await dialog.getByPlaceholder('O que você quer dizer?').fill('Conversa sobre o futuro');
    await dialog.getByPlaceholder('Escreva sua ideia aqui...').fill('Conteúdo local de teste');
    await dialog.getByRole('button', { name: 'Desabafo' }).click();
    const response = page.waitForResponse(r => r.request().method() === 'POST' && r.url().endsWith('/api/bubbles'));
    await dialog.locator('button[type=submit]').click();
    expect((await response).status()).toBe(201);
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('button', { name: 'Centralizar mapa' })).toBeVisible();
    await page.getByRole('button', { name: 'Centralizar mapa' }).click();
  });
  test('busca e centralização continuam disponíveis', async ({ page }) => {
    await page.getByRole('searchbox', { name: 'Pesquisar bolhas publicadas' }).fill('Futebol');
    await page.getByRole('button', { name: 'Pesquisar bolhas' }).click();
    await page.getByRole('searchbox', { name: 'Pesquisar bolhas publicadas' }).clear();
    await expect(page.getByLabel('Mapa interativo de conversas', { exact: false })).toBeVisible();
  });
  test('áreas existentes continuam acessíveis por endereço', async ({ page }) => {
    for (const [path, heading] of [['/explore', 'Explorar'], ['/notifications', 'Notificações'], ['/settings', /Configurações/]]) {
      await page.goto(path);
      await expect(page.getByRole('heading', { name: heading, level: 1 })).toBeVisible();
    }
  });
});

test.describe('Regressões de navegação e formulário', () => {
  test('links antigos de tendências abrem Explorar no destaque', async ({ page }) => {
    await register(page);
    for (const path of ['/trending', '/leaked']) {
      await page.goto(path);
      await expect(page).toHaveURL(/\/explore\?focus=trending/);
      await expect(page.getByRole('heading', { name: 'Explorar', level: 1 })).toBeVisible();
    }
  });
  test('configurações e conta continuam disponíveis por endereço', async ({ page }) => {
    await register(page);
    await page.goto('/settings');
    await expect(page.getByRole('heading', { name: 'Conta' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sair da conta' }).last()).toBeVisible();
  });
  test('dicas e assunto personalizado continuam disponíveis', async ({ page }) => {
    await register(page);
    await page.getByRole('button', { name: 'Começar uma conversa' }).click();
    const dialog = page.getByRole('dialog', { name: 'Criar conversa' });
    await dialog.getByRole('button', { name: /Dicas/ }).hover();
    await expect(dialog.getByText('Título chamativo atrai mais atenção')).toBeVisible();
    await dialog.locator('#custom-bubble-subject').fill('Astronomia e cosmologia');
    await expect(dialog.locator('#custom-bubble-subject')).toHaveValue('Astronomia e cosmologia');
  });
  test('mapa não usa a rota antiga de reação e não gera erros de execução', async ({ page }) => {
    const errors = [];
    const oldRequests = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => { if (/\/bubbles\/[^/]+\/react(?:\?|$)/.test(request.url())) oldRequests.push(request.method()); });
    await page.goto('/');
    await expect(page.locator('.feed-stage')).toBeVisible();
    expect(errors).toEqual([]);
    expect(oldRequests).toEqual([]);
  });
});
