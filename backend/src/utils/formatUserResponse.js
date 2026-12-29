const {
  calculatePopularityScore,
  getVerificationTypes,
  POPULAR_VERIFICATION_THRESHOLD,
} = require('../services/verificationService');

const pick = (source, keys) => Object.fromEntries(keys
  .filter(key => source[key] !== undefined)
  .map(key => [key, source[key]]));

const publicFields = [
  '_id', 'id', 'username', 'displayName', 'avatarUrl', 'coverUrl', 'bio',
  'commonThemes', 'pinnedBadge', 'featuredBadges', 'createdAt',
  'followersCount', 'followingCount', 'totalBubblesCreated',
];
const ownFields = [
  ...publicFields, 'role', 'dailySoprosUsed', 'lastSoproReset', 'soprosPurchased',
  'timesLeaked', 'totalSoprosGiven', 'maxBubbleLifeMinutes',
  'directMessageNoticeAcceptedAt', 'updatedAt',
];
const asObject = doc => typeof doc?.toObject === 'function' ? doc.toObject() : (doc || {});

const formatPublicUserResponse = (doc, publicBubbleCount) => {
  const source = asObject(doc);
  const result = pick(source, publicFields);
  if (result._id) result.id = String(result._id);
  if (publicBubbleCount !== undefined) result.totalBubblesCreated = publicBubbleCount;
  result.bubblesCreated = result.totalBubblesCreated || 0;
  result.followerCount = result.followersCount || 0;
  result.followingCount = result.followingCount || 0;
  result.verificationTypes = getVerificationTypes(source);
  return result;
};

// Only use this projection for the authenticated account itself or authorized staff.
const formatUserResponse = (doc, hasLeakedBubble = false) => {
  const source = asObject(doc);
  const result = pick(source, ownFields);
  if (result._id) result.id = String(result._id);
  return {
    ...result,
    verificationTypes: getVerificationTypes(source),
    popularityScore: calculatePopularityScore(source),
    popularityThreshold: POPULAR_VERIFICATION_THRESHOLD,
    bubblesCreated: result.totalBubblesCreated || 0,
    leaksCount: result.timesLeaked || 0,
    soprosGiven: result.totalSoprosGiven || 0,
    followerCount: result.followersCount || 0,
    followingCount: result.followingCount || 0,
    isNeon: hasLeakedBubble,
  };
};

module.exports = { formatUserResponse, formatPublicUserResponse };
