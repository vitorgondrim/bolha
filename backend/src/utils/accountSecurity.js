const RefreshSession = require('../models/RefreshSession');

function isVerifiedAccount(user) {
  if (!user?.emailVerifiedAt) return false;
  if (user.authProvider === 'google') return Boolean(user.googleId);
  return user.authProvider === 'local' && !user.googleId;
}

function sessionMatchesAccount(user, token) {
  return isVerifiedAccount(user) && Number.isInteger(token?.av) && token.av === (user.authVersion ?? 0);
}

async function activeSession(user, token) {
  if (!sessionMatchesAccount(user, token) || token.type !== 'access' || typeof token.sid !== 'string') return false;
  return Boolean(await RefreshSession.exists({ user: user._id, sessionId: token.sid,
    revokedAt: null, expiresAt: { $gt: new Date() } }));
}
module.exports = { isVerifiedAccount, sessionMatchesAccount, activeSession };
