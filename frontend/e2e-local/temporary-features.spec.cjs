const { registerFixture } = require('./isolatedTest.cjs');
const { test } = require('./isolatedTest.cjs');
const { expect, request: playwrightRequest } = require('@playwright/test');

const web = `http://127.0.0.1:${process.env.BOLHA_E2E_WEB_PORT || 5291}`;
const api = `http://127.0.0.1:${process.env.BOLHA_E2E_API_PORT || 5290}/api`;

test('opções pausadas no HUD e por URL, com sopro gratuito preservado', async ({ browser }) => {
  test.setTimeout(60000);
  const author = await playwrightRequest.newContext({ extraHTTPHeaders: { Origin: web } });
  let id;
  try {
    expect((await registerFixture(author, api + '/auth/register', { data: { username: 'pausa_autor', email: 'pausa-autor@example.test', password: 'BolhaLocal123' } })).status()).toBe(201);
    const created = await author.post(api + '/bubbles', { data: { title: 'Conversa para sopro', subject: 'Humor', content: 'Texto fictício isolado.' } });
    expect(created.status()).toBe(201);
    id = (await created.json()).bubble._id;
  } finally { await author.dispose(); }

  for (const width of [320, 390, 1440]) {
    const mobile = width < 768;
    const context = await browser.newContext({ viewport: { width, height: mobile ? 844 : 900 }, isMobile: mobile, hasTouch: mobile });
    try {
      const page = await context.newPage();
      await page.goto('/feed');
      await checkMenu(page, mobile);
      for (const path of ['/messages', '/notifications', '/wallet?section=verification', '/verification']) {
        await page.goto(web + path);
        await expect(page.getByRole('heading', { name: 'Indisponível por enquanto' })).toBeVisible();
        await page.getByRole('link', { name: 'Voltar ao mapa' }).click();
        await expect(page).toHaveURL(/\/feed$/);
      }
      const username = 'pausa_' + width;
      expect((await registerFixture(context.request, api + '/auth/register', { headers: { Origin: web }, data: {
        username, email: username + '@example.test', password: 'BolhaLocal123',
      } })).status()).toBe(201);
      await page.goto('/feed');
      await checkMenu(page, mobile);
      await page.getByRole('button', { name: /Abrir navegação/ }).click();
      await page.getByRole('menuitem', { name: 'Perfil' }).click();
      await expect(page).toHaveURL(/\/profile/);
      await expect(page.getByRole('button', { name: 'Editar perfil' })).toBeVisible();
      await page.goto(`${web}/bubble/${id}`);
      const breath = page.getByRole('button', { name: /Penso assim, \d+ sopros/ });
      const response = page.waitForResponse(r => r.url() === `${api}/bubbles/${id}/sopro` && r.request().method() === 'POST');
      await breath.click();
      expect((await response).status()).toBe(200);
      await expect(breath).toHaveAttribute('aria-pressed', 'true');
    } finally { await context.close(); }
  }
});

async function checkMenu(page, mobile) {
  const toggle = page.getByRole('button', { name: /Abrir navegação/ });
  if (mobile) await toggle.tap(); else await toggle.click();
  const menu = page.getByRole('menu', { name: 'Navegação principal' });
  const messages = menu.getByRole('menuitem', { name: /Mensagens, Indisponível por enquanto/ });
  await expect(messages).toHaveAttribute('aria-disabled', 'true');
  const box = await messages.boundingBox();
  if (mobile) await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  else await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await messages.focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Space');
  await expect(page).toHaveURL(/\/feed$/);
  await menu.getByRole('menuitem', { name: 'Mais opções' }).click();
  const more = page.getByRole('menu', { name: 'Mais opções' });
  for (const name of [/Notificações, Indisponível por enquanto/, /Carteira, Indisponível por enquanto/]) {
    const item = more.getByRole('menuitem', { name });
    await expect(item).toHaveAttribute('aria-disabled', 'true');
    const rect = await item.boundingBox();
    if (mobile) await page.touchscreen.tap(rect.x + rect.width / 2, rect.y + rect.height / 2);
    else await page.mouse.click(rect.x + rect.width / 2, rect.y + rect.height / 2);
    await item.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/feed$/);
  }
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
}
