const { registerFixture } = require('./isolatedTest.cjs');
const { test, expireCommentCooldown } = require('./isolatedTest.cjs');
const { expect } = require('@playwright/test');
const path = require('node:path');
const api = `http://127.0.0.1:${process.env.BOLHA_E2E_API_PORT || 5290}/api`;
const web = `http://127.0.0.1:${process.env.BOLHA_E2E_WEB_PORT || 5291}`;
const image = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80"><rect width="120" height="80" fill="#31594b"/><circle cx="60" cy="40" r="25" fill="#9bdacb"/></svg>');
const longText = ('Uma ideia para conversar com calma e ouvir outras pessoas. ').repeat(7);
async function waitForComposerInView(page) {
  await page.waitForFunction(() => {
    const rect = document.querySelector('.scene-reply')?.getBoundingClientRect();
    return rect && rect.top >= 0 && rect.bottom <= window.innerHeight;
  });
}

test('formulário principal e resposta continuam acessíveis no desktop', async ({ page }) => {
  const suffix = Date.now();
  const username = `cm${String(suffix).slice(-8)}`;
  const registered = await registerFixture(page.request, api + '/auth/register', {
    headers: { Origin: web }, data: { username, email: `composer-${suffix}@example.test`, password: 'BolhaLocal123' },
  });
  expect(registered.status()).toBe(201);
  const created = await page.request.post(api + '/bubbles', {
    headers: { Origin: web }, data: { title: 'Conversa de teste', subject: 'Geral', content: 'Texto fictício local.' },
  });
  expect(created.status()).toBe(201);
  const id = (await created.json()).bubble._id;
  const seeded = await page.request.post(`${api}/bubbles/${id}/comment`, {
    headers: { Origin: web }, data: { text: 'Comentário visível no desktop com SuperPalavraSemQuebraArtificial' },
  });
  expect(seeded.status()).toBe(201);
  const seededRootId = (await seeded.json()).comments.find(comment => comment.text.includes('Comentário visível no desktop'))._id;
  await expireCommentCooldown(id);
  const seededReply = await page.request.post(`${api}/bubbles/${id}/comment`, {
    headers: { Origin: web }, data: { text: 'Resposta já existente', parentCommentId: seededRootId },
  });
  expect(seededReply.status()).toBe(201);
  const alternative = await page.request.post(api + '/bubbles', {
    headers: { Origin: web }, data: { title: 'Outro assunto local', subject: 'Ideia', content: 'Bolha alternativa fictícia.' },
  });
  expect(alternative.status()).toBe(201);

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${web}/bubble/${id}`);
  await expect(page.getByText('Comentário visível no desktop com SuperPalavraSemQuebraArtificial', { exact: true })).toBeVisible();
  if (process.env.BOLHA_SCREENSHOT_DIR) {
    await page.screenshot({ path: path.join(process.env.BOLHA_SCREENSHOT_DIR, 'comment-list-desktop.png') });
  }
  const composer = page.locator('.scene-reply');
  await expect(composer).toHaveCount(0);
  await page.getByRole('button', { name: 'Comentários' }).click();
  await expect(composer).toBeVisible();
  const draft = page.getByLabel('Escrever comentário');
  await expect(draft).toBeFocused();
  await waitForComposerInView(page);
  const formBounds = await composer.boundingBox();
  expect(formBounds.x).toBeGreaterThanOrEqual(0);
  expect(formBounds.x + formBounds.width).toBeLessThanOrEqual(1440);
  if (process.env.BOLHA_SCREENSHOT_DIR) {
    await page.screenshot({ path: path.join(process.env.BOLHA_SCREENSHOT_DIR, 'comment-composer-desktop.png') });
  }
  await draft.fill('Comentário criado no desktop');
  await page.getByRole('button', { name: 'Fechar', exact: true }).click();
  await expect(composer).toHaveCount(0);
  await page.getByRole('button', { name: 'Comentários' }).click();
  await expect(draft).toHaveValue('Comentário criado no desktop');
  await expireCommentCooldown(id);
  await page.getByRole('button', { name: 'Comentar', exact: true }).click();
  await expect(page.getByText('Comentário criado no desktop', { exact: true })).toBeVisible();

  const rootComment = page.getByRole('button', { name: `Abrir resposta de @${username}: Comentário visível no desktop com SuperPalavraSemQuebraArtificial` });
  await rootComment.focus();
  await rootComment.press('Enter');
  const focused = page.locator('.scene-idea--comment');
  await expect(focused).toBeVisible();
  await expect(focused.locator('.scene-comment-focus__text')).toHaveText('Comentário visível no desktop com SuperPalavraSemQuebraArtificial');
  await expect(focused.locator('.scene-comment-focus__report')).toBeVisible();
  await expect(focused.locator('.scene-comment-focus__reply')).toBeVisible();
  await expect(focused.locator('.scene-life')).toHaveCount(0);
  await expect(focused.locator('.scene-actions')).toHaveCount(0);
  await expect(composer).toHaveCount(0);
  await expect(page.locator('.scene-comment')).toHaveCount(1);
  const centralText = focused.locator('.scene-comment-focus__text');
  const textBounds = await centralText.evaluate(element => ({ scroll: element.scrollWidth, client: element.clientWidth }));
  expect(textBounds.scroll).toBeLessThanOrEqual(textBounds.client);
  if (process.env.BOLHA_SCREENSHOT_DIR) {
    await page.screenshot({ path: path.join(process.env.BOLHA_SCREENSHOT_DIR, 'comment-focus-desktop.png') });
  }
  const reply = page.getByLabel('Responder a este comentário');
  await focused.getByRole('button', { name: 'Responder ao comentário' }).click();
  await expect(reply).toBeVisible();
  await expect(reply).toBeFocused();
  await reply.fill('Resposta criada no desktop');
  await expireCommentCooldown(id);
  await page.getByRole('button', { name: 'Responder', exact: true }).click();
  const firstReply = page.getByRole('button', { name: `Abrir resposta de @${username}: Resposta criada no desktop` });
  await expect(firstReply).toBeVisible();
  await firstReply.focus();
  await firstReply.press('Enter');
  await expect(focused.locator('.scene-comment-focus__text')).toHaveText('Resposta criada no desktop');
  await expect(composer).toHaveCount(0);
  await focused.getByRole('button', { name: 'Responder ao comentário' }).click();
  await expect(reply).toBeFocused();
  await reply.fill('Resposta mais profunda');
  await expireCommentCooldown(id);
  await page.getByRole('button', { name: 'Responder', exact: true }).click();
  await expect(page.getByRole('button', { name: `Abrir resposta de @${username}: Resposta mais profunda` })).toBeVisible();

  await expect(page.locator('.scene-related__orb')).toBeVisible();
  const relatedTitle = await page.locator('.scene-related__title').textContent();
  await page.locator('.scene-related__orb').click();
  await expect(page.locator('.scene-idea h1')).toHaveText(relatedTitle.trim());
  await page.getByRole('button', { name: 'Voltar' }).click();
  await expect(focused.locator('.scene-comment-focus__text')).toHaveText('Resposta criada no desktop');
  await page.getByRole('button', { name: 'Mapa' }).click();
  await expect(page).toHaveURL(/\/feed(?:\?|$)/);
});

for (const width of [390, 320]) {
  test(`prévia e ampliação do texto em ${width}px, com e sem imagem`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const registered = await registerFixture(page.request, api + '/auth/register', {
      headers: { Origin: web },
      data: { username: `copy_${width}`, email: `copy-${width}@example.test`, password: 'BolhaLocal123' },
    });
    expect(registered.status()).toBe(201);
    const items = [];
    for (const [title, content] of [
      ['Texto curto', 'Uma frase curta e legível.'],
      ['Texto longo', longText],
      ['Texto longo com imagem', longText],
    ]) {
      const created = await page.request.post(api + '/bubbles', {
        headers: { Origin: web }, data: { title, subject: 'Geral', content },
      });
      expect(created.status()).toBe(201);
      items.push({ id: (await created.json()).bubble._id, title, content });
    }
    for (const item of items) {
      if (item.title.endsWith('imagem')) {
        await page.route(`**/bubbles/${item.id}`, async route => {
          const response = await route.fetch();
          const body = await response.json();
          const bubble = body.bubble || body;
          bubble.mediaUrl = image;
          bubble.mediaType = 'image';
          await route.fulfill({ response, json: body });
        });
      }
      await page.goto(`${web}/bubble/${item.id}`);
      const text = page.locator('.scene-copy');
      await expect(text).toHaveText(item.content);
      const composer = page.locator('.scene-reply');
      await expect(composer).toHaveCount(0);
      const more = page.getByRole('button', { name: 'Ler mais' });
      if (item.title === 'Texto curto') {
        await expect(more).toHaveCount(0);
        continue;
      }
      await expect(more).toBeVisible();
      if (item.title.endsWith('imagem')) await expect(page.locator('.scene-media')).toBeVisible();
      if (process.env.BOLHA_SCREENSHOT_DIR && width === 320 && item.title === 'Texto longo') {
        await page.screenshot({ path: path.join(process.env.BOLHA_SCREENSHOT_DIR, 'copy-mobile-preview.png') });
      }
      await more.click();
      const dialog = page.getByRole('dialog', { name: 'Texto completo da conversa' });
      await expect(dialog).toBeVisible();
      await expect(page.locator('.scene-copy--expanded')).toHaveText(item.content);
      await expect.poll(() => page.locator('.scene-idea').evaluate(el => el.getBoundingClientRect().width)).toBeGreaterThan(width * 0.76);
      await expect.poll(() => page.locator('.scene-idea').evaluate(el => el.getBoundingClientRect().width)).toBeLessThanOrEqual(width);
      await page.waitForTimeout(320);
      const expandedBounds = await page.locator('.scene-idea').evaluate(el => {
        const r = el.getBoundingClientRect();
        return { centerX: r.left + r.width / 2, centerY: r.top + r.height / 2 };
      });
      expect(Math.abs(expandedBounds.centerX - width / 2)).toBeLessThan(2);
      expect(Math.abs(expandedBounds.centerY - 844 / 2)).toBeLessThan(2);
      if (item.title.endsWith('imagem')) {
        const contentMetrics = await page.locator('.scene-idea--expanded .scene-idea__content').evaluate(el => ({
          scrollWidth: el.scrollWidth, clientWidth: el.clientWidth, scrollHeight: el.scrollHeight, clientHeight: el.clientHeight,
        }));
        expect(contentMetrics.scrollWidth).toBeLessThanOrEqual(contentMetrics.clientWidth);
        expect(await page.locator('.scene-idea--expanded .scene-media').isVisible()).toBe(true);
      }
      expect(await page.evaluate(() => getComputedStyle(document.body).overflow)).toBe('hidden');
      if (process.env.BOLHA_SCREENSHOT_DIR && width === 320 && item.title === 'Texto longo') {
        await page.screenshot({ path: path.join(process.env.BOLHA_SCREENSHOT_DIR, 'copy-mobile-expanded.png') });
      }
      const actionRects = await page.locator('.scene-idea--expanded .scene-actions > *').evaluateAll(elements =>
        elements.map(el => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, centerY: r.top + r.height / 2 }; }));
      expect(actionRects).toHaveLength(3);
      expect(actionRects.every(r => r.left >= 0 && r.right <= width)).toBe(true);
      expect(Math.max(...actionRects.map(r => r.centerY)) - Math.min(...actionRects.map(r => r.centerY))).toBeLessThan(2);
      if (item.title === 'Texto longo') {
        const like = page.getByRole('button', { name: /Curtir, \d+ curtidas/ });
        await like.click();
        await expect(like).toHaveAttribute('aria-pressed', 'true');
        await page.getByRole('button', { name: 'Comentários' }).click();
        await expect(dialog).toHaveCount(0);
        await expect(composer).toBeVisible();
        await expect(page.getByLabel('Escrever comentário')).toBeFocused();
        await expect(page.getByRole('heading', { name: 'Discussão coletiva' })).toBeVisible();
      } else {
        await page.getByRole('button', { name: 'Fechar texto ampliado' }).click();
        await expect(dialog).toHaveCount(0);
        await expect(more).toBeFocused();
      }
      expect(await page.evaluate(() => getComputedStyle(document.body).overflow)).not.toBe('hidden');
    }
  });
}
