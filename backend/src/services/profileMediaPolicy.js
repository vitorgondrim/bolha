const User = require('../models/User');
const { getVerificationTypes } = require('./verificationService');

const GIF_SIGNATURES = ['GIF87a', 'GIF89a'];

const isGifProfileImageFile = (file) => {
  if (!file) return false;
  const extension = String(file.originalname || '').split('.').pop()?.toLowerCase();
  const hasGifSignature = Buffer.isBuffer(file.buffer)
    && GIF_SIGNATURES.includes(file.buffer.subarray(0, 6).toString('ascii'));

  return file.mimetype === 'image/gif' || extension === 'gif' || hasGifSignature;
};

const isGifProfileImageUrl = (value) => {
  const rawUrl = String(value || '').trim();
  if (!rawUrl) return false;

  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`);
    const path = decodeURIComponent(url.pathname);
    return /\.gif$/i.test(path)
      || /(?:^|\/)f_gif(?:[,/]|$)/i.test(path)
      || url.searchParams.get('format')?.toLowerCase() === 'gif'
      || url.searchParams.get('fm')?.toLowerCase() === 'gif';
  } catch {
    return /\.gif(?:[?#]|$)/i.test(rawUrl);
  }
};

const hasActiveProfileVerification = async (userId) => {
  const user = await User.findById(userId)
    .select('verifiedTypes purchasedVerificationExpiresAt followersCount timesLeaked')
    .lean();

  return getVerificationTypes(user).length > 0;
};

module.exports = {
  isGifProfileImageFile,
  isGifProfileImageUrl,
  hasActiveProfileVerification,
};
