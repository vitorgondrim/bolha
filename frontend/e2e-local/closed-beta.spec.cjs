const { test } = require('./isolatedTest.cjs');
const { expect } = require('@playwright/test');

test('entrada oferece documentos públicos e exige convite no cadastro', async ({ page }) => {
  await page.goto('/?mode=register');
  await page.getByRole('link', { name: 'Privacidade' }).click();
  await expect(page.getByRole('heading', { name: 'Política de Privacidade', exact: true })).toBeVisible();
  await page.goBack();
  await page.getByRole('link', { name: 'Termos' }).click();
  await expect(page.getByRole('heading', { name: 'Termos de Uso' })).toBeVisible();
  await page.getByRole('link', { name: 'Voltar à entrada' }).click();
  await page.goto('/?mode=register');
  await page.getByLabel('Código de convite').fill('convite-incorreto');
  await page.locator('#username').fill('closed_test');
  await page.locator('#email').fill('closed@example.test');
  await page.locator('#password').fill('LocalPassword123');
  await page.locator('form button[type="submit"]').click();
  await expect(page.getByRole('alert')).toContainText('convite válido');
});
