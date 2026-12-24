const { test } = require('./isolatedTest.cjs');
const { expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');
const api = `http://127.0.0.1:${process.env.BOLHA_E2E_API_PORT || 5290}/api`;
const web = `http://127.0.0.1:${process.env.BOLHA_E2E_WEB_PORT || 5291}`;
const windowsSample = 'C:/Windows/Web/Wallpaper/ThemeC/img28.jpg';
const photoPath = process.env.BOLHA_E2E_PHOTO_PATH || (fs.existsSync(windowsSample) ? windowsSample : null);
const texts = {
  short: 'Uma ideia breve para conversar.',
  medium: 'A luz muda a maneira como percebemos a paisagem. '.repeat(3).trim(),
  maximum: ('Uma conversa longa sobre a paisagem, as cores e os detalhes que descobrimos ao observar. '.repeat(6)).slice(0, 500),
};

test('foto de fundo e leitura ampliada preservam o texto e crescem com ele', async ({ page }) => {
  const username = `photo${String(Date.now()).slice(-8)}`;
  const headers = { Origin: web };
  expect((await page.request.post(`${api}/auth/register`, {
    headers, data: { username, email: `${username}@example.test`, password: 'BolhaLocal123' },
  })).status()).toBe(201);
  const created = await page.request.post(`${api}/bubbles`, {
    headers, data: { title: 'Paisagem na conversa', subject: 'Geral', content: texts.maximum },
  });
  expect(created.status()).toBe(201);
  const id = (await created.json()).bubble._id;
  const photo = photoPath ? 'data:image/jpeg;base64,' + fs.readFileSync(photoPath).toString('base64') : null;
  const images = {};
  for (const [name, width, height] of [['landscape', 960, 540], ['portrait', 540, 960], ['square', 720, 720]]) {
    images[name] = await page.evaluate(async ({ photo, width, height }) => {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (photo) {
        const image = new Image();
        image.src = photo;
        await image.decode();
        const scale = Math.max(width / image.width, height / image.height);
        const w = image.width * scale, h = image.height * scale;
        ctx.drawImage(image, (width - w) / 2, (height - h) / 2, w, h);
      } else {
        const gradient = ctx.createLinearGradient(0, 0, width, height);
        gradient.addColorStop(0, '#789f9a');
        gradient.addColorStop(1, '#193c35');
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, width, height);
      }
      return canvas.toDataURL('image/jpeg', .85);
    }, { photo, width, height });
  }
  let fixture = { image: images.landscape, text: texts.short };
  await page.route(`**/api/bubbles/${id}`, async route => {
    const response = await route.fetch();
    const body = await response.json();
    const bubble = body.bubble || body;
    Object.assign(bubble, { mediaUrl: fixture.image, mediaType: 'image', content: fixture.text });
    await route.fulfill({ response, json: body });
  });
  const sizes = {};
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: width === 1440 ? 900 : width === 390 ? 844 : 740 });
    for (const [shape, length] of [['landscape', 'short'], ['portrait', 'medium'], ['square', 'maximum']]) {
      fixture = { image: images[shape], text: texts[length] };
      await page.goto(`${web}/bubble/${id}?fixture=${width}-${shape}`);
      const media = page.locator('.scene-idea__media-layer .scene-media');
      await expect(media).toBeVisible();
      await page.waitForFunction(() => document.querySelector('.scene-media')?.naturalWidth > 0);
      await media.evaluate(image => image.decode());
      await page.waitForTimeout(200);
      expect(await media.evaluate(el => getComputedStyle(el).objectFit)).toBe('cover');
      await screenshot(page, `layer-${width}-${shape}-${length}`);
      if (width < 700 && length !== 'short') {
        await page.getByRole('button', { name: 'Ler mais' }).click();
        const dialog = page.getByRole('dialog', { name: 'Texto completo da conversa' });
        await expect(dialog).toBeVisible();
        await page.waitForTimeout(320);
        const bounds = await dialog.boundingBox();
        expect(Math.abs(bounds.width - bounds.height)).toBeLessThan(2);
        expect(bounds.x).toBeGreaterThanOrEqual(0);
        expect(bounds.x + bounds.width).toBeLessThanOrEqual(width + 1);
        sizes[`${width}-${length}`] = bounds.width;
        const copy = dialog.locator('.scene-copy--expanded');
        await expect(copy).toHaveText(texts[length]);
        const scroll = await copy.evaluate(el => {
          el.scrollTop = el.scrollHeight;
          return { top: el.scrollTop, height: el.clientHeight, total: el.scrollHeight, width: el.clientWidth, scrollWidth: el.scrollWidth };
        });
        expect(scroll.scrollWidth).toBeLessThanOrEqual(scroll.width + 1);
        if (length === 'maximum') {
          expect(scroll.total).toBeGreaterThan(scroll.height);
          expect(scroll.top).toBeGreaterThan(0);
        }
        await copy.evaluate(el => { el.scrollTop = 0; });
        await screenshot(page, `layer-${width}-${shape}-${length}-expanded`);
        await page.keyboard.press('Escape');
        await expect(dialog).toHaveCount(0);
      }
      const pageSize = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
      expect(pageSize[0]).toBeLessThanOrEqual(pageSize[1]);
    }
  }
  for (const width of [390, 320]) expect(sizes[`${width}-maximum`]).toBeGreaterThanOrEqual(sizes[`${width}-medium`]);
});

async function screenshot(page, name) {
  if (process.env.BOLHA_SCREENSHOT_DIR) {
    await page.screenshot({ path: path.join(process.env.BOLHA_SCREENSHOT_DIR, name + '.png') });
  }
}
