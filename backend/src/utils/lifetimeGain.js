const { MAX_REMAINING_LIFETIME_MS } = require('./bubbleLifecycle');

// O estado anterior vem da mesma operação atômica que aplicou a alteração.
const confirmedLifetimeGain = (previousExpiry, now, requestedMs) => {
  const previous = new Date(previousExpiry).getTime();
  const start = new Date(now).getTime();
  if (![previous, start, requestedMs].every(Number.isFinite) || requestedMs <= 0) return 0;
  const next = Math.min(start + MAX_REMAINING_LIFETIME_MS, Math.max(start, previous + requestedMs));
  return Math.max(0, Math.floor(next) - previous);
};

module.exports = { confirmedLifetimeGain };
