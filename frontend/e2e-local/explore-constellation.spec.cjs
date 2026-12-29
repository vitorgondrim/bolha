const { registerFixture } = require('./isolatedTest.cjs');
const { test } = require('./isolatedTest.cjs');
const { expect } = require('@playwright/test');
const path = require('node:path');
const api = 'http://127.0.0.1:' + (process.env.BOLHA_E2E_API_PORT || 5290) + '/api';
const web = 'http://127.0.0.1:' + (process.env.BOLHA_E2E_WEB_PORT || 5291);
async function capture(page, name) {
  if (process.env.BOLHA_SCREENSHOT_DIR) await page.screenshot({ path: path.join(process.env.BOLHA_SCREENSHOT_DIR, name + '.png') });
}
async function register(context, username) {
  const response = await registerFixture(context.request, api + '/auth/register', {
    headers: { Origin: web }, data: { username, email: username + '@example.test', password: 'BolhaLocal123' },
  });
  expect(response.status()).toBe(201);
}
test('constelação pelo HUD, resultados e retorno', async ({ browser }) => {
  test.setTimeout(120000);
  const suffix = String(Date.now()).slice(-6);
  const author = await browser.newContext();
  try {
    await register(author, 'cinemaana' + suffix);
    const created = await author.request.post(api + '/bubbles', {
      headers: { Origin: web }, multipart: { title: 'Cinema ao ar livre', content: 'Uma sessão de cinema no parque.', subject: 'Cinema' },
    });
    expect(created.status()).toBe(201);
    for (const width of [320, 390, 1440]) {
      const mobile = width < 700;
      const context = await browser.newContext({ viewport: { width, height: mobile ? 844 : 900 }, isMobile: mobile, hasTouch: mobile });
      try {
        await register(context, 'viewer' + suffix + width);
        const page = await context.newPage();
        for (const entry of ['/', '/feed']) {
          await page.goto(web + entry);
          await page.getByRole('button', { name: /Abrir navegação/ }).click();
          await page.getByRole('menuitem', { name: 'Explorar' }).click();
          await expect(page).toHaveURL(/\/explore/);
          await expect(page.getByRole('searchbox', { name: 'Buscar pessoas, bolhas ou temas' })).toBeVisible();
          await expect(page.locator('.app-topbar')).toHaveCount(0);
          await expect(page.locator('.app-footer__quick-actions')).toHaveCount(0);
          await capture(page, 'explore-entry-' + width + '-' + (entry === '/' ? 'root' : 'feed'));
          await expect(page.locator('.constellation-header').getByRole('button', { name: 'Mapa' })).toHaveCount(0);
          await page.getByRole('button', { name: /Abrir navegação/ }).click();
          await page.getByRole('menuitem', { name: 'Mapa' }).click();
          await expect(page).toHaveURL(/\/feed/);
          await capture(page, 'explore-return-' + width + '-' + (entry === '/' ? 'root' : 'feed'));
        }
        await page.getByRole('button', { name: /Abrir navegação/ }).click();
        await page.getByRole('menuitem', { name: 'Explorar' }).click();
        await expect(page).toHaveURL(/\/explore/);
        await expect(page.locator('.app-topbar')).toHaveCount(0);
        await expect(page.locator('.app-footer__quick-actions')).toHaveCount(0);
        await expect(page.getByRole('button', { name: /Abrir navegação/ })).toBeVisible();
        const input = page.getByRole('searchbox', { name: 'Buscar pessoas, bolhas ou temas' });
        await expect(input).toBeVisible();
        await capture(page, 'explore-' + width + '-empty');
        await input.fill('Cinema');
        await expect(page.getByRole('button', { name: /Pessoa: @cinemaana/ })).toBeVisible();
        await expect(page.getByRole('button', { name: /Publicação: Cinema ao ar livre/ })).toBeVisible();
        await capture(page, 'explore-' + width + '-mixed');
        const center = page.getByRole('button', { name: 'Centralizar exploração' });
        const hud = page.getByRole('button', { name: /Abrir navegação/ });
        const centerBox = await center.boundingBox();
        const hudBox = await hud.boundingBox();
        expect(Math.abs(centerBox.y + centerBox.height / 2 - hudBox.y - hudBox.height / 2)).toBeLessThan(5);
        await hud.click();
        if (mobile) await expect(center).toBeHidden();
        else await expect(center).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(center).toBeVisible();
        const world = page.locator('.explore-map-world');
        const original = await world.evaluate(el => el.style.transform);
        if (mobile) {
          const cdp = await context.newCDPSession(page);
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 20, y: 560 }] });
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 65, y: 600 }] });
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
          await cdp.detach();
        } else {
          await page.mouse.move(30, 600);
          await page.mouse.down();
          await page.mouse.move(100, 650, { steps: 5 });
          await page.mouse.up();
        }
        await expect.poll(() => world.evaluate(el => el.style.transform)).not.toBe(original);
        const moved = await world.evaluate(el => el.style.transform);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        await page.getByRole('button', { name: /Pessoa: @cinemaana/ }).click();
        await expect(page).toHaveURL(/\/profile\/cinemaana/);
        await page.getByRole('button', { name: 'Voltar à busca' }).click();
        await expect(input).toHaveValue('Cinema');
        await expect.poll(() => world.evaluate(el => el.style.transform)).toBe(moved);
        await page.getByRole('button', { name: 'Centralizar exploração' }).click();
        await expect.poll(() => world.evaluate(el => el.style.transform)).toBe(original);
        await page.getByRole('button', { name: /Publicação: Cinema ao ar livre/ }).click();
        await expect(page).toHaveURL(/\/bubble\//);
        await page.locator('.conversation-scene').getByRole('button', { name: 'Voltar', exact: true }).click();
        await expect(input).toHaveValue('Cinema');
        await page.getByRole('button', { name: 'Tema: Cinema' }).click();
        await expect(page.getByText('Tema selecionado · Cinema')).toBeVisible();
        await page.getByRole('button', { name: 'Voltar', exact: true }).click();
        await expect(input).toHaveValue('Cinema');
        await input.fill('@cinemaana' + suffix);
        await expect(page.getByRole('button', { name: /Pessoa: @cinemaana/ })).toBeVisible();
        await input.fill('ao ar livre');
        await expect(page.getByRole('button', { name: /Publicação: Cinema ao ar livre/ })).toBeVisible();
        await input.fill('parque');
        await expect(page.getByRole('button', { name: 'Assunto: parque' })).toBeVisible();
        await page.getByRole('button', { name: 'Assunto: parque' }).click();
        await expect(page.getByText('Busca no texto · parque')).toBeVisible();
        await input.fill('semresultadozzzz');
        await expect(page.getByText('Nenhum resultado. Tente outro termo.')).toBeVisible();
        await page.route('**/api/bubbles/explore-search*', route => route.fulfill({ status: 500, json: { message: 'Erro de teste' } }));
        await input.fill('falhadebusca');
        await expect(page.getByText('Não foi possível carregar a busca.')).toBeVisible();
        await page.unroute('**/api/bubbles/explore-search*');
        await page.getByRole('button', { name: 'Tentar novamente' }).click();
        await expect(page.getByText('Nenhum resultado. Tente outro termo.')).toBeVisible();
        await page.getByRole('button', { name: 'Limpar busca' }).click();
        await expect(input).toHaveValue('');
        if (mobile) { await page.setViewportSize({ width, height: 480 }); await input.focus(); await expect(input).toBeInViewport(); }
      } finally { await context.close(); }
    }
    const visitor = await browser.newContext();
    try {
      const page = await visitor.newPage();
      await page.goto(web + '/');
      await page.getByRole('button', { name: /Abrir navegação/ }).click();
      await page.getByRole('menuitem', { name: 'Explorar' }).click();
      await expect(page).toHaveURL(/\/explore$/);
      await expect(page.getByRole('searchbox', { name: 'Buscar pessoas, bolhas ou temas' })).toBeVisible();
      await page.getByRole('button', { name: 'Entrar para buscar' }).click();
      await expect(page).toHaveURL(/\/access\?returnTo=/);
      await page.getByRole('button', { name: 'Entrar', exact: true }).click();
      await page.locator('#identifier').fill('cinemaana' + suffix);
      await page.locator('#password').fill('BolhaLocal123');
      await page.locator('form').getByRole('button', { name: 'Entrar', exact: true }).click();
      await expect(page).toHaveURL(/\/explore$/, { timeout: 15000 });
      await page.goto(web + '/explore');
      await expect(page.getByRole('heading', { name: 'Explorar' })).toBeVisible();
      await expect(page.getByRole('searchbox', { name: 'Buscar pessoas, bolhas ou temas' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Entrar para buscar' })).toHaveCount(0);
    } finally { await visitor.close(); }
  } finally { await author.close(); }
});
