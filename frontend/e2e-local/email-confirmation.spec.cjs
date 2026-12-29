const { test, readTestCode, allowFixtureResend } = require('./isolatedTest.cjs');
const { expect } = require('@playwright/test');

for (const width of [320, 390]) {
  test(`confirmação por e-mail em ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.clock.install();
    const email = `confirm-${width}@example.test`;
    await page.goto('/access?mode=register');
    await page.getByLabel('Código de convite').fill('fixture-private-invite-code-only');
    await page.locator('#username').fill('confirm_' + width);
    await page.locator('#email').fill(email);
    await page.locator('#password').fill('BolhaLocal123');
    await page.getByRole('button', { name: 'Criar conta', exact: true }).click();
    const code = page.getByLabel('Código de 6 dígitos');
    await expect(code).toBeVisible();
    await expect(page.getByText(/Código válido por mais/)).toBeVisible();
    await expect(page.getByRole('button', { name: /Reenviar código em/ })).toBeDisabled();
    const original = await readTestCode(email);
    await code.evaluate((el, value) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData('text/plain', value.slice(0, 3) + ' ' + value.slice(3));
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
    }, original);
    await expect(code).toHaveValue(original);
    await page.clock.fastForward(601000);
    await expect(page.getByText(/Código expirado/)).toBeVisible();
    await allowFixtureResend(email);
    await page.getByRole('button', { name: 'Reenviar código', exact: true }).click();
    await expect(page.getByText(/Código válido por mais/)).toBeVisible();
    await expect(page.getByRole('button', { name: /Reenviar código em/ })).toBeDisabled();
    await code.fill(await readTestCode(email));
    await page.getByLabel('Senha', { exact: true }).fill('BolhaLocal123');
    await page.getByRole('button', { name: 'Confirmar', exact: true }).click();
    await expect(page).toHaveURL(/\/feed/);
  });
}
