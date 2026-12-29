const { registerFixture, readTestCode } = require('./isolatedTest.cjs');
const { test } = require('./isolatedTest.cjs');
const { expect, request: playwrightRequest } = require('@playwright/test');
const path = require('node:path');

const api = `http://127.0.0.1:${process.env.BOLHA_E2E_API_PORT || 5290}/api`;
const web = `http://127.0.0.1:${process.env.BOLHA_E2E_WEB_PORT || 5291}`;

test('mapa, conversa e comentário mantêm a cadeia real em desktop e celular', async ({ page }) => {
  test.setTimeout(60000);
  await page.goto('/access?mode=register');
  await page.getByLabel('Código de convite').fill('fixture-private-invite-code-only');
  await page.locator('#username').fill('scene_local');
  await page.locator('#email').fill('scene-local@example.test');
  await page.locator('#password').fill('BolhaLocal123');
  await page.getByRole('button', { name: 'Criar conta', exact: true }).click();
  await expect(page.getByLabel('Código de 6 dígitos')).toBeVisible();
  await page.getByLabel('Código de 6 dígitos').fill(await readTestCode('scene-local@example.test'));
  await page.getByLabel('Senha', { exact: true }).fill('BolhaLocal123');
  await page.getByRole('button', { name: 'Confirmar', exact: true }).click();
  await expect(page).toHaveURL(/\/feed/, { timeout: 15000 });
  async function create(title, subject, content, client = page.request) {
    const response = await client.post(api + '/bubbles', { headers: { Origin: web }, data: { title, subject, content } });
    expect(response.status()).toBe(201);
    return (await response.json()).bubble._id;
  }
  const a = await create('Piadas de escritório', 'Humor', 'Histórias engraçadas sobre reuniões e café.');
  const other = await playwrightRequest.newContext({ extraHTTPHeaders: { Origin: web } });
  let b;
  try {
    const registered = await registerFixture(other, api + '/auth/register', { data: { username: 'scene_sport', email: 'scene-sport@example.test', password: 'BolhaLocal123' } });
    expect(registered.status()).toBe(201);
    b = await create('Piada do elevador', 'Humor', 'Um elevador entrou numa conversa sobre elevadores.', other);
  } finally { await other.dispose(); }
  const comment = await page.request.post(`${api}/bubbles/${a}/comment`, { headers: { Origin: web }, data: { text: 'Comentário local' } });
  expect(comment.status()).toBe(201);
  const commentId = (await comment.json()).comments.find(c => c.text === 'Comentário local')._id;
  const candidates = await (await page.request.get(api + '/bubbles?limit=50')).json();
  const { selectRelatedBubble } = await import('../src/utils/relatedBubble.js');
  const current = candidates.bubbles.find(b => b._id === a || b.children?.some(child => child._id === a));
  const currentBubble = current?._id === a ? current : current?.children.find(child => child._id === a);
  expect(selectRelatedBubble(candidates.bubbles, currentBubble)?.title).toBe('Piada do elevador');

  await page.goto(`${web}/bubble/${b}`);
  await expect(page.getByRole('heading', { name: 'Piada do elevador' })).toBeVisible();
  const liked = page.waitForResponse(r => r.url() === `${api}/bubbles/${b}/like` && r.request().method() === 'PATCH');
  await page.getByRole('button', { name: /Curtir, \d+ curtidas/ }).click();
  expect((await liked).status()).toBe(200);
  const breathed = page.waitForResponse(r => r.url() === `${api}/bubbles/${b}/sopro` && r.request().method() === 'POST');
  await page.getByRole('button', { name: /Penso assim, \d+ sopros/ }).click();
  expect((await breathed).status()).toBe(200);
  await page.getByRole('button', { name: 'Comentários' }).click();
  await expect(page.getByLabel('Escrever comentário')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Discussão coletiva' })).toBeVisible();

  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
      const scene = page;
      await scene.setViewportSize(viewport);
      await scene.goto(web + '/feed');
      await scene.getByRole('button', { name: 'Abrir conversa: Piadas de escritório' }).click({ timeout: 10000 });
      await expect(scene.getByRole('button', { name: 'Mapa', exact: true })).toBeVisible();
      await expect(scene.getByRole('button', { name: 'Voltar', exact: true })).toHaveCount(0);
      await expect(scene.locator('.scene-related__orb')).toBeVisible({ timeout: 8000 });
      if (process.env.BOLHA_SCREENSHOT_DIR && ['before', 'after'].includes(process.env.BOLHA_SCENE_CAPTURE_STAGE)) {
        await scene.screenshot({ path: path.join(process.env.BOLHA_SCREENSHOT_DIR, `scene-actions-${process.env.BOLHA_SCENE_CAPTURE_STAGE}-${viewport.width}.png`) });
      }
      const commentButton = scene.getByRole('button', { name: /Abrir resposta de/ });
      await commentButton.focus();
      await commentButton.click();
      await expect(scene.getByRole('button', { name: 'Voltar', exact: true })).toBeVisible();
      await scene.reload();
      await scene.locator('.scene-related__orb').click();
      await expect(scene.getByRole('heading', { name: 'Piada do elevador' })).toBeVisible();
      await scene.getByRole('button', { name: 'Voltar', exact: true }).click();
      await expect(scene.getByRole('article', { name: 'Comentário em foco' })).toContainText('Comentário local');
      await scene.getByRole('button', { name: 'Voltar', exact: true }).click();
      await expect(scene.getByRole('button', { name: 'Voltar', exact: true })).toHaveCount(0);
      await scene.locator('.scene-related__orb').scrollIntoViewIfNeeded();
      const scrollBefore = await scene.locator('.lean-action-overlay').evaluate(el => el.scrollTop);
      const nextTitle = await scene.locator('.scene-related__title').innerText();
      await scene.locator('.scene-related__orb').click();
      await expect(scene.getByRole('heading', { name: nextTitle, exact: true })).toBeVisible();
      await scene.reload();
      await scene.getByRole('button', { name: 'Voltar', exact: true }).click();
      await expect(scene.getByRole('heading', { name: 'Piadas de escritório' })).toBeVisible();
      await expect.poll(() => scene.locator('.lean-action-overlay').evaluate(el => el.scrollTop)).toBeCloseTo(scrollBefore, -1);
      await expect(scene.getByRole('button', { name: 'Voltar', exact: true })).toHaveCount(0);
      await scene.getByRole('button', { name: 'Mapa', exact: true }).click();
      await expect(scene).toHaveURL(/\/feed/);
      await scene.goto(`${web}/bubble/${a}`);
      await expect(scene.getByRole('heading', { name: 'Piadas de escritório' })).toBeVisible();
      await expect(scene.getByRole('button', { name: 'Voltar', exact: true })).toHaveCount(0);
      const directResponse = scene.waitForResponse(response => response.url() === `${api}/bubbles/${a}` && response.request().method() === 'GET');
      await scene.goto(`${web}/bubble/${a}?comment=${commentId}`);
      expect((await directResponse).status()).toBe(200);
      await expect(scene.getByText('Comentário local', { exact: true })).toBeVisible();
      await expect(scene.getByRole('button', { name: 'Voltar', exact: true })).toHaveCount(0);
  }

});
