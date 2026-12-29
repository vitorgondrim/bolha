const cloudinary = require('cloudinary').v2;
const mediaTest = require('./realMediaTestScope');

cloudinary.config({ cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY, api_secret: process.env.CLOUDINARY_API_SECRET });

function upload(buffer, publicId) {
  const namespace = mediaTest.testNamespace();
  if (process.env.NODE_ENV === 'test' && !namespace) throw new Error('Use the isolated media mock in tests');
  if (namespace) mediaTest.recordAttempt(publicId);
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream({ public_id: publicId, resource_type: 'image',
      type: 'upload', overwrite: false, unique_filename: false }, (error, result) => {
      if (error) return reject(error);
      if (namespace && result?.public_id === publicId && result.asset_id) mediaTest.recordAsset(publicId, result.asset_id);
      resolve(result);
    });
    stream.end(buffer);
  });
}

async function destroy(assetId, cloudName) {
  const namespace = mediaTest.testNamespace();
  if (process.env.NODE_ENV === 'test' && (!namespace || !mediaTest.hasAsset(assetId))) throw new Error('Use the isolated media mock in tests');
  if (!cloudName || cloudinary.config().cloud_name !== cloudName) throw new Error('Media namespace unavailable');
  const result = await cloudinary.api.delete_resources_by_asset_ids([assetId], { invalidate: true });
  const values = Object.values(result?.deleted || {});
  if (!values.length || !values.every(value => ['deleted', 'not_found'].includes(value))) {
    throw new Error('Media deletion not confirmed');
  }
}

module.exports = { cloudinary, upload, destroy };
