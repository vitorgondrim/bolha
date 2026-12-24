const UserBlock = require('../models/UserBlock');
const { activeCycleCondition } = require('./bubbleLifecycle');

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const getBlockedAuthorIds = (userId) => (
  userId ? UserBlock.distinct('blocked', { blocker: userId }) : Promise.resolve([])
);
const buildPublicBubbleQuery = (query, blockedAuthorIds = []) => ({
  $and: [
    query,
    activeCycleCondition(),
    { isHiddenByModeration: { $ne: true } },
    ...(blockedAuthorIds.length ? [{ author: { $nin: blockedAuthorIds } }] : []),
  ],
});

module.exports = { escapeRegex, getBlockedAuthorIds, buildPublicBubbleQuery };
