const User = require('../models/User');
const logger = require('../utils/logger');
const { isGifProfileImageUrl, hasActiveProfileVerification } = require('../services/profileMediaPolicy');
const { resolveMedia, claimMedia, releaseMedia } = require('../services/ownedMedia');

async function updateMedia(req, res, next, field, input) {
  try {
    const owner = req.user._id;
    const urlField = field + 'Url';
    const bindingField = field + 'MediaBinding';
    const resolved = await resolveMedia({ owner, ...input });
    if ((resolved.asset?.format?.toLowerCase() === 'gif' || isGifProfileImageUrl(resolved.url)) &&
      !(await hasActiveProfileVerification(owner))) {
      return res.status(403).json({ message: 'GIFs animados no perfil são exclusivos de contas verificadas.', code: 'GIF_REQUIRES_VERIFICATION' });
    }
    const previous = await User.findById(owner).select(`${urlField} +${bindingField}`).lean();
    if (!previous) return res.status(404).json({ message: 'Usuário não encontrado.' });
    const binding = await claimMedia({ owner, asset: resolved.asset, targetType: 'user', targetId: owner, field });
    const updated = await User.findOneAndUpdate({ _id: owner, [urlField]: previous[urlField] ?? null,
      [`${bindingField}.token`]: previous[bindingField]?.token ?? null },
    { $set: { [urlField]: resolved.url, [bindingField]: binding } }, { returnDocument: 'after' });
    if (!updated) {
      await releaseMedia({ owner, binding, targetType: 'user', targetId: owner, field });
      return res.status(409).json({ message: 'O perfil mudou. Tente novamente.' });
    }
    try {
      await releaseMedia({ owner, binding: previous[bindingField], targetType: 'user', targetId: owner, field });
    } catch { logger.warn('Falha ao liberar referência de mídia.', { category: 'media_reference' }); }
    return res.json({ success: true, message: field === 'avatar' ? 'Avatar atualizado com sucesso!' : 'Capa atualizada com sucesso!', [urlField]: resolved.url });
  } catch (error) {
    if (error.code === 'MEDIA_NOT_ALLOWED') return res.status(403).json({ message: error.message });
    return next(error);
  }
}

exports.uploadAvatar = (req, res, next) => req.file?.mediaAssetId
  ? updateMedia(req, res, next, 'avatar', { assetId: req.file.mediaAssetId })
  : res.status(400).json({ message: 'Nenhum arquivo enviado.' });
exports.uploadCover = (req, res, next) => req.file?.mediaAssetId
  ? updateMedia(req, res, next, 'cover', { assetId: req.file.mediaAssetId })
  : res.status(400).json({ message: 'Nenhum arquivo enviado.' });
exports.updateCoverByUrl = (req, res, next) => {
  const url = req.body?.coverUrl;
  if (typeof url !== 'string' || !url.trim()) return res.status(400).json({ message: 'URL da capa é obrigatória.' });
  return updateMedia(req, res, next, 'cover', { url: url.trim() });
};
