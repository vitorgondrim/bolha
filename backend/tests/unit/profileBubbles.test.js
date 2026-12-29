const Bubble = require('../../src/models/Bubble');
const BubbleArchive = require('../../src/models/BubbleArchive');
const bubbleController = require('../../src/controllers/bubbleController');

const runProfileRequest = async ({ ownerId, viewerId, expiredCount, activeBubbles = [] }) => {
  const query = {
    populate: vi.fn().mockReturnThis(),
    select: vi.fn().mockReturnThis(),
    sort: vi.fn().mockReturnThis(),
    skip: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    lean: vi.fn().mockResolvedValue(activeBubbles),
  };
  vi.spyOn(Bubble, 'find').mockReturnValue(query);
  vi.spyOn(BubbleArchive, 'aggregate').mockResolvedValue([]);
  vi.spyOn(Bubble, 'countDocuments').mockImplementation(async (filter) => (
    filter.expiresAt?.$lte ? expiredCount : activeBubbles.length
  ));

  const req = {
    params: { userId: ownerId },
    query: {},
    user: viewerId ? { _id: viewerId } : undefined,
  };
  const res = { json: vi.fn() };
  const next = vi.fn();
  await bubbleController.getUserBubbles(req, res, next);

  expect(next).not.toHaveBeenCalled();
  return { body: res.json.mock.calls[0][0], countFilters: Bubble.countDocuments.mock.calls.map(([filter]) => filter) };
};

describe('profile bubble expiration counts', () => {
  afterEach(() => vi.restoreAllMocks());

  it.each([
    ['own profile with several expired bubbles', '111111111111111111111111', '111111111111111111111111', 7],
    ['another profile with one expired bubble', '222222222222222222222222', '333333333333333333333333', 1],
    ['another profile with no expired bubbles', '444444444444444444444444', '333333333333333333333333', 0],
  ])('%s', async (_label, ownerId, viewerId, expiredCount) => {
    const activeBubbles = [{ _id: 'living', title: 'Living bubble', expiresAt: new Date(Date.now() + 60_000) }];
    const { body, countFilters } = await runProfileRequest({ ownerId, viewerId, expiredCount, activeBubbles });
    const expiredFilter = countFilters.find((filter) => filter.expiresAt?.$lte);

    expect(body.expiredCount).toBe(expiredCount);
    expect(body.bubbles).toEqual(activeBubbles);
    expect(expiredFilter.author).toBe(ownerId);
    expect(expiredFilter.isAnonymous).toEqual({ $ne: true });
    if (viewerId === ownerId) {
      expect(expiredFilter.isHiddenByModeration).toBeUndefined();
    } else {
      expect(expiredFilter.isHiddenByModeration).toEqual({ $ne: true });
    }
  });
});
