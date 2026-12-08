const { resolveLegacyVitality } = require('../../scripts/migrateBubbleSchema');

describe('legacy bubble vitality migration', () => {
  const now = new Date('2026-01-01T00:00:00.000Z').getTime();

  it('derives oxygen from the saved expiry and existing decay settings', () => {
    const vitality = resolveLegacyVitality({
      expiresAt: new Date(now + 6 * 60 * 60 * 1000),
      maxOxygen: 100,
      oxygenDecayRate: 10,
    }, now);

    expect(vitality).toEqual({ maxOxygen: 100, oxygenDecayRate: 10, oxygenLevel: 60 });
  });

  it('sets expired bubbles to zero oxygen', () => {
    expect(resolveLegacyVitality({ expiresAt: new Date(now - 1000) }, now).oxygenLevel).toBe(0);
  });

  it('uses the previous 24-hour lifetime when a legacy record has no expiry', () => {
    const vitality = resolveLegacyVitality({
      createdAt: new Date(now - 3 * 60 * 60 * 1000),
    }, now);

    expect(vitality.oxygenLevel).toBeCloseTo(87.5007, 3);
  });
});
