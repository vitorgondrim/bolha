const { defineConfig } = require('@playwright/test');

const browser = process.env.BOLHA_E2E_BROWSER || 'msedge';
if (!['msedge', 'chromium'].includes(browser)) throw new Error('Navegador E2E inválido.');

if (process.env.BOLHA_LOCAL_E2E !== '1') {
  throw new Error('Use npm run test:e2e para iniciar o ambiente isolado.');
}

module.exports = defineConfig({
  testDir: './e2e-local',
  workers: 1,
  retries: 0,
  timeout: 45_000,
  reporter: 'list',
  ...(process.env.BOLHA_E2E_OUTPUT_DIR ? { outputDir: process.env.BOLHA_E2E_OUTPUT_DIR } : {}),
  use: {
    baseURL: `http://127.0.0.1:${process.env.BOLHA_E2E_WEB_PORT || 5291}`,
    browserName: 'chromium',
    ...(browser === 'msedge' ? { channel: 'msedge' } : {}),
    // The isolated browser may reach only the local app and API.
    launchOptions: {
      args: ['--proxy-server=http://127.0.0.1:9', '--proxy-bypass-list=localhost;127.0.0.1'],
    },
    screenshot: 'off',
    video: 'off',
    trace: 'off',
  },
});
