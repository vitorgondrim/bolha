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

module.exports = { test, expireCommentCooldown };
