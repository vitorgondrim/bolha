const { test, readTestCode, expireCommentCooldown } = require('./isolatedTest.cjs');
const { expect } = require('@playwright/test');
const path = require('node:path');

const api = `http://127.0.0.1:${process.env.BOLHA_E2E_API_PORT || 5290}/api`;
const web = `http://127.0.0.1:${process.env.BOLHA_E2E_WEB_PORT || 5291}`;
const headers = { Origin: web };
async function evidence(page, name) {
  if (process.env.BOLHA_SCREENSHOT_DIR) {
    await page.screenshot({ path: path.join(process.env.BOLHA_SCREENSHOT_DIR, name + '.png') });
  }
}
// Two frames, generated locally. No user media or external image service.
const gif = Buffer.from(
  '4749463839610100010080000000ff00ff000021ff0b4e45545343415045322e300301000000' +
  '21f904000a0000002c0000000001000100000202440100' +
  '21f904000a0000002c00000000010001000002024c01003b', 'hex'
);

async function registerInBrowser(page, username) {
  const email = username + '@example.test';
  await page.goto(web + '/access?mode=register');
  await page.getByLabel('Código de convite').fill('fixture-private-invite-code-only');
  await page.locator('#username').fill(username);
  await page.locator('#email').fill(email);
  await page.locator('#password').fill('BolhaLocal123');
  await page.getByRole('button', { name: 'Criar conta', exact: true }).click();
  const code = page.getByLabel('Código de 6 dígitos');
  await expect(code).toBeVisible();
  await code.fill(await readTestCode(email));
  await page.getByLabel('Senha', { exact: true }).fill('BolhaLocal123');
  expect(await code.inputValue()).toHaveLength(6);
  await expect(page.getByLabel('Senha', { exact: true })).toHaveValue('BolhaLocal123');
  expect(await code.evaluate(el => el.form.checkValidity()), 'formulário de confirmação válido').toBe(true);
  await page.getByRole('button', { name: 'Confirmar', exact: true }).click();
  await expect(page).toHaveURL(/\/feed/, { timeout: 15000 });
  const response = await page.request.get(api + '/users/me');
  expect(response.status()).toBe(200);
  const data = await response.json();
  return { id: data.user._id || data.user.id };
}

async function openNavigation(page, name) {
  await page.getByRole('button', { name: /Abrir navegação/ }).click();
  await page.getByRole('menuitem', { name, exact: true }).click();
}

test('jornada integrada com duas contas, visitante, mídias e interação', async ({ browser }) => {
  test.setTimeout(90000);
  const a = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const b = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const guest = await browser.newContext({ viewport: { width: 320, height: 720 }, hasTouch: true, isMobile: true });
  try {
    for (const context of [a, b, guest]) context.setDefaultTimeout(10000);
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64');
    const jpg = Buffer.from((await (await a.newPage()).evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = 32; canvas.height = 24;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#328e76'; ctx.fillRect(0, 0, 32, 24);
      return canvas.toDataURL('image/jpeg').split(',')[1];
    })), 'base64');
    for (const context of [a, b, guest]) {
      await context.route('https://res.cloudinary.com/fixture/**', route => {
        const url = route.request().url();
        const type = url.endsWith('.gif') ? 'gif' : url.endsWith('.jpg') ? 'jpeg' : 'png';
        return route.fulfill({ contentType: 'image/' + type, body: type === 'gif' ? gif : type === 'jpeg' ? jpg : png });
      });
    }
    const pa = a.pages()[0];
    const pb = await b.newPage();
    const pg = await guest.newPage();
    const userA = await registerInBrowser(pa, 'jornada_a');
    const userB = await registerInBrowser(pb, 'jornada_b');
    await pg.goto(web + '/feed');
    await expect(pg.getByRole('button', { name: /Abrir navegação/ })).toBeVisible();
    expect((await guest.request.post(api + '/bubbles', { headers, data: { title: 'Teste', content: 'Teste' } })).status()).toBe(401);

    const posts = [];
    for (const [name, mimeType, bytes, title, content] of [
      ['fixture.png', 'image/png', png, 'Ideia curta', 'Uma ideia sobre cinema.'],
      ['fixture.jpg', 'image/jpeg', jpg, 'Cinema e conversa coletiva', 'Texto fictício longo. '.repeat(20)],
      ['fixture.gif', 'image/gif', gif, 'Animação de teste', 'Uma imagem animada sintética.'],
    ]) {
      await openNavigation(pa, 'Criar bolha');
      const dialog = pa.getByRole('dialog', { name: 'Criar Bolha' });
      await dialog.getByPlaceholder('O que você quer dizer?').fill(title);
      await dialog.getByPlaceholder('Escreva sua ideia aqui...').fill(content);
      await dialog.locator('input[type=file]').setInputFiles({ name, mimeType, buffer: bytes });
      const published = pa.waitForResponse(r => r.url() === api + '/bubbles' && r.request().method() === 'POST', { timeout: 10000 });
      await dialog.getByRole('button', { name: 'Criar bolha', exact: true }).click();
      const response = await published;
      expect(response.status()).toBe(201);
      const { bubble } = await response.json();
      expect(bubble.mediaUrl).toContain('/fixture/');
      posts.push(bubble);
      await expect(dialog).toBeHidden();
    }
    const media = await pa.evaluate(async urls => Promise.all(urls.map(async url => {
      const image = new Image();
      image.src = url;
      await image.decode();
      return [image.naturalWidth, image.naturalHeight];
    })), posts.map(post => post.mediaUrl));
    expect(media).toEqual([[1, 1], [32, 24], [1, 1]]);
    const gifFrames = await pa.evaluate(async encoded => {
      if (!('ImageDecoder' in window) || !await ImageDecoder.isTypeSupported('image/gif')) return null;
      const bytes = Uint8Array.from(atob(encoded), char => char.charCodeAt(0));
      const decoder = new ImageDecoder({ data: bytes, type: 'image/gif' });
      await decoder.tracks.ready;
      const count = decoder.tracks.selectedTrack.frameCount;
      decoder.close();
      return count;
    }, gif.toString('base64'));
    expect(gifFrames, 'o Edge deve decodificar os dois quadros do GIF de teste').toBe(2);
    const root = posts[0];
    await pa.goto(web + '/feed');
    await expect(pa.getByRole('button', { name: /Abrir conversa: Ideia curta/ })).toBeVisible();
    await evidence(pa, 'integrated-map-desktop');
    expect((await b.request.post(api + '/bubbles', { headers, data: {
      title: 'Tentativa', content: 'Teste', subject: 'Geral', mediaUrl: root.mediaUrl,
    } })).status()).toBe(403);
    expect((await b.request.delete(api + '/bubbles/' + root._id, { headers })).status()).toBe(403);
    expect((await b.request.patch(api + '/upload/cover-url', { headers, data: { coverUrl: root.mediaUrl } })).status()).toBe(403);

    for (const [context, target] of [[a, userB.id], [b, userA.id]]) {
      const follow = await context.request.post(api + '/users/follow/' + target, { headers });
      expect(follow.status()).toBe(200);
      expect((await follow.json()).isFollowing).toBe(true);
    }
    await openNavigation(pb, 'Explorar');
    const search = pb.getByRole('searchbox', { name: 'Buscar pessoas, bolhas ou temas' });
    await search.fill('Ideia curta');
    await expect(pb.getByRole('button', { name: 'Publicação: Ideia curta' })).toBeVisible();
    await evidence(pb, 'integrated-explore-mobile');
    await pb.getByRole('button', { name: 'Publicação: Ideia curta' }).click();
    await expect(pb).toHaveURL(new RegExp('/bubble/' + root._id));
    await pb.getByRole('button', { name: /Curtir, \d+ curtidas/ }).click();
    const breath = pb.getByRole('button', { name: /Penso assim, \d+ sopros/ });
    const breathed = pb.waitForResponse(r => r.url() === api + '/bubbles/' + root._id + '/sopro' && r.request().method() === 'POST', { timeout: 10000 });
    await breath.click();
    expect((await breathed).status()).toBe(200);
    await evidence(pb, 'integrated-detail-mobile');
    expect((await b.request.post(api + '/bubbles/' + root._id + '/sopro', { headers })).status()).toBe(409);
    await pb.getByRole('button', { name: 'Comentários' }).click();
    await pb.getByLabel('Escrever comentário').fill('Comentário de B');
    const commented = pb.waitForResponse(r => r.url() === api + '/bubbles/' + root._id + '/comment' && r.request().method() === 'POST', { timeout: 10000 });
    await pb.getByRole('button', { name: 'Comentar', exact: true }).click();
    expect((await commented).status()).toBe(201);
    const list = await a.request.get(api + '/bubbles/' + root._id + '/comments?parentCommentId=root');
    const parent = (await list.json()).comments.find(c => c.text === 'Comentário de B');
    expect(parent).toBeTruthy();
    // Advance only the fixture cooldown; the real API still validates each action.
    for (const [context, text, parentCommentId] of [
      [a, 'Resposta de A', parent._id], [b, 'Segunda ideia de B'], [a, 'Outra ideia de A'],
    ]) {
      await expireCommentCooldown(root._id);
      const response = await context.request.post(api + '/bubbles/' + root._id + '/comment', {
        headers, data: { text, ...(parentCommentId ? { parentCommentId } : {}) },
      });
      expect(response.status()).toBe(201);
    }
    const detail = await a.request.get(api + '/bubbles/' + root._id);
    expect(detail.status()).toBe(200);
    expect((await detail.json()).bubble.hasLeaked).toBe(true);
    await pb.getByRole('button', { name: 'Mapa', exact: true }).click();
    await expect(pb).toHaveURL(/\/feed/);
    await openNavigation(pb, 'Perfil');
    await expect(pb).toHaveURL(/\/profile/);
    await pb.getByRole('button', { name: 'Editar perfil' }).click();
    await expect(pb.getByRole('heading', { name: /Editar perfil/ })).toBeVisible();
    await pb.getByRole('button', { name: 'Cancelar' }).click();
    expect((await guest.request.get(api + '/bubbles/' + root._id)).status()).toBe(401);
    expect((await b.request.post(api + '/auth/logout', { headers })).status()).toBe(200);
    expect((await b.request.post(api + '/auth/refresh-token', { headers })).status()).toBe(401);
  } finally { await Promise.all([a.close(), b.close(), guest.close()]); }
});
