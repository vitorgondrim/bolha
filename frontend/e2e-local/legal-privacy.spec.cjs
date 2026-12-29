const { test } = require('./isolatedTest.cjs');
const { expect } = require('@playwright/test');

for (const width of [390, 1440]) {
  test(`documentos legais pelo acesso em ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/access');
    await page.getByRole('link', { name: 'Termos', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Termos de Uso' })).toBeVisible();
    await expect(page.getByText(/Rascunho para revisão jurídica/)).toBeVisible();
    await page.getByRole('link', { name: 'Política de Privacidade' }).click();
    await expect(page.getByRole('heading', { name: 'Política de Privacidade' })).toBeVisible();
    await expect(page.getByText(/CONTROLADOR A DEFINIR/)).toBeVisible();
    await page.getByRole('link', { name: 'Voltar à entrada' }).click();
    await expect(page).toHaveURL(/\/access/);
  });
}
