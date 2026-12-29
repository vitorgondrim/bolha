const { test: base } = require('@playwright/test');
const { mongo } = require('../../backend/node_modules/mongoose');

// Only the MongoMemoryServer instance created by runLocalE2E may be reset.
async function withIsolatedDatabase(operation) {
  const uri = process.env.MONGO_URI;
  const parsed = uri && new URL(uri);
  if (process.env.NODE_ENV !== 'test' || process.env.BOLHA_LOCAL_E2E !== '1' || !process.env.BOLHA_E2E_INSTANCE ||
    !parsed || parsed.protocol !== 'mongodb:' ||
    !['127.0.0.1', 'localhost'].includes(parsed.hostname) || parsed.pathname !== '/bolha_test') {
    throw new Error('O E2E exige o MongoDB temporário local bolha_test.');
  }
  const client = new mongo.MongoClient(uri);
  try {
    await client.connect();
    const db = client.db('bolha_test');
    if (!await db.collection('_e2e_instance').findOne({ _id: process.env.BOLHA_E2E_INSTANCE })) {
      throw new Error('A instância temporária do E2E não foi confirmada.');
    }
    return await operation(db);
  } finally {
    await client.close();
  }
}

const test = base.extend({
  isolatedFixtures: [async ({}, use) => {
    await withIsolatedDatabase(async db => {
      const collections = await db.listCollections({}, { nameOnly: true }).toArray();
      await Promise.all(collections.filter(({ name }) => name !== '_e2e_instance' && !name.startsWith('system.'))
        .map(({ name }) => db.collection(name).deleteMany({})));
    });
    await use();
  }, { auto: true }],
});

// Advance only this fixture's comment cooldown; production rules remain active.
async function expireCommentCooldown(bubbleId) {
  const { ObjectId } = require('../../backend/node_modules/mongoose').Types;
  await withIsolatedDatabase(db => db.collection('bubbles').updateOne(
    { _id: new ObjectId(bubbleId) }, { $unset: { lastCommentAtByAuthor: '' } },
  ));
}

async function seedProfileFixture(userId, fields) {
  const { ObjectId } = require('../../backend/node_modules/mongoose').Types;
  const allowed = ['totalBubblesCreated', 'totalSoprosGiven', 'timesLeaked', 'maxBubbleLifeMinutes', 'coverUrl', 'avatarUrl', 'bio', 'commonThemes'];
  if (!ObjectId.isValid(userId) || Object.keys(fields).some(key => !allowed.includes(key))) throw new Error('Fixture inválida.');
  const result = await withIsolatedDatabase(db => db.collection('users').updateOne({ _id: new ObjectId(userId) }, { $set: fields }));
  if (result.matchedCount !== 1) throw new Error('Conta de teste não encontrada.');
  return result;
}

async function expireProfileFixtureBubble(bubbleId, at = new Date(Date.now() - 1000)) {
  const { ObjectId } = require('../../backend/node_modules/mongoose').Types;
  return withIsolatedDatabase(db => db.collection('bubbles').updateOne({ _id: new ObjectId(bubbleId) },
    { $set: { expiresAt: at } }));
}

// Simula um registro anterior à retirada da criação anônima, apenas no banco temporário.
async function markLegacyAnonymousFixture(bubbleId) {
  const { ObjectId } = require('../../backend/node_modules/mongoose').Types;
  if (!ObjectId.isValid(bubbleId)) throw new Error('Bolha de teste inválida.');
  const result = await withIsolatedDatabase(db => db.collection('bubbles').updateOne(
    { _id: new ObjectId(bubbleId) }, { $set: { isAnonymous: true } }
  ));
  if (result.matchedCount !== 1) throw new Error('Bolha de teste não encontrada.');
}

async function grantNoteModerationFixture(userId, role = 'moderator', allowed = true) {
  const { ObjectId } = require('../../backend/node_modules/mongoose').Types;
  if (!ObjectId.isValid(userId) || !['moderator', 'admin'].includes(role)) throw new Error('Fixture inválida.');
  const result = await withIsolatedDatabase(db => db.collection('users').updateOne(
    { _id: new ObjectId(userId) }, { $set: { role, recadosModerationAllowed: allowed === true } }
  ));
  if (result.matchedCount !== 1) throw new Error('Conta de teste não encontrada.');
}

async function noteAuditCountFixture(reportId) {
  const { ObjectId } = require('../../backend/node_modules/mongoose').Types;
  if (!ObjectId.isValid(reportId)) throw new Error('Denúncia de teste inválida.');
  return withIsolatedDatabase(db => db.collection('profilenoteaudits').countDocuments({ report: new ObjectId(reportId) }));
}

async function readTestCode(email) {
  return withIsolatedDatabase(async db => {
    const mail = await db.collection('_test_mail').findOne({ _id: email });
    if (!mail) throw new Error('Código de teste não encontrado.');
    return mail.code;
  });
}

async function allowFixtureResend(email) {
  return withIsolatedDatabase(db => db.collection('emailverifications').updateOne(
    { email }, { $set: { resendAfter: new Date(0) } }
  ));
}

async function registerFixture(client, url, options) {
  const headers = { Origin: `http://127.0.0.1:${process.env.BOLHA_E2E_WEB_PORT || 5291}`, ...options.headers };
  const inviteCode = 'fixture-private-invite-code-only';
  const response = await client.post(url, { ...options, headers, data: { ...options.data, inviteCode } });
  if (response.status() !== 202) return response;
  const { email, password } = options.data;
  const code = await readTestCode(email);
  return client.post(url.replace('/auth/register', '/auth/confirm-email'), {
    headers, data: { email, password, code, inviteCode },
  });
}

module.exports = { test, expireCommentCooldown, seedProfileFixture, expireProfileFixtureBubble, markLegacyAnonymousFixture, readTestCode, registerFixture, allowFixtureResend, grantNoteModerationFixture, noteAuditCountFixture };
