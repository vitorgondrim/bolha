const multer = require('multer');
const path = require('path');
const { cloudinary } = require('../services/mediaProvider');
const { uploadOwnedMedia, cleanupAsset } = require('../services/ownedMedia');
const logger = require('../utils/logger');
const { isGifProfileImageFile, hasActiveProfileVerification } = require('../services/profileMediaPolicy');

const fileFilter = (_req, file, cb) => {
  const types = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
  if (types.includes(file.mimetype) && /\.(jpg|jpeg|png|gif|webp)$/i.test(path.extname(file.originalname))) return cb(null, true);
  return cb(new multer.MulterError('LIMIT_UNEXPECTED_FILE', file.fieldname), false);
};
const uploadConfig = multer({ storage: multer.memoryStorage(), fileFilter, limits: { fileSize: 5 * 1024 * 1024, files: 1 } });

const classifyCloudinaryUploadError = (error) => {
  const rawStatus = error?.http_code ?? error?.statusCode ?? error?.status;
  const status = Number.isInteger(Number(rawStatus)) && Number(rawStatus) >= 100 && Number(rawStatus) <= 599 ? Number(rawStatus) : null;
  const code = typeof error?.code === 'string' ? error.code.toUpperCase() : '';
  if (status === 401 || status === 403 || code === 'ENOTAUTHORIZED') return { status, category: 'autenticacao' };
  if (['ETIMEDOUT', 'ESOCKETTIMEDOUT', 'ECONNABORTED'].includes(code) || error?.name === 'TimeoutError') return { status, category: 'timeout' };
  if (['ECONNRESET', 'ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'EHOSTUNREACH', 'ENETUNREACH'].includes(code)) return { status, category: 'rede' };
  if ([413, 420, 429].includes(status)) return { status, category: 'limite' };
  if ([400, 415, 422].includes(status)) return { status, category: 'formato' };
  return { status, category: 'desconhecido' };
};
const respondToCloudinaryUploadFailure = (res, error) => {
  logger.warn('Falha no upload ao Cloudinary', classifyCloudinaryUploadError(error));
  return res.status(502).json({ message: 'Serviço de imagens temporariamente indisponível. Tente novamente em alguns instantes.', code: 'CLOUDINARY_UPLOAD_FAILED' });
};

function handleSingleUpload(field, purpose, requireVerificationForGif = false) {
  const parse = uploadConfig.single(field);
  return (req, res, next) => parse(req, res, async error => {
    if (error instanceof multer.MulterError) {
      if (error.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ message: 'Arquivo grande demais. O limite máximo permitido é 5MB.', code: 'FILE_TOO_LARGE' });
      return res.status(400).json({ message: 'Formato inválido. Envie JPG, JPEG, PNG, GIF ou WEBP.', code: 'INVALID_FILE_TYPE' });
    }
    if (error) return next(error);
    if (!req.file) return next();
    try {
      if (requireVerificationForGif && isGifProfileImageFile(req.file) && !(await hasActiveProfileVerification(req.user._id))) {
        return res.status(403).json({ message: 'GIFs animados no perfil são exclusivos de contas verificadas.', code: 'GIF_REQUIRES_VERIFICATION' });
      }
      const asset = await uploadOwnedMedia(req.file.buffer, req.user._id, purpose);
      req.file.cloudinaryUrl = asset.url;
      req.file.mediaAssetId = asset._id;
      let cleaned = false;
      const cleanup = () => {
        if (cleaned) return;
        cleaned = true;
        cleanupAsset(asset._id).catch(() => logger.warn('Falha na limpeza de upload.', { category: 'media_cleanup' }));
      };
      res.once('finish', cleanup);
      res.once('close', cleanup);
      return next();
    } catch (uploadError) { return respondToCloudinaryUploadFailure(res, uploadError); }
  });
}

module.exports = {
  uploadAvatar: handleSingleUpload('avatar', 'avatar', true),
  uploadCover: handleSingleUpload('cover', 'cover', true),
  uploadBubbleMedia: handleSingleUpload('media', 'media'),
  cloudinary, classifyCloudinaryUploadError, respondToCloudinaryUploadFailure,
};
