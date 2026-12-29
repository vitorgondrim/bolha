const { randomUUID } = require('crypto');
const MediaAsset = require('../models/MediaAsset');
const provider = require('./mediaProvider');
const logger = require('../utils/logger');
const { testNamespace } = require('./realMediaTestScope');

const mediaError = () => Object.assign(new Error('Imagem indisponível ou sem permissão de uso.'), { code: 'MEDIA_NOT_ALLOWED' });

async function uploadOwnedMedia(buffer, owner, purpose) {
  if (!owner || !['avatar', 'cover', 'media'].includes(purpose)) throw mediaError();
  const cloudName = provider.cloudinary.config().cloud_name;
  if (!cloudName) throw new Error('Media namespace unavailable');
  const publicId = `${testNamespace() || 'bolha'}/${purpose}/${randomUUID()}`;
  const result = await provider.upload(buffer, publicId);
  let url;
  try { url = new URL(result.secure_url); } catch { throw new Error('Invalid media provider response'); }
  if (result.public_id !== publicId || typeof result.asset_id !== 'string' || !result.asset_id ||
    !/^[a-z0-9]+$/i.test(result.format || '') || result.resource_type !== 'image' || result.type !== 'upload' ||
    url.protocol !== 'https:' || url.hostname !== 'res.cloudinary.com' ||
    !url.pathname.startsWith(`/${cloudName}/image/upload/`) ||
    !url.pathname.endsWith(`/${publicId}.${result.format}`)) throw new Error('Invalid media provider response');
  await MediaAsset.init();
  return MediaAsset.create({ owner, cloudName, assetId: result.asset_id, publicId, resourceType: 'image',
    deliveryType: 'upload', url: result.secure_url, format: result.format, purpose });
}

function parseUrl(value) {
  try {
    const url = new URL(value);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw mediaError();
    return url;
  } catch { throw mediaError(); }
}

async function resolveMedia({ owner, assetId, url }) {
  if (assetId) {
    const asset = await MediaAsset.findOne({ _id: assetId, owner, state: 'active' });
    if (!asset) throw mediaError();
    return { asset, url: asset.url };
  }
  const parsed = parseUrl(url);
  const asset = await MediaAsset.findOne({ url });
  if (asset) {
    if (String(asset.owner) !== String(owner) || asset.state !== 'active') throw mediaError();
    return { asset, url: asset.url };
  }
  const hostname = parsed.hostname.replace(/\.+$/, '');
  if (hostname === 'cloudinary.com' || hostname.endsWith('.cloudinary.com')) throw mediaError();
  return { asset: null, url };
}

async function claimMedia({ owner, asset, targetType, targetId, field }) {
  if (!asset) return null;
  const token = randomUUID();
  const ref = { token, targetType, targetId, field };
  const claimed = await MediaAsset.findOneAndUpdate({ _id: asset._id, owner, state: 'active',
    $expr: { $lt: [{ $size: '$references' }, 100] } }, { $push: { references: ref } }, { returnDocument: 'after' });
  if (!claimed) throw mediaError();
  return { asset: claimed._id, token };
}

async function cleanupAsset(id) {
  let asset = await MediaAsset.findOneAndUpdate({ _id: id, state: 'active', references: { $size: 0 } },
    { $set: { state: 'deleting' } }, { returnDocument: 'after' });
  if (!asset) asset = await MediaAsset.findOne({ _id: id, state: 'deleting', references: { $size: 0 } });
  if (!asset) return;
  // Referências antigas sem vínculo registrado impedem a exclusão física.
  const User = require('../models/User');
  const Bubble = require('../models/Bubble');
  const [userRef, bubbleRef] = await Promise.all([
    User.exists({ $or: [{ avatarUrl: asset.url }, { coverUrl: asset.url }] }),
    Bubble.exists({ mediaUrl: asset.url }),
  ]);
  if (userRef || bubbleRef) {
    await MediaAsset.updateOne({ _id: id, state: 'deleting' }, { $set: { state: 'retained' } });
    return;
  }
  try {
    await provider.destroy(asset.assetId, asset.cloudName);
    await MediaAsset.updateOne({ _id: id, state: 'deleting' }, { $set: { state: 'deleted' } });
  } catch {
    // Mantém o estado para uma nova tentativa. Nunca registra URLs ou respostas do provedor.
    logger.warn('Falha na limpeza de mídia registrada.', { category: 'media_cleanup' });
  }
}

async function releaseMedia({ owner, binding, targetType, targetId, field }) {
  if (!binding?.asset || !binding?.token) return;
  const ref = { token: binding.token, targetType, targetId, field };
  const result = await MediaAsset.updateOne({ _id: binding.asset, owner, state: 'active',
    references: { $elemMatch: ref } }, { $pull: { references: ref } });
  if (result.modifiedCount) await cleanupAsset(binding.asset);
}

async function retryPendingMediaCleanup() {
  const pending = await MediaAsset.find({ state: 'deleting' }).select('_id').limit(100).lean();
  for (const asset of pending) await cleanupAsset(asset._id);
}

module.exports = { uploadOwnedMedia, resolveMedia, claimMedia, releaseMedia, cleanupAsset, retryPendingMediaCleanup, mediaError };
