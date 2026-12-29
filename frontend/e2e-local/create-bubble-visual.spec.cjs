const { registerFixture } = require('./isolatedTest.cjs');
const { test } = require('./isolatedTest.cjs');
const { expect } = require('@playwright/test');
const path = require('node:path');
const api = `http://127.0.0.1:${process.env.BOLHA_E2E_API_PORT || 5290}/api`;
const web = `http://127.0.0.1:${process.env.BOLHA_E2E_WEB_PORT || 5291}`;

test('criação em esfera, assunto, mídia, fechamento e publicação local', async ({ browser }) => {
  for (const width of [1440, 390, 320]) {
    const mobile = width < 700;
    const context = await browser.newContext({
      viewport: { width, height: mobile ? 844 : 900 }, isMobile: mobile, hasTouch: mobile,
    });
    try {
      const page = await context.newPage();
      const username = 'create' + String(Date.now()).slice(-7) + String(width);
      expect((await registerFixture(page.request, api + '/auth/register', {
        headers: { Origin: web }, data: { username, email: username + '@example.test', password: 'BolhaLocal123' },
      })).status()).toBe(201);
      await page.goto(web + '/feed');
      const open = async () => {
        await page.getByRole('button', { name: /Abrir navegação/ }).click();
        await page.getByRole('menuitem', { name: 'Criar bolha' }).click();
        await expect(page.getByRole('dialog', { name: 'Criar Bolha' })).toBeVisible();
      };
      await open();
      const dialog = page.getByRole('dialog', { name: 'Criar Bolha' });
      const submit = dialog.getByRole('button', { name: 'Criar bolha', exact: true });
      const tips = dialog.getByRole('button', { name: 'Dicas' });
      const close = dialog.getByRole('button', { name: 'Fechar criação da conversa' });
      await expect(dialog.getByText('Dê vida a uma ideia. Interações renovam o contador até 48h restantes.')).toHaveCount(0);
      if (!mobile) {
        if (process.env.BOLHA_SCREENSHOT_DIR) {
          // Reconstitui apenas o cabeçalho anterior para a comparação visual.
          const baseline = await page.addStyleTag({ content: `
            .create-bubble-page__help { position: absolute; top: .15rem; left: 0; }
            .create-bubble-page__help button { padding-inline: .5rem; }
            .create-bubble-page__close { top: .15rem; padding: 0 .8rem; border: 1px solid #a1d7bf45;
              border-radius: 999px; background: #172821a6; color: #b9d0c3; font-size: .8rem; }
            .create-bubble-page__header p { margin: .35rem 0 0; color: #a9c0b3; font-size: .85rem; line-height: 1.4; }
          ` });
          await dialog.locator('header').evaluate(header => {
            const subtitle = document.createElement('p');
            subtitle.textContent = 'Dê vida a uma ideia. Interações renovam o contador até 48h restantes.';
            header.append(subtitle);
          });
          await capture(page, 'create-header-1440-antes-reconstituido');
          await dialog.locator('header p').evaluate(el => el.remove());
          await baseline.evaluate(el => el.remove());
        }
        const bounds = await tips.boundingBox();
        expect(bounds.x).toBeLessThan(70);
        expect(bounds.y).toBeLessThan(70);
        expect(await close.evaluate(el => {
          const style = getComputedStyle(el);
          return [style.borderTopWidth, style.backgroundColor];
        })).toEqual(['0px', 'rgba(0, 0, 0, 0)']);
      }
      await capture(page, `create-header-${width}-depois`);
      await expect(submit).toBeDisabled();
      await expect(dialog.getByRole('button', { name: 'Escolher assunto' })).toHaveCount(0);
      expect(await dialog.getByPlaceholder('O que você quer dizer?')
        .evaluate(el => getComputedStyle(el, '::placeholder').color)).toBe('rgb(238, 248, 242)');
      const sphere = dialog.locator('.create-bubble-page__sphere');
      const subject = dialog.getByLabel('Assunto', { exact: true });
      if (mobile) {
        await subject.click();
        await expect(dialog.getByRole('option')).toHaveCount(6);
        await capture(page, `create-topics-${width}-open`);
        await page.keyboard.press('ArrowDown');
        await page.keyboard.press('Escape');
        await expect(subject).toBeFocused();
      }
      const subjectStyle = await subject.evaluate(el => {
        const style = getComputedStyle(el.parentElement);
        return { border: style.borderTopWidth, background: style.backgroundColor };
      });
      expect(subjectStyle.border).toBe('0px');
      expect(subjectStyle.background).toBe('rgba(0, 0, 0, 0)');
      expect(await dialog.locator('.create-bubble-page__fields').evaluate(el => getComputedStyle(el).scrollbarWidth)).toBe('none');
      if (!mobile) {
        const circle = await sphere.boundingBox();
        const button = await submit.boundingBox();
        expect((button.y + button.height / 2 - circle.y) / circle.height).toBeGreaterThan(.74);
      }
      await capture(page, `create-refined-${width}-empty`);
      await tips.click();
      await expect(tips).toHaveAttribute('aria-expanded', 'true');
      await tips.press('Escape');
      await expect(tips).toHaveAttribute('aria-expanded', 'false');
      await expect(dialog).toBeVisible();
      await dialog.getByPlaceholder('O que você quer dizer?').fill('Uma ideia para conversar');
      await dialog.getByPlaceholder('Escreva sua ideia aqui...').fill('Uma mensagem de teste sobre o assunto escolhido.');
      if (mobile) {
        await subject.click();
        await dialog.getByRole('option', { name: 'Personalizado' }).click();
      } else await subject.selectOption('__custom');
      await dialog.getByPlaceholder('Tema personalizado').fill('Astronomia');
      await expect(submit).toBeEnabled();
      await page.evaluate(() => document.activeElement?.blur());
      await capture(page, `create-refined-${width}-filled`);
      const message = dialog.getByPlaceholder('Escreva sua ideia aqui...');
      await message.fill('Texto longo para testar a rolagem do campo. '.repeat(12).slice(0, 500));
      await message.press('Control+End');
      expect(await message.evaluate(el => el.scrollHeight)).toBeGreaterThan(await message.evaluate(el => el.clientHeight));
      expect(await message.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
      await message.fill('Uma mensagem de teste sobre o assunto escolhido.');
      const file = {
        name: 'imagem.png', mimeType: 'image/png',
        buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64'),
      };
      await dialog.locator('input[type=file]').setInputFiles(file);
      await expect(dialog.locator('.create-bubble-page__media-layer img')).toBeVisible();
      await capture(page, `create-refined-${width}-media`);
      await dialog.getByRole('button', { name: 'Remover foto' }).click();
      await expect(dialog.locator('.create-bubble-page__media-layer img')).toHaveCount(0);
      for (const [width, height] of [[240, 480], [480, 240], [320, 320]]) {
        const png = await page.evaluate(([w, h]) => {
          const canvas = document.createElement('canvas');
          canvas.width = w; canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#528b78'; ctx.fillRect(0, 0, w, h);
          return canvas.toDataURL('image/png').split(',')[1];
        }, [width, height]);
        await dialog.locator('input[type=file]').setInputFiles({
          name: 'fixture.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64'),
        });
        const preview = dialog.locator('.create-bubble-page__media-layer img');
        await expect.poll(() => preview.evaluate(el => [el.naturalWidth, el.naturalHeight])).toEqual([width, height]);
        await dialog.getByRole('button', { name: 'Remover foto' }).click();
      }
      await dialog.locator('input[type=file]').setInputFiles({
        name: 'teste.gif', mimeType: 'image/gif',
        buffer: Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64'),
      });
      await expect(dialog.locator('.create-bubble-page__media-layer img')).toBeVisible();
      await dialog.getByRole('button', { name: 'Remover foto' }).click();
      await close.click();
      await expect(dialog).toHaveCount(0);
      await open();
      await dialog.getByPlaceholder('O que você quer dizer?').fill('Publicação isolada');
      await dialog.getByPlaceholder('Escreva sua ideia aqui...').fill('Teste local de publicação.');
      if (mobile) {
        await subject.click();
        await dialog.getByRole('option', { name: 'Personalizado' }).click();
      } else await subject.selectOption('__custom');
      await dialog.getByPlaceholder('Tema personalizado').fill('Astronomia');
      if (mobile) await page.setViewportSize({ width, height: 480 });
      await dialog.getByPlaceholder('Escreva sua ideia aqui...').focus();
      await submit.scrollIntoViewIfNeeded();
      await expect(submit).toBeInViewport();
      const response = page.waitForResponse(res => res.url() === api + '/bubbles' && res.request().method() === 'POST');
      await submit.click();
      const published = await response;
      expect(published.status()).toBe(201);
      expect((await published.json()).bubble.subject).toBe('Astronomia');
      await expect(page).toHaveURL(/\/feed$/, { timeout: 10000 });
    } finally {
      await context.close();
    }
  }
});

async function capture(page, name) {
  if (process.env.BOLHA_SCREENSHOT_DIR) {
    await page.screenshot({ path: path.join(process.env.BOLHA_SCREENSHOT_DIR, name + '.png') });
  }
}

test('tema personalizado mantém espaço e valida após interação', async ({ browser }) => {
  for (const width of [320, 390, 1440]) {
    const mobile = width < 700;
    const context = await browser.newContext({ viewport: { width, height: mobile ? 844 : 900 }, isMobile: mobile, hasTouch: mobile });
    try {
      const page = await context.newPage();
      const username = 'custom' + String(Date.now()).slice(-7) + String(width);
      expect((await registerFixture(page.request, api + '/auth/register', {
        headers: { Origin: web }, data: { username, email: username + '@example.test', password: 'BolhaLocal123' },
      })).status()).toBe(201);
      await page.goto(web + '/feed?panel=create');
      const dialog = page.getByRole('dialog', { name: 'Criar Bolha' });
      await expect(dialog).toBeVisible();
      const subject = dialog.getByLabel('Assunto', { exact: true });
      if (mobile) {
        await subject.click();
        await dialog.getByRole('option', { name: 'Personalizado' }).click();
        const header = await dialog.locator('header').boundingBox();
        expect(header.y).toBeLessThan(60);
      } else await subject.selectOption('__custom');
      const custom = dialog.getByPlaceholder('Tema personalizado');
      await expect(custom).toBeVisible();
      await expect(dialog.getByRole('alert')).toHaveCount(0);
      await capture(page, `create-custom-${width}-empty`);
      await custom.fill('A');
      if (mobile) {
        const warning = dialog.getByText('Use pelo menos 2 letras.');
        await expect(warning).toBeVisible();
        await custom.fill('1');
        const field = await custom.boundingBox();
        const notice = await warning.boundingBox();
        const title = await dialog.getByPlaceholder('O que você quer dizer?').boundingBox();
        expect(field.y - (notice.y + notice.height)).toBeGreaterThanOrEqual(4);
        expect(title.y - (field.y + field.height)).toBeGreaterThanOrEqual(12);
        await capture(page, `create-custom-${width}-invalid-1`);
      }
      await dialog.getByPlaceholder('O que você quer dizer?').click();
      const warning = dialog.getByText('Use pelo menos 2 letras.');
      await expect(warning).toBeVisible();
      const field = await custom.boundingBox();
      const notice = await warning.boundingBox();
      if (mobile) expect(field.y - (notice.y + notice.height)).toBeGreaterThanOrEqual(4);
      else {
        expect(notice.y - (field.y + field.height)).toBeLessThan(15);
        await capture(page, `create-custom-${width}-invalid`);
      }
      await custom.fill('Astronomia e espaço');
      await expect(warning).toHaveCount(0);
      await capture(page, `create-custom-${width}-filled`);
      if (mobile) {
        await page.setViewportSize({ width, height: 480 });
        await custom.focus();
        await expect(custom).toBeInViewport();
      }
      if (mobile) {
        await subject.click();
        await dialog.getByRole('option', { name: 'Humor' }).click();
      } else await subject.selectOption('Humor');
      await expect(custom).toHaveCount(0);
    } finally { await context.close(); }
  }
});
