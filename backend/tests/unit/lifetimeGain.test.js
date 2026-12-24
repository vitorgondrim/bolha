const { confirmedLifetimeGain } = require('../../src/utils/lifetimeGain');
const { MAX_REMAINING_LIFETIME_MS } = require('../../src/utils/bubbleLifecycle');

describe('ganho confirmado de vida', () => {
  const now = new Date('2026-01-01T00:00:00Z');
  const expiry = remaining => new Date(now.getTime() + remaining);
  test('limita o ganho ao espaço disponível no teto', () => {
    expect(confirmedLifetimeGain(expiry(1000), now, 30000)).toBe(30000);
    expect(confirmedLifetimeGain(expiry(MAX_REMAINING_LIFETIME_MS - 7000), now, 30000)).toBe(7000);
    expect(confirmedLifetimeGain(expiry(MAX_REMAINING_LIFETIME_MS), now, 30000)).toBe(0);
  });
  test('não informa ganho sem valor positivo válido', () => {
    expect(confirmedLifetimeGain(expiry(1000), now, 0)).toBe(0);
    expect(confirmedLifetimeGain(null, now, NaN)).toBe(0);
  });
});
