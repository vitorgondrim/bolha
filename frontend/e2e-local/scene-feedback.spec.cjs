const { registerFixture, readTestCode } = require('./isolatedTest.cjs');
const { test } = require('./isolatedTest.cjs');
const { expect, request: playwrightRequest } = require('@playwright/test');
const path = require('node:path');

const api = `http://127.0.0.1:${process.env.BOLHA_E2E_API_PORT || 5290}/api`;
const web = `http://127.0.0.1:${process.env.BOLHA_E2E_WEB_PORT || 5291}`;

async function capture(page, effect, width) {
  if (process.env.BOLHA_SCREENSHOT_DIR && process.env.BOLHA_SCENE_CAPTURE_STAGE === 'gain') {
    const selector = width <= 700 ? '.scene-gain--mobile' : '.scene-gain--desktop';
    const bubble = page.locator(selector);
    await bubble.evaluate(element => {
      for (const animation of element.getAnimations()) {
        animation.pause();
        animation.currentTime = 600;
      }
    });
    await page.screenshot({ path: path.join(process.env.BOLHA_SCREENSHOT_DIR, `gain-${effect}-${width}.png`) });
    return;
  }
  if (!process.env.BOLHA_SCREENSHOT_DIR || process.env.BOLHA_SCENE_CAPTURE_STAGE !== 'effects') return;
  const overlay = page.locator(`[data-scene-effect="${effect}"]`);
  await overlay.evaluate(element => {
    for (const animation of element.getAnimations({ subtree: true })) {
      animation.pause();
      animation.currentTime = 380;
    }
  });
  await page.locator('.scene-idea').screenshot({ path: path.join(process.env.BOLHA_SCREENSHOT_DIR, `scene-${effect}-${width}.png`) });
}

for (const width of [1440, 390]) {
  test(`efeitos confirmados e limitados por visita em ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/access?mode=register');
    await page.getByLabel('Código de convite').fill('fixture-private-invite-code-only');
    await page.locator('#username').fill(`feedback_${width}`);
    await page.locator('#email').fill(`feedback-${width}@example.test`);
    await page.locator('#password').fill('BolhaLocal123');
    await page.getByRole('button', { name: 'Criar conta', exact: true }).click();
    await expect(page.getByLabel('Código de 6 dígitos')).toBeVisible();
    await page.getByLabel('Código de 6 dígitos').fill(await readTestCode(`feedback-${width}@example.test`));
    await page.getByLabel('Senha', { exact: true }).fill('BolhaLocal123');
    expect(await page.getByLabel('Código de 6 dígitos').inputValue()).toHaveLength(6);
    await expect(page.getByLabel('Senha', { exact: true })).toHaveValue('BolhaLocal123');
    expect(await page.getByLabel('Código de 6 dígitos').evaluate(el => el.form.checkValidity()), 'formulário de confirmação válido').toBe(true);
    await page.getByRole('button', { name: 'Confirmar', exact: true }).click();
    await expect(page).toHaveURL(/\/feed/, { timeout: 15000 });
    const author = await playwrightRequest.newContext({ extraHTTPHeaders: { Origin: web } });
    let id;
    try {
      const registration = await registerFixture(author, api + '/auth/register', { data: {
        username: `author_${width}`, email: `author-${width}@example.test`, password: 'BolhaLocal123',
      } });
      expect(registration.status()).toBe(201);
      const created = await author.post(api + '/bubbles', { data: {
        title: `Conversa de teste ${width}`, subject: 'Humor', content: 'Texto fictício para os efeitos.',
      } });
      expect(created.status()).toBe(201);
      id = (await created.json()).bubble._id;
    } finally { await author.dispose(); }

    const comment = await page.request.post(`${api}/bubbles/${id}/comment`, {
      headers: { Origin: web }, data: { text: 'Comentário fictício de teste' },
    });
    expect(comment.status()).toBe(201);

    await page.goto(`${web}/bubble/${id}`);
    const like = page.getByRole('button', { name: /Curtir, \d+ curtidas/ });
    const breath = page.getByRole('button', { name: /Penso assim, \d+ sopros/ });
    const effect = kind => page.locator(`[data-scene-effect="${kind}"]`);
    const gain = page.locator(width <= 700 ? '.scene-gain--mobile' : '.scene-gain--desktop');
    await expect(like).toBeVisible();
    const noGain = route => route.fulfill({ status: 200, json: { message: 'Curtida já registrada.', lifetimeAddedMs: 0 } });
    await page.route(`**/bubbles/${id}/like`, noGain);
    await like.click();
    await expect(gain).toHaveCount(0);
    await page.unroute(`**/bubbles/${id}/like`, noGain);
    await like.click();
    await expect(effect('like')).toHaveCount(1);
    await expect(gain).toHaveText('+30s');
    await expect(page.getByRole('status').filter({ hasText: 'Tempo acrescentado' })).toContainText('+30s');
    await capture(page, 'like', width);
    await expect(like).toHaveAttribute('aria-pressed', 'true');
    const commentLink = page.getByRole('button', { name: /Abrir resposta de/ });
    await commentLink.focus();
    await commentLink.click();
    await page.getByRole('button', { name: 'Voltar', exact: true }).click();
    await like.click();
    await expect(like).toHaveAttribute('aria-pressed', 'false');
    await expect(effect('like')).toHaveCount(0);
    await expect(gain).toHaveCount(0);
    await like.click();
    await expect(like).toHaveAttribute('aria-pressed', 'true');
    await expect(effect('like')).toHaveCount(0);
    // Sair efetivamente e reabrir inicia uma nova visita.
    await page.goto('/feed');
    await page.goto(`${web}/bubble/${id}`);
    await like.click();
    await expect(like).toHaveAttribute('aria-pressed', 'false');
    await like.click();
    await expect(effect('like')).toHaveCount(1);
    const failBreath = route => route.fulfill({ status: 500, json: { message: 'Falha fictícia' } });
    await page.route(`**/bubbles/${id}/sopro`, failBreath);
    const failedBreath = page.waitForResponse(r => r.url() === `${api}/bubbles/${id}/sopro`);
    await breath.click();
    expect((await failedBreath).status()).toBe(500);
    await page.unroute(`**/bubbles/${id}/sopro`, failBreath);
    await breath.click();
    await expect(effect('breath')).toHaveCount(1);
    await expect(gain).toHaveText('+15min');
    await capture(page, 'breath', width);
    await expect(breath).toHaveAttribute('aria-pressed', 'true');
    await page.goto('/feed');
    await expect(gain).toHaveCount(0);
    await page.goto(`${web}/bubble/${id}`);
    await expect(effect('breath')).toHaveCount(0);
    const rejected = page.waitForResponse(r => r.url() === `${api}/bubbles/${id}/sopro` && r.request().method() === 'POST');
    await breath.click();
    expect((await rejected).status()).toBe(409);
    await expect(effect('breath')).toHaveCount(0);
    await expect(gain).toHaveCount(0);
    const failLike = route => route.fulfill({ status: 500, json: { message: 'Falha fictícia' } });
    await page.route(`**/bubbles/${id}/like`, failLike);
    const failed = page.waitForResponse(r => r.url() === `${api}/bubbles/${id}/like`);
    await like.click();
    expect((await failed).status()).toBe(500);
    await expect(effect('like')).toHaveCount(0);
    await expect(gain).toHaveCount(0);
    await page.unroute(`**/bubbles/${id}/like`, failLike);

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/feed');
    await page.goto(`${web}/bubble/${id}`);
    await like.click();
    await expect(like).toHaveAttribute('aria-pressed', 'false');
    await like.click();
    await expect(effect('like')).toBeHidden();
    await expect(gain).toHaveText('+30s');
    expect(await gain.evaluate(element => getComputedStyle(element).animationName)).toBe('none');
  });
}
