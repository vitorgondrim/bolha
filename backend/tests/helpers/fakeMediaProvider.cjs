// Only run inside the disposable E2E server started by runLocalE2E.
const mongoose = require('mongoose');
const provider = require('../../src/services/mediaProvider');

async function assertIsolated() {
  const uri = new URL(process.env.MONGO_URI || 'invalid:');
  if (process.env.NODE_ENV !== 'test' || process.env.BOLHA_LOCAL_E2E !== '1' ||
    !process.env.BOLHA_E2E_INSTANCE || uri.protocol !== 'mongodb:' ||
    !['localhost', '127.0.0.1'].includes(uri.hostname) || uri.pathname !== '/bolha_test' ||
    mongoose.connection.name !== 'bolha_test' || !['localhost', '127.0.0.1'].includes(mongoose.connection.host) ||
    !await mongoose.connection.db.collection('_e2e_instance').findOne({ _id: process.env.BOLHA_E2E_INSTANCE })) {
    throw new Error('O provedor simulado exige o banco temporário local.');
  }
}

provider.cloudinary.config({ cloud_name: 'fixture' });
provider.upload = async (buffer, publicId) => {
  await assertIsolated();
  const format = buffer.subarray(0, 3).toString() === 'GIF' ? 'gif'
    : buffer[0] === 0xff && buffer[1] === 0xd8 ? 'jpg' : 'png';
  return { public_id: publicId, asset_id: 'fixture-' + publicId, resource_type: 'image', type: 'upload', format,
    secure_url: `https://res.cloudinary.com/fixture/image/upload/${publicId}.${format}` };
};
provider.destroy = async assetId => {
  await assertIsolated();
  await mongoose.connection.db.collection('_test_media_deletions').updateOne(
    { _id: assetId }, { $inc: { calls: 1 } }, { upsert: true });
};
