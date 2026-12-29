// Starts only disposable infrastructure. No project .env or external database is used.
const { MongoMemoryServer } = require('mongodb-memory-server');
const { spawn } = require('node:child_process');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { mongo: mongoDriver } = require('mongoose');

const root = path.resolve(__dirname, '../..');
function localPort(value, fallback) {
  const port = value === undefined ? fallback : Number(value);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    throw new Error('Porta local de teste inválida.');
  }
  return port;
}
const apiPort = localPort(process.env.BOLHA_E2E_API_PORT, 5290);
const webPort = localPort(process.env.BOLHA_E2E_WEB_PORT, 5291);
if (apiPort === webPort) throw new Error('As portas locais devem ser diferentes.');
const children = [];
let mongo;
let stopping = false;

const baseEnv = Object.fromEntries(
  ['PATH', 'Path', 'SystemRoot', 'SYSTEMROOT', 'USERPROFILE', 'LOCALAPPDATA', 'APPDATA', 'TEMP', 'TMP', 'HOME']
    .filter((key) => process.env[key]).map((key) => [key, process.env[key]])
);
const env = {
  ...baseEnv,
  NODE_ENV: 'test',
  BOLHA_LOCAL_E2E: '1',
  E2E_TEST_MODE: 'true',
  BOLHA_INVITE_CODE: 'fixture-private-invite-code-only',
  PORT: String(apiPort),
  BOLHA_E2E_API_PORT: String(apiPort),
  BOLHA_E2E_WEB_PORT: String(webPort),
  FRONTEND_URL: `http://127.0.0.1:${webPort}`,
  VITE_API_BASE_URL: `http://127.0.0.1:${apiPort}/api`,
  JWT_SECRET: 'local-e2e-access-only',
  JWT_REFRESH_SECRET: 'local-e2e-refresh-only',
  SESSION_SECRET: 'local-e2e-session-only',
  MONGOMS_VERSION: '7.0.24',
  MONGOMS_RUNTIME_DOWNLOAD: 'false',
  ...(process.env.BOLHA_E2E_BROWSER ? { BOLHA_E2E_BROWSER: process.env.BOLHA_E2E_BROWSER } : {}),
  LOG_LEVEL: 'error',
  ...(process.env.BOLHA_SCREENSHOT_DIR ? { BOLHA_SCREENSHOT_DIR: process.env.BOLHA_SCREENSHOT_DIR } : {}),
  ...(process.env.BOLHA_SCENE_CAPTURE_STAGE ? { BOLHA_SCENE_CAPTURE_STAGE: process.env.BOLHA_SCENE_CAPTURE_STAGE } : {}),
  ...(process.env.BOLHA_E2E_OUTPUT_DIR ? { BOLHA_E2E_OUTPUT_DIR: process.env.BOLHA_E2E_OUTPUT_DIR } : {}),
};

function start(args, cwd, readyMarker) {
  const child = spawn(process.execPath, args, { cwd, env, stdio: ['ignore', 'pipe', 'ignore'] });
  let output = '';
  child.stdout.on('data', (chunk) => {
    output = (output + chunk.toString()).slice(-4096);
    if (output.includes(readyMarker)) child.localReady = true;
  });
  child.on('error', () => { child.startFailed = true; });
  children.push(child);
  return child;
}

async function waitFor(url, child) {
  for (let i = 0; i < 120; i++) {
    if (child.startFailed || child.exitCode !== null || child.signalCode !== null) {
      throw new Error(`Um servidor local encerrou antes de ficar pronto. Verifique se as portas ${apiPort} e ${webPort} estão livres.`);
    }
    if (!child.localReady) {
      await new Promise((resolve) => setTimeout(resolve, 500));
      continue;
    }
    try {
      if ((await fetch(url, { signal: AbortSignal.timeout(1000) })).ok) return;
    } catch { /* Server is still starting. */ }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error('O servidor local não respondeu dentro do prazo.');
}

async function cleanup() {
  if (stopping) return;
  stopping = true;
  await Promise.all(children.map((child) => new Promise((resolve) => {
    if (child.startFailed || child.exitCode !== null || child.signalCode !== null) return resolve();
    const deadline = setTimeout(() => child.kill('SIGKILL'), 8000);
    deadline.unref();
    child.once('close', () => { clearTimeout(deadline); resolve(); });
    child.kill();
  })));
  if (mongo) await mongo.stop();
}

process.once('SIGINT', () => { cleanup().finally(() => process.exit(130)); });
process.once('SIGTERM', () => { cleanup().finally(() => process.exit(143)); });

(async () => {
  try {
    const localBinary = path.join(root, 'backend', 'node_modules', '.cache', 'mongodb-memory-server', 'mongod-x64-win32-7.0.24.exe');
    const binary = {
      version: '7.0.24',
      ...(process.platform === 'win32' && require('node:fs').existsSync(localBinary) ? { systemBinary: localBinary } : {}),
    };
    mongo = await MongoMemoryServer.create({ binary, instance: { dbName: 'bolha_test' } });
    env.MONGO_URI = mongo.getUri('bolha_test');
    env.BOLHA_E2E_INSTANCE = randomUUID();
    const markerClient = new mongoDriver.MongoClient(env.MONGO_URI);
    try {
      await markerClient.connect();
      await markerClient.db('bolha_test').collection('_e2e_instance').insertOne({ _id: env.BOLHA_E2E_INSTANCE });
    } finally {
      await markerClient.close();
    }
    const backend = start(['--require', './tests/helpers/fakeVerificationMail.cjs', '--require', './tests/helpers/fakeMediaProvider.cjs', 'src/server.js'], path.join(root, 'backend'), `[CHECKPOINT] Servidor iniciado com sucesso na porta ${apiPort}.`);
    const frontend = start(['scripts/localE2EVite.mjs'], path.join(root, 'frontend'), 'BOLHA_LOCAL_VITE_READY');
    await Promise.all([
      waitFor(`http://127.0.0.1:${apiPort}/health`, backend),
      waitFor(`http://127.0.0.1:${webPort}`, frontend),
    ]);
    const runner = spawn(process.execPath, [
      'node_modules/@playwright/test/cli.js', 'test', '--config=playwright.config.cjs', ...process.argv.slice(2),
    ], { cwd: path.join(root, 'frontend'), env, stdio: 'inherit' });
    children.push(runner);
    runner.on('error', () => { runner.startFailed = true; });
    process.exitCode = await new Promise((resolve) => runner.once('close', (code) => resolve(code ?? 1)));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  } finally {
    await cleanup();
  }
})();
