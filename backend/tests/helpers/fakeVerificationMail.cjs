// Loaded only by runLocalE2E. Never mounted as an HTTP endpoint.
const mongoose = require('mongoose');
const mail = require('../../src/services/verificationEmail');

mail.sendVerificationEmail = async (email, code) => {
  const uri = new URL(process.env.MONGO_URI || 'invalid:');
  if (process.env.NODE_ENV !== 'test' || process.env.BOLHA_LOCAL_E2E !== '1' ||
    !process.env.BOLHA_E2E_INSTANCE || uri.protocol !== 'mongodb:' ||
    !['localhost', '127.0.0.1'].includes(uri.hostname) || uri.pathname !== '/bolha_test' ||
    mongoose.connection.name !== 'bolha_test' || !['localhost', '127.0.0.1'].includes(mongoose.connection.host)) {
    throw new Error('A entrega simulada exige o banco temporário local.');
  }
  const db = mongoose.connection.db;
  if (!await db.collection('_e2e_instance').findOne({ _id: process.env.BOLHA_E2E_INSTANCE })) {
    throw new Error('Instância de teste não confirmada.');
  }
  await db.collection('_test_mail').updateOne({ _id: email }, { $set: { code } }, { upsert: true });
};
