const {
  calculatePopularityScore,
  getVerificationTypes,
  POPULAR_VERIFICATION_THRESHOLD,
} = require('../services/verificationService');

const formatUserResponse = (userDoc, hasLeakedBubble = false) => {
  const userObj = userDoc && typeof userDoc.toObject === 'function'
    ? userDoc.toObject()
    : { ...(userDoc || {}) };

  const result = { ...userObj };
  delete result.password;
  delete result.email;
  delete result.googleId;
  delete result.authProvider;
  delete result.usernameChangeUsed;
  delete result.verificationHistory;
  delete result.verifiedTypes;
  delete result.purchasedVerificationExpiresAt;
  if (!result.id && result._id) {
    result.id = result._id.toString();
  }

  return {
    ...result,
    verificationTypes: getVerificationTypes(userObj),
    popularityScore: calculatePopularityScore(userObj),
    popularityThreshold: POPULAR_VERIFICATION_THRESHOLD,
    bubblesCreated: result.totalBubblesCreated || 0,
    leaksCount: result.timesLeaked || 0,
    soprosGiven: result.totalSoprosGiven || 0,
    followerCount: result.followersCount || 0,
    followingCount: result.followingCount || 0,
    isNeon: hasLeakedBubble,
  };
};

module.exports = { formatUserResponse };
