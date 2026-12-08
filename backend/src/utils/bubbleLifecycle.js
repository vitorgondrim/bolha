const MAX_REMAINING_LIFETIME_MS = 48 * 60 * 60 * 1000;

const activeCycleCondition = (now = new Date()) => ({
  expiresAt: { $gt: now },
  diedAt: null,
});

const withActiveCycle = (query, now = new Date()) => ({
  $and: [query, activeCycleCondition(now)],
});

module.exports = {
  MAX_REMAINING_LIFETIME_MS,
  activeCycleCondition,
  withActiveCycle,
};
