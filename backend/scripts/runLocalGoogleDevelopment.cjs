// Opt-in local OAuth environment. Never connects to the project's MongoDB URI.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const net = require('node:net');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const dotenv = require('dotenv');
const { MongoMemoryServer } = require('mongodb-memory-server');

const backend = path.resolve(__dirname, '..');
let mongo;
let api;
let stopping = false;

async function stop() {
  if (stopping) return;
  stopping = true;
  if (api && api.exitCode === null && api.signalCode === null) {
    await new Promise(resolve => { api.once('close', resolve); api.kill(); });
  }
  if (mongo) await mongo.stop({ doCleanup: false });
}

function checkPort(port, host) {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', () => reject(new Error(`A porta ${port} em ${host} já está em uso. Confira o processo local antes de iniciar.`)));
    probe.listen({ port, host, ipv6Only: host === '::1', exclusive: true }, () => probe.close(resolve));
  });
}

process.once('SIGINT', () => stop().finally(() => process.exit(0)));
process.once('SIGTERM', () => stop().finally(() => process.exit(0)));

(async () => {
  try {
    const config = dotenv.parse(fs.readFileSync(path.join(backend, '.env')));
    const callback = 'http://localhost:5000/api/auth/google/callback';
    if (!config.GOOGLE_CLIENT_ID || !config.GOOGLE_CLIENT_SECRET || config.GOOGLE_CALLBACK_URL !== callback) {
      throw new Error('Configure o cliente Google local e o callback ' + callback + ' no backend/.env.');
    }
    const binaryName = 'mongod-x64-win32-7.0.24.exe';
    const binary = [process.env.MONGOD_PATH, path.join(os.homedir(), '.cache', 'mongodb-binaries', binaryName),
      path.join(backend, 'node_modules', '.cache', 'mongodb-memory-server', binaryName)]
      .filter(Boolean).find(file => fs.existsSync(file) && fs.statSync(file).isFile());
    if (!binary) throw new Error('MongoDB local 7.0.24 não encontrado. Defina MONGOD_PATH.');
    // localhost pode resolver para IPv6 no navegador. Um processo antigo
    // nesse endereço não pode coexistir com a API IPv4 deste ambiente.
    await checkPort(5000, '::1');
    await checkPort(5000, '127.0.0.1');
    await checkPort(27018, '127.0.0.1');
    process.env.MONGOMS_RUNTIME_DOWNLOAD = 'false';
    const dbPath = path.join(backend, '.cache', 'bolha-local', 'mongodb');
    fs.mkdirSync(dbPath, { recursive: true });
    mongo = await MongoMemoryServer.create({
      binary: { systemBinary: binary, version: '7.0.24' },
      instance: { ip: '127.0.0.1', port: 27018, forceSamePort: true, dbName: 'bolha_dev_test', dbPath, storageEngine: 'wiredTiger' },
    });
    const uri = mongo.getUri('bolha_dev_test');
    if (new URL(uri).hostname !== '127.0.0.1') throw new Error('Banco local inesperado.');
    const base = Object.fromEntries(['PATH', 'Path', 'SystemRoot', 'SYSTEMROOT', 'USERPROFILE', 'LOCALAPPDATA', 'APPDATA', 'TEMP', 'TMP', 'HOME']
      .filter(key => process.env[key]).map(key => [key, process.env[key]]));
    const secret = () => crypto.randomBytes(48).toString('hex');
    const invitePolicy = process.env.BOLHA_LOCAL_INVITE_REQUIRED || 'false';
    if (!['true', 'false'].includes(invitePolicy)) throw new Error('BOLHA_LOCAL_INVITE_REQUIRED deve ser true ou false.');
    api = spawn(process.execPath, ['src/server.js'], { cwd: backend, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: {
      ...base, NODE_ENV: 'test', BOLHA_LOCAL_E2E: '1', PORT: '5000', MONGO_URI: uri,
      BOLHA_INVITE_REQUIRED: invitePolicy,
      ...(config.BREVO_API_KEY ? { BREVO_API_KEY: config.BREVO_API_KEY } : {}),
      ...(config.BREVO_SENDER_EMAIL ? { BREVO_SENDER_EMAIL: config.BREVO_SENDER_EMAIL } : {}),
      ...((process.env.BOLHA_INVITE_CODE || config.BOLHA_INVITE_CODE) ? { BOLHA_INVITE_CODE: process.env.BOLHA_INVITE_CODE || config.BOLHA_INVITE_CODE } : {}),
      FRONTEND_URL: 'http://localhost:5173', GOOGLE_CALLBACK_URL: callback,
      GOOGLE_CLIENT_ID: config.GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET: config.GOOGLE_CLIENT_SECRET,
      JWT_SECRET: secret(), JWT_REFRESH_SECRET: secret(), SESSION_SECRET: secret(), LOG_LEVEL: 'error',
    } });
    let ready = false;
    api.stdout.on('data', chunk => { if (chunk.toString().includes('[CHECKPOINT] Servidor iniciado com sucesso na porta 5000.')) ready = true; });
    api.stderr.resume();
    api.on('error', () => { stop().finally(() => process.exit(1)); });
    for (let i = 0; i < 120 && !ready && api.exitCode === null; i++) await new Promise(resolve => setTimeout(resolve, 500));
    if (!ready) throw new Error('A API local não iniciou.');
    console.log('API Google local pronta em http://localhost:5000. Abra http://localhost:5173.');
    console.log('MongoDB local bolha_dev_test; Ctrl+C encerra a API e preserva os dados.');
    api.once('close', () => { stop().finally(() => process.exit(0)); });
  } catch (error) {
    console.error(error.message);
    await stop();
    process.exitCode = 1;
  }
})();
