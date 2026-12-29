const { registerFixture } = require('./isolatedTest.cjs');
const { test } = require('./isolatedTest.cjs');
const { expect } = require('@playwright/test');
const { request } = require('@playwright/test');
const path = require('node:path');
const api = `http://127.0.0.1:${process.env.BOLHA_E2E_API_PORT || 5290}/api`;
const web = `http://127.0.0.1:${process.env.BOLHA_E2E_WEB_PORT || 5291}`;

async function register(page, username) {
  const response = await registerFixture(page.request, `${api}/auth/register`, {
    headers: { Origin: web },
    data: { username, email: `${username}@example.test`, password: 'BolhaLocal123' },
  });
  expect(response.status()).toBe(201);
}

async function createBubble(page, title = 'Bolha raiz de teste') {
  const response = await page.request.post(`${api}/bubbles`, {
    headers: { Origin: web }, data: { title, subject: 'Geral', content: 'Texto fictício da publicação raiz.' },
  });
  expect(response.status()).toBe(201);
  return (await response.json()).bubble._id;
}

async function addCommentAs(page, username, bubbleId, text, parentCommentId = null) {
  const context = await request.newContext({ extraHTTPHeaders: { Origin: web } });
  try {
    const registration = await registerFixture(context, `${api}/auth/register`, {
      data: { username, email: `${username}@example.test`, password: 'BolhaLocal123' },
    });
    expect(registration.status()).toBe(201);
    const response = await context.post(`${api}/bubbles/${bubbleId}/comment`, {
      data: { text, ...(parentCommentId ? { parentCommentId } : {}) },
    });
    expect(response.status()).toBe(201);
    const result = await response.json();
    const submitted = result.comments?.find(comment => comment.text === text || comment.author?.username === username);
    if (submitted) return submitted._id;
    const page = await context.get(`${api}/bubbles/${bubbleId}/comments?parentCommentId=${parentCommentId || 'root'}`);
    const listed = (await page.json()).comments?.find(comment => comment.text === text || comment.author?.username === username);
    expect(listed, 'o comentário enviado deve estar disponível na listagem do seu contexto').toBeTruthy();
    return listed._id;
  } finally {
    await context.dispose();
  }
}

async function expectNoHorizontalOverflow(page, width) {
  const size = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
  expect(size.scroll).toBeLessThanOrEqual(width);
  expect(size.scroll).toBeLessThanOrEqual(size.client);
}

async function pauseBubbleForPointer(page, button) {
  // The next reply may be below the viewport after navigating to a deeper context.
  await button.evaluate(element => element.scrollIntoView({ block: 'center' }));
  await page.mouse.move(0, 0);
  await button.hover({ force: true });
  await expect(button.locator('xpath=..')).toHaveAttribute('data-motion-paused', 'true');
}

test('navega publicação, comentário, resposta profunda, outra bolha, voltar e mapa no desktop', async ({ page }) => {
  const tag = String(Date.now()).slice(-6);
  const owner = `ow${tag}`;
  const replyUser = `rp${tag}`;
  const deepUser = `dp${tag}`;
  await page.setViewportSize({ width: 1440, height: 900 });
  await register(page, owner);
  const bubbleId = await createBubble(page);
  const alternativeId = await createBubble(page, 'Bolha alternativa de teste');

  await page.goto(`${web}/bubble/${bubbleId}`);
  await expect(page.locator('.scene-reply')).toHaveCount(0);
  await page.getByRole('button', { name: 'Comentários' }).click();
  const composer = page.locator('.scene-reply');
  await expect(composer).toBeVisible();
  const rootInput = page.getByLabel('Escrever comentário');
  await expect(rootInput).toBeFocused();
  await rootInput.fill('Comentário raiz criado pela interface');
  await page.getByRole('button', { name: 'Comentar', exact: true }).click();
  await expect(rootInput).toHaveValue('');
  await expect(page.getByText('Comentário raiz criado pela interface', { exact: true })).toBeVisible();

  const rootPage = await page.request.get(`${api}/bubbles/${bubbleId}/comments?parentCommentId=root`);
  const rootCommentId = (await rootPage.json()).comments.find(comment => comment.text === 'Comentário raiz criado pela interface')._id;
  const replyId = await addCommentAs(page, replyUser, bubbleId, 'Resposta da primeira pessoa', rootCommentId);
  await addCommentAs(page, `rs${tag}`, bubbleId, 'Outra resposta do mesmo nível', rootCommentId);
  const deepCommentId = await addCommentAs(page, deepUser, bubbleId, 'Resposta mais profunda', replyId);

  await page.goto(`${web}/bubble/${bubbleId}`);
  await page.locator('#scene-discussion').scrollIntoViewIfNeeded();
  await expect(page.getByText('Comentário raiz criado pela interface', { exact: true })).toBeVisible();
  if (process.env.BOLHA_SCREENSHOT_DIR) {
    await page.screenshot({ path: path.join(process.env.BOLHA_SCREENSHOT_DIR, 'discussion-list-desktop.png') });
  }
  const rootOrb = page.getByRole('button', { name: `Abrir resposta de @${owner}: Comentário raiz criado pela interface` });
  await pauseBubbleForPointer(page, rootOrb);
  await rootOrb.click();
  const focused = page.locator('.scene-idea--comment');
  await expect(focused.locator('.scene-comment-focus__text')).toHaveText('Comentário raiz criado pela interface');
  const focusBounds = await focused.boundingBox();
  expect(Math.abs(focusBounds.width - focusBounds.height)).toBeLessThanOrEqual(1);
  await expect(focused.getByRole('button', { name: 'Ler comentário completo' })).toHaveCount(0);
  await expect(focused.locator('.scene-life, .scene-actions')).toHaveCount(0);
  await expect(page.locator('.scene-comment__open')).toHaveCount(2);
  const replyBounds = await page.locator('.scene-comment').evaluateAll(elements => elements.map(el => {
    const rect = el.getBoundingClientRect(); return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
  }));
  expect(replyBounds.every(rect => rect.left >= 0 && rect.right <= 1440)).toBe(true);
  expect(replyBounds[0].right <= replyBounds[1].left || replyBounds[1].right <= replyBounds[0].left ||
    replyBounds[0].bottom <= replyBounds[1].top || replyBounds[1].bottom <= replyBounds[0].top).toBe(true);
  await expect(page.getByRole('button', { name: 'Responder ao comentário' })).toBeVisible();
  await expect(composer).toHaveCount(0);
  if (process.env.BOLHA_SCREENSHOT_DIR) {
    await page.screenshot({ path: path.join(process.env.BOLHA_SCREENSHOT_DIR, 'discussion-focus-desktop.png') });
  }

  const replyOrb = page.getByRole('button', { name: `Abrir resposta de @${replyUser}: Resposta da primeira pessoa` });
  await pauseBubbleForPointer(page, replyOrb);
  await replyOrb.click();
  await expect(focused.locator('.scene-comment-focus__text')).toHaveText('Resposta da primeira pessoa');
  await expect(page.getByRole('button', { name: `Abrir resposta de @${deepUser}: Resposta mais profunda` })).toBeVisible();
  const deepest = page.getByRole('button', { name: `Abrir resposta de @${deepUser}: Resposta mais profunda` });
  await pauseBubbleForPointer(page, deepest);
  await deepest.click();
  await expect(focused.locator('.scene-comment-focus__text')).toHaveText('Resposta mais profunda');
  await expect(focused.locator('.scene-life, .scene-actions')).toHaveCount(0);

  await expect(page.locator('.scene-related__orb')).toBeVisible();
  expect(String(alternativeId)).not.toBe(String(bubbleId));
  const relatedTitle = (await page.locator('.scene-related__title').textContent()).trim();
  await page.locator('.scene-related__orb').click();
  await expect(page.locator('.scene-idea h1')).toHaveText(relatedTitle);
  await page.getByRole('button', { name: 'Voltar' }).click();
  await expect(focused.locator('.scene-comment-focus__text')).toHaveText('Resposta mais profunda');
  await expect(page).toHaveURL(new RegExp(`[?&]comment=${deepCommentId}`));
  await page.getByRole('button', { name: 'Mapa' }).click();
  await expect(page).toHaveURL(/\/feed(?:\?|$)/);
});

for (const width of [390, 320]) {
  test(`bolhas de resposta e composer compacto em ${width}px`, async ({ page }) => {
    const tag = `${width}${String(Date.now()).slice(-4)}`;
    const owner = `ow${tag}`;
    const replyUser = `rp${tag}`;
    const deepUser = `dp${tag}`;
    await page.setViewportSize({ width, height: 844 });
    await register(page, owner);
    const bubbleId = await createBubble(page);
    const altId = await createBubble(page, 'Assunto relacionado');
    await page.goto(`${web}/bubble/${bubbleId}`);
    await page.getByRole('button', { name: 'Comentários' }).click();
    const composer = page.locator('.scene-reply');
    await expect(composer).toBeVisible();
    const input = page.locator('.scene-reply textarea');
    await input.fill('Comentário raiz no celular');
    await page.getByRole('button', { name: 'Comentar', exact: true }).click();
    await expect(input).toHaveValue('');
    await expect(page.getByText('Comentário raiz no celular', { exact: true })).toBeVisible();
    const roots = await page.request.get(`${api}/bubbles/${bubbleId}/comments?parentCommentId=root`);
    const rootComment = (await roots.json()).comments.find(comment => comment.text === 'Comentário raiz no celular');
    expect(rootComment, 'o comentário raiz enviado pela interface deve estar disponível na API').toBeTruthy();
    const rootCommentId = rootComment._id;
    const replyId = await addCommentAs(page, replyUser, bubbleId, 'Resposta inicial no celular', rootCommentId);
    await addCommentAs(page, `rs${tag}`, bubbleId, 'Outra resposta no celular', rootCommentId);
    await addCommentAs(page, deepUser, bubbleId, 'Resposta profunda no celular', replyId);

    await page.goto(`${web}/bubble/${bubbleId}`);
    await page.locator('#scene-discussion').scrollIntoViewIfNeeded();
    await expect(page.getByText('Comentário raiz no celular', { exact: true })).toBeVisible();
    const rootOrb = page.getByRole('button', { name: `Abrir resposta de @${owner}: Comentário raiz no celular` });
    const rootBounds = await rootOrb.boundingBox();
    expect(rootBounds.x).toBeGreaterThanOrEqual(0);
    expect(rootBounds.x + rootBounds.width).toBeLessThanOrEqual(width);
    await pauseBubbleForPointer(page, rootOrb);
    await rootOrb.click();
    const focused = page.locator('.scene-idea--comment');
    await expect(focused.locator('.scene-comment-focus__text')).toHaveText('Comentário raiz no celular');
    const focusBounds = await focused.boundingBox();
    expect(Math.abs(focusBounds.width - focusBounds.height)).toBeLessThanOrEqual(1);
    await expect(focused.getByRole('button', { name: 'Ler comentário completo' })).toHaveCount(0);
    await expect(page.locator('.scene-comment')).toHaveCount(2);
    const replyPositions = await page.locator('.scene-comment').evaluateAll(elements => elements.map(el => {
      const rect = el.getBoundingClientRect(); return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
    }));
    expect(replyPositions.every(rect => rect.left >= 0 && rect.right <= width)).toBe(true);
    expect(replyPositions[0].right <= replyPositions[1].left || replyPositions[1].right <= replyPositions[0].left ||
      replyPositions[0].bottom <= replyPositions[1].top || replyPositions[1].bottom <= replyPositions[0].top).toBe(true);
    const replyOrb = page.getByRole('button', { name: `Abrir resposta de @${replyUser}: Resposta inicial no celular` });
    const replyBounds = await replyOrb.boundingBox();
    expect(replyBounds.x).toBeGreaterThanOrEqual(0);
    expect(replyBounds.x + replyBounds.width).toBeLessThanOrEqual(width);
    expect(replyBounds.width).toBeLessThanOrEqual(105);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    expect(await page.locator('.scene-comment').first().evaluate(element => getComputedStyle(element).animationName)).toBe('none');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    const firstReplyOrb = page.locator('.scene-comment__open').first();
    await pauseBubbleForPointer(page, firstReplyOrb);
    expect(await page.locator('.scene-comment').first().evaluate(element => getComputedStyle(element).animationPlayState)).toBe('paused');
    await page.mouse.move(1, 1);
    await firstReplyOrb.focus();
    await expect(firstReplyOrb.locator('xpath=..')).toHaveAttribute('data-motion-paused', 'true');
    if (process.env.BOLHA_SCREENSHOT_DIR) {
      await page.screenshot({ path: path.join(process.env.BOLHA_SCREENSHOT_DIR, `discussion-focus-mobile-${width}.png`) });
    }
    await focused.getByRole('button', { name: 'Responder ao comentário' }).focus();
    await page.keyboard.press('Enter');
    await expect(composer).toBeVisible();
    await expect(page.getByLabel('Responder a este comentário')).toBeFocused();
    await input.fill('Rascunho de resposta');
    await page.getByRole('button', { name: 'Fechar', exact: true }).click();
    await expect(composer).toHaveCount(0);
    await focused.getByRole('button', { name: 'Responder ao comentário' }).click();
    await expect(composer).toBeVisible();
    await expect(page.getByLabel('Responder a este comentário')).toHaveValue('Rascunho de resposta');
    await page.getByRole('button', { name: 'Fechar', exact: true }).click();
    await pauseBubbleForPointer(page, replyOrb);
    await replyOrb.click();
    await expect(focused.locator('.scene-comment-focus__text')).toHaveText('Resposta inicial no celular');
    await expect(composer).toHaveCount(0);
    await page.getByRole('button', { name: 'Responder ao comentário' }).click();
    await expect(composer).toBeVisible();
    await page.getByRole('button', { name: 'Fechar', exact: true }).click();
    const deepest = page.getByRole('button', { name: `Abrir resposta de @${deepUser}: Resposta profunda no celular` });
    await pauseBubbleForPointer(page, deepest);
    await deepest.click();
    await expect(focused.locator('.scene-comment-focus__text')).toHaveText('Resposta profunda no celular');
    await expectNoHorizontalOverflow(page, width);

    await expect(page.locator('.scene-related__orb')).toBeVisible();
    expect(altId).not.toBe(bubbleId);
    await page.locator('.scene-related__orb').click();
    await page.getByRole('button', { name: 'Voltar' }).click();
    await expect(focused.locator('.scene-comment-focus__text')).toHaveText('Resposta profunda no celular');
    await page.getByRole('button', { name: 'Mapa' }).click();
    await expect(page).toHaveURL(/\/feed(?:\?|$)/);
  });
}

test('comentário direto sem outra bolha não inventa sugestão; comentário expirado retorna ao mapa', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await register(page, 'onebubble');
  const bubbleId = await createBubble(page, 'Única publicação local');
  await page.route(/\/api\/bubbles(?:\?|$)/, async route => {
    const response = await route.fetch();
    const data = await response.json();
    data.bubbles = (data.bubbles || []).filter(item => String(item._id) === String(bubbleId));
    await route.fulfill({ response, json: data });
  });
  const rootCommentId = await addCommentAs(page, 'lonelycomment', bubbleId, 'Comentário sem outra bolha');
  const longText = 'Uma resposta longa precisa continuar íntegra, legível e vinculada ao mesmo comentário. '.repeat(3);
  const longCommentId = await addCommentAs(page, 'longcomment', bubbleId, longText);
  await page.goto(`${web}/bubble/${bubbleId}?comment=${rootCommentId}`);
  await expect(page.locator('.scene-idea--comment .scene-comment-focus__text')).toHaveText('Comentário sem outra bolha');
  await expect(page.locator('.scene-related__orb')).toHaveCount(0);

  await page.goto(`${web}/bubble/${bubbleId}?comment=${longCommentId}`);
  const longFocus = page.locator('.scene-idea--comment');
  const longFocusBounds = await longFocus.boundingBox();
  expect(Math.abs(longFocusBounds.width - longFocusBounds.height)).toBeLessThanOrEqual(1);
  const expandComment = longFocus.getByRole('button', { name: 'Ler comentário completo' });
  await expect(expandComment).toBeVisible();
  await expandComment.click();
  await expect(longFocus.locator('.scene-comment-focus__text')).toHaveAttribute('class', /is-expanded/);
  await expect(longFocus.locator('.scene-comment-focus__text')).toHaveText(longText);
  await expect(longFocus.getByRole('button', { name: 'Mostrar prévia' })).toHaveAttribute('aria-expanded', 'true');
  if (process.env.BOLHA_SCREENSHOT_DIR) {
    await page.screenshot({ path: path.join(process.env.BOLHA_SCREENSHOT_DIR, 'discussion-long-comment-mobile-390.png') });
  }

  const expiredId = '000000000000000000000001';
  await page.route(`**/api/bubbles/${expiredId}`, route => route.fulfill({ status: 410, json: { message: 'expired test fixture' } }));
  await page.goto(`${web}/bubble/${expiredId}`);
  await expect(page).toHaveURL(/\/feed\?notice=bubble-expired/);
});
