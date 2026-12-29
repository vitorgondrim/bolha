// Ambiente opcional e isolado. Nunca carrega o .env do projeto.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const net = require('node:net');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');

process.env.MONGOMS_RUNTIME_DOWNLOAD = 'false';
const { MongoMemoryServer } = require('mongodb-memory-server');
const root = path.resolve(__dirname, '../..');
const dbPath = path.join(root, 'backend', '.cache', 'bolha-local', 'mongodb');
const ports = [27018, 5290, 5291];
const children = [];
let mongo;
let stopping = false;

function findBinary() {
  const name = 'mongod-x64-win32-7.0.24.exe';
  const candidates = [
    process.env.MONGOD_PATH,
    path.join(os.homedir(), '.cache', 'mongodb-binaries', name),
    path.join(root, 'backend', 'node_modules', '.cache', 'mongodb-memory-server', name),
  ].filter(Boolean);
  const binary = candidates.find((candidate) => fs.existsSync(candidate) && fs.statSync(candidate).isFile());
  if (!binary) throw new Error('mongod 7.0.24 não encontrado. Informe MONGOD_PATH para um executável local instalado.');
  return binary;
}

function requireFreePort(port) {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', () => reject(new Error('Porta local ocupada: ' + port)));
    probe.listen(port, '127.0.0.1', () => probe.close(resolve));
  });
}

function start(args, cwd, env, marker) {
  const child = spawn(process.execPath, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  children.push(child);
  child.ready = false;
  child.stdout.on('data', (chunk) => {
    if (chunk.toString().includes(marker)) child.ready = true;
  });
  // Não encaminha logs de requisições ou valores de ambiente ao terminal.
  child.stderr.resume();
  child.on('error', () => { child.failed = true; });
  return child;
}

async function waitFor(url, child) {
  for (let attempt = 0; attempt < 120; attempt++) {
    if (child.failed || child.exitCode !== null || child.signalCode !== null) {
      throw new Error('Um servidor local encerrou durante a inicialização.');
    }
    if (child.ready) {
      try {
        if ((await fetch(url, { signal: AbortSignal.timeout(1000) })).ok) return;
      } catch { /* inicialização em andamento */ }
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error('Tempo esgotado ao iniciar o ambiente local.');
}

async function seed(uri) {
  const parsed = new URL(uri);
  if (parsed.hostname !== '127.0.0.1' || parsed.port !== '27018' || parsed.pathname !== '/bolha_dev_test') {
    throw new Error('Semeadura permitida apenas no banco local bolha_dev_test.');
  }
  const mongoose = require('mongoose');
  const User = require('../src/models/User');
  const Bubble = require('../src/models/Bubble');
  await mongoose.connect(uri);
  try {
    const fixtures = [
      ['demo_mar', 'Praias para conhecer', 'Praia'],
      ['demo_cine', 'Qual filme você veria de novo?', 'Cinema'],
      ['demo_bola', 'O jogo de domingo', 'Futebol'],
    ];
    for (const [username, title, subject] of fixtures) {
      const email = username + '@example.com';
      let user = await User.findOne({ username });
      if (user && user.email !== email) throw new Error('Nome de fixture já utilizado.');
      if (!user) user = await User.create({ username, email, password: 'BolhaTeste123!', authProvider: 'local' });
      if (!await Bubble.exists({ author: user._id, title })) {
        await Bubble.create({
          author: user._id, title, subject,
          content: 'Conversa fictícia para testar o Mapa local.',
          expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        });
      }
    }
  } finally {
    await mongoose.disconnect();
  }
}

async function cleanup() {
  if (stopping) return;
  stopping = true;
  await Promise.all(children.map((child) => new Promise((resolve) => {
    if (child.failed || child.exitCode !== null || child.signalCode !== null) return resolve();
    child.once('close', resolve);
    child.kill();
  })));
  if (mongo) await mongo.stop({ doCleanup: false });
}

process.once('SIGINT', () => { cleanup().finally(() => process.exit(0)); });
process.once('SIGTERM', () => { cleanup().finally(() => process.exit(0)); });

(async () => {
  try {
    const binary = findBinary();
    for (const port of ports) await requireFreePort(port);
    fs.mkdirSync(dbPath, { recursive: true });
    mongo = await MongoMemoryServer.create({
      binary: { systemBinary: binary, version: '7.0.24' },
      instance: { ip: '127.0.0.1', port: 27018, forceSamePort: true, dbName: 'bolha_dev_test', dbPath, storageEngine: 'wiredTiger' },
    });
    const uri = mongo.getUri('bolha_dev_test');
    const parsed = new URL(uri);
    if (parsed.hostname !== '127.0.0.1' || parsed.port !== '27018') throw new Error('Endereço local inesperado.');
    if (process.argv.includes('--seed')) await seed(uri);
    const base = Object.fromEntries(
      ['PATH', 'Path', 'SystemRoot', 'SYSTEMROOT', 'USERPROFILE', 'LOCALAPPDATA', 'APPDATA', 'TEMP', 'TMP', 'HOME']
        .filter((key) => process.env[key]).map((key) => [key, process.env[key]])
    );
    const env = {
      ...base, NODE_ENV: 'test', BOLHA_LOCAL_E2E: '1', PORT: '5290',
      ...(process.env.BOLHA_INVITE_CODE ? { BOLHA_INVITE_CODE: process.env.BOLHA_INVITE_CODE } : {}),
      MONGO_URI: uri, FRONTEND_URL: 'http://127.0.0.1:5291',
      VITE_API_BASE_URL: 'http://127.0.0.1:5290/api',
      JWT_SECRET: crypto.randomBytes(48).toString('hex'),
      JWT_REFRESH_SECRET: crypto.randomBytes(48).toString('hex'),
      SESSION_SECRET: crypto.randomBytes(48).toString('hex'),
      LOG_LEVEL: 'error',
    };
    const backend = start(['src/server.js'], path.join(root, 'backend'), env, '[CHECKPOINT] Servidor iniciado com sucesso na porta 5290.');
    const frontend = start(['scripts/localE2EVite.mjs'], path.join(root, 'frontend'), env, 'BOLHA_LOCAL_VITE_READY');
    await Promise.all([waitFor('http://127.0.0.1:5290/health', backend), waitFor('http://127.0.0.1:5291', frontend)]);
    console.log('Bolha local isolado: http://127.0.0.1:5291/feed');
    console.log('Banco: bolha_dev_test em 127.0.0.1:27018. Ctrl+C encerra sem apagar os dados.');
    await Promise.race(children.map((child) => new Promise((resolve) => child.once('exit', resolve))));
    await cleanup();
  } catch (error) {
    console.error(error.message);
    await cleanup();
    process.exitCode = 1;
  }
})();
