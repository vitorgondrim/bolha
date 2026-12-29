// Opt-in exclusivo do ensaio real, com IDs registrados e Mongo temporário local.
const mongoose = require('mongoose');
const fs = require('node:fs');
const path = require('node:path');
const attempts = new Map();
function persist() {
  const run = process.env.BOLHA_REAL_MEDIA_TEST_RUN;
  const dir = path.resolve(__dirname, '../../.cache/real-media-tests');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, run + '.json');
  fs.writeFileSync(file + '.tmp', JSON.stringify({ run, attempts: [...attempts.values()] }, null, 2));
  fs.renameSync(file + '.tmp', file);
}

function testNamespace() {
  const run = process.env.BOLHA_REAL_MEDIA_TEST_RUN;
  if (!run) return null;
  const connection = mongoose.connection;
  if (process.env.NODE_ENV !== 'test' || !/^[a-f0-9-]{36}$/.test(run)
    || connection.name !== 'bolha_media_test'
    || !['127.0.0.1', '::1', 'localhost'].includes(connection.host)) {
    throw new Error('Ensaio de mídia exige banco temporário local.');
  }
  return 'bolha-test/' + run;
}
function recordAttempt(publicId) {
  const namespace = testNamespace();
  if (!namespace || !publicId.startsWith(namespace + '/')) throw new Error('Identidade de teste inválida.');
  attempts.set(publicId, { publicId });
  persist();
}
function recordAsset(publicId, assetId) {
  const entry = attempts.get(publicId);
  if (!entry || typeof assetId !== 'string' || !assetId) throw new Error('Ativo de teste desconhecido.');
  entry.assetId = assetId;
  persist();
}
function hasAsset(assetId) {
  return [...attempts.values()].some(entry => entry.assetId === assetId);
}
module.exports = { testNamespace, recordAttempt, recordAsset, hasAsset, attempts };
