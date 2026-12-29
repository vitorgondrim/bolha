const MAX_REMAINING_LIFETIME_MS = 48 * 60 * 60 * 1000;

const activeCycleCondition = (now = new Date()) => ({
  expiresAt: { $gt: now },
  diedAt: null,
});

const withActiveCycle = (query, now = new Date()) => ({
  $and: [query, activeCycleCondition(now)],
});

// A escrita usa o relógio do MongoDB no instante da operação, não o horário
// em que o middleware começou a requisição.
const withLiveRead = (query) => ({
  $and: [query, { diedAt: null, $expr: { $gt: ['$expiresAt', '$$NOW'] } }],
});
const withLiveMutation = (query) => ({
  $and: [withLiveRead(query), { purgeStartedAt: null }],
});

module.exports = {
  MAX_REMAINING_LIFETIME_MS,
  activeCycleCondition,
  withActiveCycle,
  withLiveRead,
  withLiveMutation,
};
