const { test, registerFixture, grantNoteModerationFixture, noteAuditCountFixture } = require('./isolatedTest.cjs');
const { expect } = require('@playwright/test');
const path = require('node:path');
const api = `http://127.0.0.1:${process.env.BOLHA_E2E_API_PORT || 5290}/api`;
const web = `http://127.0.0.1:${process.env.BOLHA_E2E_WEB_PORT || 5291}`;
const headers = { Origin: web };

async function account(browser, username) {
  const context = await browser.newContext();
  const response = await registerFixture(context.request, api + '/auth/register', {
    headers, data: { username, email: username + '@example.test', password: 'BolhaLocal123' },
  });
  expect(response.status()).toBe(201);
  return { context, id: (await response.json()).user.id };
}
const post = (context, url, data = {}) => context.request.post(api + url, { headers, data });
const get = (context, url) => context.request.get(api + url);

test('recados privados, consentimento e moderação específica', async ({ browser, request }) => {
  const a = await account(browser, 'note_alice');
  const b = await account(browser, 'note_bob');
  const c = await account(browser, 'note_carol');
  const admin = await account(browser, 'note_admin');
  const mod = await account(browser, 'note_mod');
  try {
    await grantNoteModerationFixture(mod.id);
    await grantNoteModerationFixture(admin.id, 'admin', false);
    const privateNote = await post(a.context, '/recados/wall/note_bob', { text: 'Recado reservado de teste' });
    expect(privateNote.status()).toBe(201);
    const id = (await privateNote.json()).id;
    const publicNote = await post(a.context, '/recados/wall/note_bob', { text: 'Recado público de teste', visibility: 'public' });
    expect(publicNote.status()).toBe(201);
    for (const response of [await request.get(api + '/recados/wall/note_bob'), await get(c.context, '/recados/wall/note_bob')]) {
      const data = await response.json();
      expect(data.notes).toHaveLength(1);
      expect(JSON.stringify(data)).not.toContain('Recado reservado');
    }
    const guest = await browser.newContext({ viewport: { width: 390, height: 844 } });
    try {
      const page = await guest.newPage();
      await page.goto(web + '/profile/note_bob');
      await page.getByRole('link', { name: 'Recados' }).click();
      await expect(page.getByRole('button', { name: /Recado público de teste/ })).toBeVisible();
      await expect(page.getByText('Recado reservado de teste')).toHaveCount(0);
    } finally { await guest.close(); }
    expect((await (await get(b.context, '/recados/wall/note_bob')).json()).notes).toHaveLength(2);
    expect((await post(c.context, '/recados/' + id + '/report', { reason: 'Motivo teste' })).status()).toBe(404);
    expect((await post(c.context, '/recados/' + id + '/publication-consent')).status()).toBe(404);
    expect((await post(a.context, '/recados/' + id + '/publication-request')).status()).toBe(200);
    expect((await post(a.context, '/recados/' + id + '/publication-consent')).status()).toBe(409);
    const report = await post(b.context, '/recados/' + id + '/report', { reason: 'Revisão de teste' });
    expect(report.status()).toBe(201);
    expect((await get(admin.context, '/recados/moderation/reports')).status()).toBe(403);
    const reports = await (await get(mod.context, '/recados/moderation/reports')).json();
    expect(JSON.stringify(reports)).not.toContain('Recado reservado');
    const reportId = reports.reports[0]._id;
    expect((await post(mod.context, '/recados/moderation/reports/' + reportId + '/open')).status()).toBe(400);
    const opened = await post(mod.context, '/recados/moderation/reports/' + reportId + '/open', { reason: 'Análise de teste' });
    expect((await opened.json()).evidence).toBe('Recado reservado de teste');
    expect(await noteAuditCountFixture(reportId)).toBe(1);
    expect((await post(b.context, '/recados/' + id + '/publication-consent')).status()).toBe(200);
    expect((await (await request.get(api + '/recados/wall/note_bob')).json()).notes).toHaveLength(2);
    expect((await c.context.request.delete(api + '/recados/' + id + '/sent', { headers })).status()).toBe(404);
    expect((await b.context.request.delete(api + '/recados/' + id + '/wall', { headers })).status()).toBe(200);
    expect((await (await request.get(api + '/recados/wall/note_bob')).json()).notes).toHaveLength(1);
    const senderWall = await (await get(a.context, '/recados/wall/note_bob')).json();
    expect(senderWall.notes.find(note => note.id === id).hiddenFromWall).toBe(true);
    expect((await a.context.request.delete(api + '/recados/' + id + '/sent', { headers })).status()).toBe(200);
    expect((await post(a.context, '/users/block/' + b.id)).status()).toBe(200);
    expect((await post(a.context, '/recados/wall/note_bob', { text: 'Bloqueado' })).status()).toBe(403);
    expect((await post(a.context, '/recados/wall/note_alice', { text: 'Para mim' })).status()).toBe(400);
    expect((await request.post(api + '/recados/wall/note_bob', { headers, data: { text: 'Sem sessão' } })).status()).toBe(401);
    for (const route of ['/messages/conversations', '/moderation/direct-messages/search']) {
      expect((await post(admin.context, route)).status()).toBe(410);
    }
  } finally { await Promise.all([a, b, c, admin, mod].map(account => account.context.close())); }
});

test('mural pelo perfil em desktop e celular', async ({ browser }) => {
  test.setTimeout(90000);
  const a = await account(browser, 'wall_alice');
  const b = await account(browser, 'wall_bob');
  try {
    for (const width of [320, 390, 1440]) {
      const page = await a.context.newPage();
      await page.setViewportSize({ width, height: 844 });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto(web + '/profile/wall_bob');
      if (process.env.BOLHA_SCREENSHOT_DIR) await page.getByRole('link', { name: 'Recados' }).waitFor();
      if (process.env.BOLHA_SCREENSHOT_DIR) await page.screenshot({
        path: path.join(process.env.BOLHA_SCREENSHOT_DIR, 'perfil-recados-' + width + '.png'),
      });
      await page.getByRole('link', { name: 'Recados' }).click();
      await expect(page).toHaveURL(/\/recados\/wall_bob/);
      await page.getByRole('button', { name: 'Deixar recado' }).click();
      await expect(page.getByLabel('Visibilidade')).toHaveValue('private');
      await page.getByLabel('Seu recado').fill('Olá, recado de teste ' + width);
      await page.getByRole('button', { name: 'Enviar recado' }).click();
      await page.getByRole('button', { name: new RegExp('Olá, recado de teste ' + width) }).click();
      await expect(page.getByRole('region', { name: 'Recado aberto' })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      if (process.env.BOLHA_SCREENSHOT_DIR) await page.screenshot({
        path: path.join(process.env.BOLHA_SCREENSHOT_DIR, 'recados-' + width + '.png'),
      });
      await page.getByRole('link', { name: 'Retribuir' }).count(); // remetente é o próprio usuário neste mural
      await page.close();
    }
    const page = await b.context.newPage();
    page.setDefaultTimeout(10000);
    await page.goto(web + '/profile');
    await page.getByRole('link', { name: 'Recados' }).click();
    await page.getByRole('button', { name: /Olá, recado de teste 390/ }).click();
    await page.getByRole('link', { name: 'Retribuir' }).click();
    await expect(page.getByLabel('Visibilidade')).toHaveValue('private');
    await expect(page.getByLabel('Seu recado')).toHaveValue('');
  } finally { await a.context.close(); await b.context.close(); }
});
