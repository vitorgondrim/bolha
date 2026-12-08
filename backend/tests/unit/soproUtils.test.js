const User = require('../../src/models/User');
const { resetDailySoprosIfNeeded } = require('../../src/utils/soproUtils');

describe('resetDailySoprosIfNeeded', () => {
  const now = new Date('2026-12-02T01:00:00.000Z');

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('does not write when the last reset is today in UTC', async () => {
    const update = vi.spyOn(User, 'updateOne');
    const user = {
      _id: 'user-id',
      dailySoprosUsed: 2,
      lastSoproReset: new Date('2026-12-02T00:30:00.000Z'),
    };

    await resetDailySoprosIfNeeded(user);

    expect(update).not.toHaveBeenCalled();
    expect(user.dailySoprosUsed).toBe(2);
  });

  it('resets with a conditional database update at a new UTC day', async () => {
    const update = vi.spyOn(User, 'updateOne').mockResolvedValue({ modifiedCount: 1 });
    const previousReset = new Date('2026-12-01T23:59:00.000Z');
    const user = {
      _id: 'user-id',
      dailySoprosUsed: 3,
      lastSoproReset: previousReset,
    };

    await resetDailySoprosIfNeeded(user);

    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        _id: 'user-id',
        $or: expect.arrayContaining([{ lastSoproReset: previousReset }]),
      }),
      { $set: { dailySoprosUsed: 0, lastSoproReset: now } }
    );
    expect(user.dailySoprosUsed).toBe(0);
    expect(user.lastSoproReset).toEqual(now);
  });

  it('reloads the current counter if another request already performed the reset', async () => {
    vi.spyOn(User, 'updateOne').mockResolvedValue({ modifiedCount: 0 });
    const query = {
      select: vi.fn().mockReturnThis(),
      lean: vi.fn().mockResolvedValue({
        dailySoprosUsed: 1,
        lastSoproReset: now,
      }),
    };
    vi.spyOn(User, 'findById').mockReturnValue(query);
    const user = {
      _id: 'user-id',
      dailySoprosUsed: 3,
      lastSoproReset: new Date('2026-12-01T23:59:00.000Z'),
    };

    await resetDailySoprosIfNeeded(user);

    expect(user.dailySoprosUsed).toBe(1);
    expect(user.lastSoproReset).toEqual(now);
  });
});
