const { test } = require('./isolatedTest.cjs');
const { expect } = require('@playwright/test');
const path = require('node:path');
const api = 'http://127.0.0.1:' + (process.env.BOLHA_E2E_API_PORT || 5290) + '/api';
const web = 'http://127.0.0.1:' + (process.env.BOLHA_E2E_WEB_PORT || 5291);
const cover = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="900" height="450"><defs><linearGradient id="g"><stop stop-color="#36776c"/><stop offset="1" stop-color="#264448"/></linearGradient></defs><path fill="url(#g)" d="M0 0h900v450H0z"/><circle cx="250" cy="120" r="95" fill="#86b9a4"/></svg>');
const avatar = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path fill="#477e70" d="M0 0h100v100H0z"/><circle cx="50" cy="36" r="19" fill="#c6e5cf"/><path fill="#9bc6b1" d="M12 100c2-26 17-41 38-41s36 15 38 41z"/></svg>');
const bio = 'Uma apresentação longa para conferir a leitura e a disposição dos elementos dentro da esfera do perfil. '.repeat(2).slice(0, 150);
const shortBio = 'Gosto de cinema, música e conversas sobre tecnologia.';
const themes = ['Cinema', 'Praia', 'Música', 'Habbo'];
const legacyThemes = ['Cinema e narrativas contemporâneas', 'Praia e esportes de aventura', 'Música instrumental brasileira', 'Tecnologia e cultura digital'];

function textFitsSphere(sphere) {
  const bounds = sphere.getBoundingClientRect();
  const cx = bounds.left + bounds.width / 2, cy = bounds.top + bounds.height / 2;
  const walker = document.createTreeWalker(sphere.querySelector('.profile-sphere__details'), NodeFilter.SHOW_TEXT);
  let node;
  while ((node = walker.nextNode())) {
    if (!node.textContent.trim()) continue;
    if (node.parentElement.closest('.profile-sphere__interests, .profile-sphere__stats, .profile-sphere__badges, .profile-sphere__mobile-badges')) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    for (const rect of range.getClientRects()) {
      for (const x of [rect.left, rect.right]) for (const y of [rect.top, rect.bottom]) {
        if (Math.hypot(x - cx, y - cy) > bounds.width / 2 + 2) return { text: node.textContent, width: bounds.width, x, y, radius: bounds.width / 2, distance: Math.hypot(x - cx, y - cy) };
      }
    }
  }
  return true;
}

test('perfil esférico desktop e perfil móvel preservado pelo HUD', async ({ browser }) => {
  const context = await browser.newContext();
  try {
    const username = 'esferalocal' + String(Date.now()).slice(-6);
    const response = await context.request.post(api + '/auth/register', {
      headers: { Origin: web }, data: { username, email: username + '@example.test', password: 'BolhaLocal123' },
    });
    expect(response.status()).toBe(201);
    const other = await browser.newContext();
    const otherName = username + 'b';
    try {
      const registered = await other.request.post(api + '/auth/register', {
        headers: { Origin: web }, data: { username: otherName, email: otherName + '@example.test', password: 'BolhaLocal123' },
      });
      expect(registered.status()).toBe(201);
    } finally { await other.close(); }
    let legacy = false;
    let maximum = false;
    await context.route('**/api/users/me', async route => {
      const original = await route.fetch();
      const data = await original.json();
      if (data.user) Object.assign(data.user, { coverUrl: cover, avatarUrl: avatar, bio: !maximum && !legacy ? shortBio : bio, commonThemes: legacy ? legacyThemes : maximum ? themes : themes.slice(0, 3) });
      data.badges = ['fura_bolha', 'soprador_lendario', 'o_estouro', 'sobrevivente'].slice(0, maximum ? 4 : 1).map((id, i) => ({ id, name: ['Fura bolha', 'Soprador lendário', 'O estouro', 'Sobrevivente'][i], tier: 'Ouro' }));
      await route.fulfill({ response: original, json: data });
    });
    for (const width of [1440, 1920, 1024, 390, 320, 430]) {
      legacy = false;
      maximum = false;
      const height = ({ 1440: 900, 1920: 1080, 1024: 768, 390: 844, 320: 740, 430: 932 })[width];
      const page = await context.newPage();
      await page.setViewportSize({ width, height });
      await page.goto(web + '/feed');
      await page.getByRole('button', { name: /Abrir navegação/ }).click();
      await page.getByRole('menuitem', { name: 'Perfil' }).click();
      await expect(page).toHaveURL(/\/profile/);
      if (width < 768) {
        await expect(page.locator('.profile-sphere')).toBeVisible();
        await expect(page.locator('.profile-hero')).toBeHidden();
        await expect(page.locator('.profile-conversations')).toBeHidden();
        await expect(page.locator('.profile-activity')).toBeHidden();
        await expect(page.locator('.app-topbar')).toHaveCount(0);
        await expect(page.locator('.profile-sphere').getByText(shortBio)).toBeVisible();
        const circle = await page.locator('.profile-sphere__film').boundingBox();
        expect(Math.abs(circle.width - circle.height)).toBeLessThan(2);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        if (process.env.BOLHA_SCREENSHOT_DIR) await page.screenshot({ fullPage: true, path: path.join(process.env.BOLHA_SCREENSHOT_DIR, 'profile-mobile-normal-' + width + '.png') });
        maximum = true;
        await page.reload();
        await expect(page.locator('.profile-sphere').getByText(bio.trim())).toBeVisible();
        const placement = await page.locator('.profile-sphere').evaluate(sphere => {
          const film = sphere.querySelector('.profile-sphere__film').getBoundingClientRect();
          const identity = sphere.querySelector('.profile-sphere__identity').getBoundingClientRect();
          const cluster = sphere.querySelector('.profile-sphere__cluster').getBoundingClientRect();
          return identity.top < film.bottom && cluster.top >= film.bottom - 2;
        });
        expect(placement).toBe(true);
        if (process.env.BOLHA_SCREENSHOT_DIR) await page.screenshot({ fullPage: true, path: path.join(process.env.BOLHA_SCREENSHOT_DIR, 'profile-mobile-maximum-' + width + '.png') });
        await page.getByRole('button', { name: /Conquistas/ }).click();
        await expect(page.getByRole('dialog', { name: 'Conquistas' })).toContainText('Sobrevivente');
        await page.keyboard.press('Escape');
        await expect(page.getByRole('dialog', { name: 'Conquistas' })).toBeHidden();
        await expect(page.locator('.profile-sphere__themes')).toContainText('Habbo');
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        if (width === 390) {
          await page.goto(web + '/profile/' + otherName);
          await expect(page.locator('.profile-sphere').getByRole('button', { name: 'Seguir', exact: true })).toBeVisible();
          await expect(page.getByRole('button', { name: 'Editar perfil' })).toHaveCount(0);
          await page.goto(web + '/profile');
          await expect(page.getByRole('button', { name: 'Editar perfil' })).toBeVisible();
        }
      } else {
        await expect(page.locator('.profile-sphere')).toBeVisible();
        await expect(page.locator('.profile-conversations')).toBeHidden();
        await expect(page.locator('.profile-activity')).toBeHidden();
        await expect(page.locator('.app-topbar')).toHaveCount(0);
        await expect(page.locator('.profile-sphere').getByText(shortBio)).toBeVisible();
        await expect(page.locator('.profile-sphere__badges')).toContainText('Fura bolha');
        const fits = await page.locator('.profile-sphere').evaluate(sphere => {
          const bounds = sphere.getBoundingClientRect();
          const details = sphere.querySelector('.profile-sphere__details');
          const content = details.getBoundingClientRect();
          return content.bottom <= bounds.bottom - 12 && details.scrollHeight <= details.clientHeight + 1 &&
            content.left >= bounds.left && content.right <= bounds.right && getComputedStyle(details).overflowY === 'visible';
        });
        expect(fits).toBe(true);
        expect(await page.locator('.profile-sphere').evaluate(textFitsSphere)).toBe(true);
        const satellites = await page.locator('.profile-sphere').evaluate(sphere => {
          const rects = ['.profile-sphere__stats', '.profile-sphere__interests', '.profile-sphere__mobile-badges'].map(selector => sphere.querySelector(selector).getBoundingClientRect());
          return rects.every(rect => Math.abs(rect.width - rect.height) < 2 && rect.left >= 0 && rect.right <= innerWidth);
        });
        expect(satellites).toBe(true);
        const placement = await page.locator('.profile-sphere').evaluate(sphere => {
          const bounds = sphere.getBoundingClientRect();
          const avatar = sphere.querySelector('.profile-sphere__avatar').getBoundingClientRect();
          const bio = sphere.querySelector('.profile-sphere__bio').getBoundingClientRect();
          const received = sphere.querySelector('.profile-sphere__received').getBoundingClientRect();
          return { size: avatar.width / bounds.width, x: (avatar.left - bounds.left) / bounds.width,
            y: (avatar.top - bounds.top) / bounds.height, bioWidth: bio.width / bounds.width,
            bioX: (bio.left - bounds.left) / bounds.width, bioBelow: bio.top > avatar.bottom,
            receivedCentered: Math.abs(received.left + received.width / 2 - bounds.left - bounds.width / 2) < 2 };
        });
        expect(placement.size).toBeCloseTo(.195, 2);
        expect(placement.x).toBeCloseTo(.10, 2);
        expect(placement.y).toBeCloseTo(.30, 2);
        expect(placement.bioWidth).toBeCloseTo(.64, 2);
        expect(placement.bioX).toBeCloseTo(.135, 2);
        expect(placement.bioBelow && placement.receivedCentered).toBe(true);
        if (process.env.BOLHA_SCREENSHOT_DIR) await page.screenshot({ path: path.join(process.env.BOLHA_SCREENSHOT_DIR, 'profile-desktop-positioned-' + width + '.png') });
        const badge = page.locator('.profile-sphere__badge-symbols [role="img"]').first();
        await badge.focus();
        await expect(badge).toHaveAccessibleName('Fura bolha · Ouro');
        await expect(page.getByRole('dialog', { name: 'Conquistas' })).toBeHidden();
        maximum = true;
        await page.reload();
        await expect(page.locator('.profile-sphere').getByText(bio.trim())).toBeVisible();
        await expect(page.locator('.profile-sphere__badges')).toContainText('Sobrevivente');
        const maximumFits = await page.locator('.profile-sphere').evaluate(sphere => {
          const bounds = sphere.getBoundingClientRect();
          const details = sphere.querySelector('.profile-sphere__details');
          const content = details.getBoundingClientRect();
          return content.bottom <= bounds.bottom - 12 && details.scrollHeight <= details.clientHeight + 1 &&
            getComputedStyle(details).overflowY === 'visible';
        });
        expect(maximumFits).toBe(true);
        expect(await page.locator('.profile-sphere').evaluate(textFitsSphere)).toBe(true);
        if (process.env.BOLHA_SCREENSHOT_DIR) await page.screenshot({ path: path.join(process.env.BOLHA_SCREENSHOT_DIR, 'profile-desktop-positioned-max-' + width + '.png') });
        await expect(page.locator('.profile-sphere__badge-symbols [role="img"]')).toHaveCount(4);
        await page.locator('.profile-sphere__badge-symbols [role="img"]').last().hover();
        await expect(page.locator('.profile-sphere__badge-symbols [role="img"]').last()).toHaveAccessibleName('Sobrevivente · Ouro');
        await page.mouse.move(0, 0);
        await page.getByRole('button', { name: 'Ver todos (4)' }).click();
        await expect(page.getByRole('dialog', { name: 'Todos os temas' })).toContainText('Habbo');
        await page.getByRole('dialog', { name: 'Todos os temas' }).getByRole('button', { name: 'Fechar' }).click();
        legacy = true;
        await page.reload();
        await expect(page.locator('.profile-sphere__themes')).toContainText(legacyThemes[0]);
        await page.getByRole('button', { name: 'Ver todos (4)' }).click();
        await expect(page.getByRole('dialog', { name: 'Todos os temas' })).toContainText(legacyThemes[0]);
        await page.getByRole('dialog', { name: 'Todos os temas' }).getByRole('button', { name: 'Fechar' }).click();
        expect(await page.locator('.profile-sphere__details').evaluate(el => {
          const sphere = el.closest('.profile-sphere').getBoundingClientRect();
          return el.getBoundingClientRect().bottom <= sphere.bottom - 12;
        })).toBe(true);
      }
      await page.getByRole('button', { name: 'Editar perfil' }).click();
      await expect(page.getByRole('button', { name: 'Cancelar' })).toBeVisible();
      const custom = page.getByRole('textbox', { name: 'Adicionar tema personalizado' });
      await custom.fill('a'.repeat(16));
      await expect(custom).toHaveValue('');
      await custom.fill('Habbo');
      await expect(custom).toHaveValue('Habbo');
      await page.getByRole('button', { name: 'Cancelar' }).click();
      if (width === 1440) {
        await page.goto(web + '/profile/' + otherName);
        await expect(page.locator('.profile-sphere').getByRole('button', { name: 'Seguir', exact: true })).toBeVisible();
        await expect(page.getByRole('button', { name: 'Ocultar do feed' })).toBeVisible();
        await expect(page.getByRole('button', { name: 'Editar perfil' })).toHaveCount(0);
      }
      await page.close();
    }
  } finally { await context.close(); }
});
