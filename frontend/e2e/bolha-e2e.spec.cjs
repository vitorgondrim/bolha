// ============================================================
// 🫧 BOLHA — TESTES E2E (PLAYWRIGHT)
// Rede Social Efêmera
//
// Como usar:
//   1. npm install -D @playwright/test
//   2. npx playwright install chromium
//   3. Backend em localhost:5000 e frontend em localhost:5173
//   4. npx playwright test --ui
// ============================================================

const { test, expect } = require('@playwright/test');
const { randomBytes } = require('crypto');

// ============================================================
// CONSTANTES
// ============================================================
const BUBBLE_CONTENT = 'Bolha de teste ' + Date.now();

const createTestUser = () => {
  const identifier = `${Date.now().toString(36)}${randomBytes(4).toString('hex')}`;
  return {
    username: `e2e_${identifier}`.slice(0, 20),
    email: `e2e_${identifier}@bolha.test`,
    password: 'Bolha123',
  };
};

// ============================================================
// HELPERS
// ============================================================

/** Registra um novo usuário e retorna ao feed */
async function registerUser(page, user) {
  const u = user || createTestUser();
  await page.goto('/register');
  await expect(page.getByRole('heading', { name: 'Criar Conta' })).toBeVisible();

  // Preenche formulário de registro
  const usernameInput = page.locator('input[placeholder*="username"i]').or(page.locator('input[placeholder*="ex:"]'));
  const emailInput = page.locator('input[type="email"]');
  const passwordInput = page.locator('input[type="password"]');

  await expect(usernameInput).toBeVisible();
  await usernameInput.fill(u.username);
  await emailInput.fill(u.email);
  await passwordInput.fill(u.password);

  const registrationResponsePromise = page.waitForResponse((response) =>
    response.request().method() === 'POST' && /\/api\/auth\/register$/.test(response.url())
  );
  await page.click('button[type="submit"]');
  const registrationResponse = await registrationResponsePromise;
  if (!registrationResponse.ok()) {
    throw new Error(
      `Registration API failed (${registrationResponse.status()}): ${await registrationResponse.text()}`
    );
  }

  // Aguarda navegação para o feed
  await expect(page).toHaveURL(/\/feed$/, { timeout: 15000 });
  return u;
}

// ============================================================
// TESTES DE AUTENTICAÇÃO
// ============================================================

test.describe('Autenticação', () => {
  test('1.1 Home carrega sem erros', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Entrar na Bolha' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Continuar com Google' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Criar conta' }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Entrar', exact: true })).toBeVisible();
  });

  test('1.2 Cadastro fica em uma página separada', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('link', { name: 'Criar conta' }).first().click();
    await expect(page).toHaveURL(/\/register$/);
    await expect(page.getByRole('heading', { name: 'Criar Conta' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Entrar', exact: true }).first()).toBeVisible();

    await page.goto('/login?register=1');
    await expect(page).toHaveURL(/\/register$/);
    await expect(page.getByLabel('Nome de usuário')).toBeVisible();
  });

  test('1.3 Login completo redireciona para /feed', async ({ page }) => {
    const user = createTestUser();
    await registerUser(page, user);
    await page.context().clearCookies();
    await page.evaluate(() => localStorage.clear());
    await page.goto('/login');
    await page.locator('input[type="email"]').fill(user.email);
    await page.locator('input[type="password"]').fill(user.password);
    await page.click('button[type="submit"]');
    await expect(page).toHaveURL(/\/feed$/, { timeout: 15000 });
  });

  test('1.4 Toggle de visibilidade da senha', async ({ page }) => {
    await page.goto('/login');
    const toggleBtn = page.getByRole('button', { name: 'Mostrar senha' });
    await expect(toggleBtn).toBeVisible();
      const passwordInput = page.locator('input[type="password"]');
      await expect(passwordInput).toBeVisible();
      await toggleBtn.click();
      // Após clique, deve mostrar como text
    await expect(page.locator('input[type="text"]')).toBeVisible();
  });

  test('1.5 Login inválido exibe erro', async ({ page }) => {
    await page.goto('/login');
    await page.locator('input[type="email"]').fill('inexistente@test.com');
    await page.locator('input[type="password"]').fill('wrongpassword');
    await page.click('button[type="submit"]');
    // Aguarda resposta de erro
    await expect(page.locator('.badge-rose')).toBeVisible();
  });
});

// ============================================================
// TESTES DE FEED E NAVEGAÇÃO
// ============================================================

test.describe('Feed e Navegação', () => {
  test.beforeEach(async ({ page }) => {
    await registerUser(page);
  });

  test('2.1 Feed carrega com HUD visível', async ({ page }) => {
    await page.goto('/feed');
    // Se está autenticado, vê o HUD
    if (!page.url().includes('login')) {
      await expect(page.getByRole('link', { name: 'Abrir Mapa da Bolha' })).toBeVisible();
      await expect(page.getByRole('combobox', { name: 'Filtrar bolhas por categoria' })).toBeVisible();
      await expect(page.locator('text=Novo')).toBeVisible();
    }
  });

  test('2.2 Navegação inferior funciona', async ({ page }) => {
    await page.goto('/feed');
    if (!page.url().includes('login')) {
      await page.click('text=Explorar');
      await expect(page).toHaveURL('/explore');
      await page.click('text=Mapa');
      await expect(page).toHaveURL('/feed');
    }
  });

  test('2.3 Botão Novo vai para /create', async ({ page }) => {
    await page.goto('/feed');
    if (!page.url().includes('login')) {
      await page.click('text=Novo');
      await expect(page).toHaveURL('/create');
    }
  });

  test('2.4 Notificações pelo sino', async ({ page }) => {
    await page.goto('/feed');
    if (!page.url().includes('login')) {
      await page.getByRole('button', { name: /Notificações/ }).click();
      await expect(page).toHaveURL('/notifications');
    }
  });
});

// ============================================================
// TESTES DE PÁGINAS ESTÁTICAS
// ============================================================

test.describe('Páginas Estáticas', () => {
  test.beforeEach(async ({ page }) => {
    await registerUser(page);
  });

  test('3.1 Explorar carrega', async ({ page }) => {
    await page.goto('/explore');
    // Pode redirecionar para login se não autenticado
    if (!page.url().includes('login')) {
      await expect(page.getByRole('heading', { name: '🔍 Explorar' })).toBeVisible();
    }
  });

  test('3.2 Trending carrega', async ({ page }) => {
    await page.goto('/trending');
    if (!page.url().includes('login')) {
      await expect(page.locator('text=Bolhas Bombando')).toBeVisible();
      await expect(page.locator('text=🔥 Hora')).toBeVisible();
      await expect(page.locator('text=📅 Hoje')).toBeVisible();
      await expect(page.locator('text=📆 Semana')).toBeVisible();
    }
  });

  test('3.3 Vazadas carrega', async ({ page }) => {
    await page.goto('/leaked');
    if (!page.url().includes('login')) {
      await expect(page.getByRole('heading', { name: 'Vazadas' })).toBeVisible();
    }
  });

  test('3.4 Notificações carrega', async ({ page }) => {
    await page.goto('/notifications');
    if (!page.url().includes('login')) {
      await expect(page.getByRole('heading', { name: 'Notificações' })).toBeVisible();
    }
  });

  test('3.5 Configurações carrega', async ({ page }) => {
    await page.goto('/settings');
    if (!page.url().includes('login')) {
      await expect(page.locator('text=Configurações')).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Conta' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Sair da conta' })).toBeVisible();
    }
  });

  test('3.6 Profile carrega', async ({ page }) => {
    await page.goto('/profile');
    if (!page.url().includes('login')) {
      await expect(page.locator('text=Seguidores')).toBeVisible();
    }
  });
});

// ============================================================
// TESTES DE CRIAÇÃO DE BOLHA
// ============================================================

test.describe('Criação de Bolha', () => {
  test.beforeEach(async ({ page }) => {
    await registerUser(page);
  });

  test('4.1 Formulário carrega com elementos', async ({ page }) => {
    await page.goto('/create');
    if (!page.url().includes('login')) {
      await expect(page.locator('text=Criar Bolha')).toBeVisible();
      const submitBtn = page.locator('button[type="submit"]');
      await expect(submitBtn).toBeDisabled();
    }
  });

  test('4.2 Seleção de assunto funciona', async ({ page }) => {
    await page.goto('/create');
    if (!page.url().includes('login')) {
      const subjectBtn = page.locator('text=Desabafo').or(page.locator('text=Tecnologia'));
      if (await subjectBtn.isVisible()) {
        await subjectBtn.click();
        // Não deve lançar erro
      }

      const moreBtn = page.locator('text=+ mais');
      if (await moreBtn.isVisible()) {
        await moreBtn.click();
        await expect(page.locator('text=Filosofia').or(page.locator('text=Arte'))).toBeVisible();
      }
    }
    const customSubject = page.locator('#custom-bubble-subject');
    await customSubject.fill('Astronomia e cosmologia');
    await expect(customSubject).toHaveValue('Astronomia e cosmologia');
  });

  test('4.3 Ferramenta de dicas aparece no hover', async ({ page }) => {
    await page.goto('/create');
    const dicas = page.getByRole('button', { name: /Dicas/ });
    await expect(dicas).toBeVisible();
    await dicas.hover();
    await expect(page.getByText('Título chamativo atrai mais atenção')).toBeVisible();
  });

  test('4.4 Upload de imagem: seção visível', async ({ page }) => {
    await page.goto('/create');
    const imageBtn = page.getByTitle('Adicionar imagem ou GIF');
    await expect(imageBtn).toBeVisible();
    await imageBtn.click();
    await expect(page.getByText('ADICIONAR IMAGEM OU GIF')).toBeVisible();
    await expect(page.locator('input[type="file"][accept="image/*"]')).toBeAttached();
  });
});

// ============================================================
// TESTES DE SEGURANÇA
// ============================================================

test.describe('Segurança', () => {
  test('5.1 Rotas privadas redirecionam para login', async ({ page }) => {
    // Limpa cookies
    await page.context().clearCookies();
    await page.goto('/feed');
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole('heading', { name: 'Entrar na Bolha' })).toBeVisible();
  });

  test('5.2 localStorage não contém email', async ({ page }) => {
    await registerUser(page);
    await page.goto('/feed');
    const stored = await page.evaluate(() => {
      const raw = localStorage.getItem('@Bolha:user');
      return raw ? JSON.parse(raw) : null;
    });
    expect(stored).not.toBeNull();
    expect(stored.email).toBeUndefined();
    expect(stored._id).toBeDefined();
  });
});

// ============================================================
// TESTES DE REGRESSÃO (FIXES)
// ============================================================

test.describe('Regressão - Fixes Anteriores', () => {
  test('6.1 API routes corretas (não POST /bubbles/:id/react)', async ({ page }) => {
    await registerUser(page);
    const requests = [];
    await page.route('**/api/bubbles/**', (route, request) => {
      requests.push({ url: request.url(), method: request.method() });
      route.continue();
    });

    await page.goto('/feed');
    await expect(page.locator('text=Novo')).toBeVisible();
    const oldRouteCalls = requests.filter(r => r.url.includes('/react'));
    expect(oldRouteCalls.length).toBe(0);
  });

  test('6.2 Home carrega sem erros críticos no console', async ({ page }) => {
    const errors = [];
    page.on('console', msg => {
      if (msg.type() === 'error') errors.push(msg.text());
    });

    await page.goto('/');
    await expect(page.getByRole('button', { name: 'Google' })).toBeVisible();

    // Erros de rede (404, etc) são comuns em SPA
    const criticalErrors = errors.filter(e =>
      !e.includes('404') &&
      !e.includes('favicon') &&
      !e.includes('Failed to load') &&
      !e.includes('net::ERR_')
    );
    expect(criticalErrors).toEqual([]);
  });
});

// ============================================================
// TESTE DE FLUXO COMPLETO: CRIAÇÃO DE BOLHA
// ============================================================

test.describe('Cria Bolha - Fluxo Completo (autenticado)', () => {
  test('7.1 Registra, preenche e envia formulário de bolha', async ({ page }) => {
    const user = createTestUser();
    await registerUser(page, user);
    await page.goto('/create');
    await expect(page.locator('text=Criar Bolha')).toBeVisible({ timeout: 5000 });
    await page.getByPlaceholder('O que você quer dizer?').fill('Conversa sobre o futuro');
    await page.getByPlaceholder('Escreva sua ideia aqui...').fill(BUBBLE_CONTENT);
    await page.getByRole('button', { name: 'Desabafo' }).click();

    const createResponsePromise = page.waitForResponse((response) =>
      response.request().method() === 'POST' && /\/api\/bubbles$/.test(response.url())
    );
    const submitBtn = page.locator('button[type="submit"]');
    await expect(submitBtn).toBeEnabled();
    await submitBtn.click();
    const createResponse = await createResponsePromise;
    expect(createResponse.status()).toBe(201);
    await expect(page).toHaveURL(/\/feed$/, { timeout: 10000 });
    const categoryFilter = page.getByRole('combobox', { name: 'Filtrar bolhas por categoria' });
    await expect(categoryFilter).toBeVisible();
    await expect(categoryFilter.locator('option', { hasText: 'Conversas abertas' })).toHaveCount(1);
  });
});
