// ============================================================
// 🫧 BOLHA — PLAYWRIGHT CONFIG
// ============================================================
const { defineConfig, devices } = require('@playwright/test');

const e2eMongoUri = process.env.E2E_MONGO_URI || 'mongodb://127.0.0.1:27017/bolha_e2e_test';
let parsedE2eMongoUri;
try {
  parsedE2eMongoUri = new URL(e2eMongoUri);
} catch {
  throw new Error('E2E_MONGO_URI deve apontar para um MongoDB local de teste.');
}

const e2eDatabase = parsedE2eMongoUri.pathname.replace(/^\//, '');
if (
  parsedE2eMongoUri.protocol !== 'mongodb:' ||
  !['localhost', '127.0.0.1', '[::1]', '::1'].includes(parsedE2eMongoUri.hostname) ||
  !e2eDatabase.endsWith('_test')
) {
  throw new Error('Os testes E2E só podem usar MongoDB local com banco terminado em _test.');
}

module.exports = defineConfig({
  testDir: './e2e',
  testMatch: '**/*.spec.cjs',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: [
    ['html'],
    ['list'],
  ],

  // ⏱ Timeout de 30s por teste
  timeout: 30_000,
  expect: {
    timeout: 10_000,
  },

  use: {
    // 🔗 URL base do frontend
    baseURL: 'http://localhost:5173',

    // 🖼️ Tira screenshot apenas em falha
    screenshot: 'only-on-failure',

    // 📹 Grava vídeo apenas em falha
    video: 'retain-on-failure',

    // 🧹 Limpa cookies/estado entre testes
    storageState: undefined,
  },

  // 🌐 Servidores que o Playwright deve iniciar
  webServer: [
    {
      // Backend (porta 5000)
      command: 'cd ../backend && npm run dev',
      port: 5000,
      // Nunca reutiliza um backend local que pode estar ligado a um banco real via .env.
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        MONGO_URI: e2eMongoUri,
        E2E_TEST_MODE: 'true',
      },
    },
    {
      // Frontend (porta 5173)
      command: 'npm run dev',
      port: 5173,
      // Nunca reutiliza um frontend que possa estar configurado para a API de produção.
      reuseExistingServer: false,
      timeout: 60_000,
      env: { VITE_API_BASE_URL: 'http://localhost:5000/api' },
    },
  ],

  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
});


