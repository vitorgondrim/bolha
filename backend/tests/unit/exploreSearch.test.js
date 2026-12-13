const { searchPublicUsers } = require('../../src/controllers/userController');
const { getAllBubbles } = require('../../src/controllers/bubbleController');
const User = require('../../src/models/User');
const UserBlock = require('../../src/models/UserBlock');
const Bubble = require('../../src/models/Bubble');

const makeResponse = () => ({
  statusCode: 200,
  body: null,
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
});

describe('Explore public search controllers', () => {
  afterEach(() => vi.restoreAllMocks());

  it('searches usernames with escaped input and selects only public fields', async () => {
    const users = [{ _id: 'public-id', username: 'cinema_club', avatarUrl: null }];
    const lean = vi.fn().mockResolvedValue(users);
    const limit = vi.fn().mockReturnValue({ lean });
    const sort = vi.fn().mockReturnValue({ limit });
    const select = vi.fn().mockReturnValue({ sort });
    const find = vi.spyOn(User, 'find').mockReturnValue({ select });
    vi.spyOn(UserBlock, 'distinct').mockResolvedValue(['blocked-id']);
    const response = makeResponse();

    await searchPublicUsers({ query: { q: '@cinema.' }, user: { _id: 'viewer-id' } }, response, (error) => { throw error; });

    expect(response.statusCode).toBe(200);
    expect(response.body.users).toEqual(users);
    const query = find.mock.calls[0][0];
    expect(query.username.test('cinema.')).toBe(true);
    expect(query.username.test('cinemax')).toBe(false);
    expect(query._id).toEqual({ $ne: 'viewer-id', $nin: ['blocked-id'] });
    expect(select).toHaveBeenCalledWith('_id username avatarUrl');
  });

  it('does not query the database for an invalid or too short user search', async () => {
    const find = vi.spyOn(User, 'find');
    const response = makeResponse();
    await searchPublicUsers({ query: { q: 'x' } }, response, (error) => { throw error; });
    expect(response.statusCode).toBe(200);
    expect(response.body.users).toEqual([]);
    expect(find).not.toHaveBeenCalled();

    const invalid = makeResponse();
    await searchPublicUsers({ query: {} }, invalid, (error) => { throw error; });
    expect(invalid.statusCode).toBe(400);
    expect(find).not.toHaveBeenCalled();
  });

  it('queries a subject by exact match while requiring live, visible content', async () => {
    const liveBubble = { _id: 'live-id', subject: 'Cinema' };
    const lean = vi.fn().mockResolvedValue([liveBubble]);
    const limit = vi.fn().mockReturnValue({ lean });
    const skip = vi.fn().mockReturnValue({ limit });
    const sort = vi.fn().mockReturnValue({ skip });
    const select = vi.fn().mockReturnValue({ sort });
    const populate = vi.fn().mockReturnValue({ select });
    const find = vi.spyOn(Bubble, 'find').mockReturnValue({ populate });
    vi.spyOn(Bubble, 'countDocuments').mockResolvedValue(1);
    const response = makeResponse();

    await getAllBubbles({ query: { subject: 'Cinema', limit: '30' } }, response, (error) => { throw error; });

    expect(response.statusCode).toBe(200);
    expect(response.body.bubbles).toEqual([liveBubble]);
    const mongoQuery = find.mock.calls[0][0];
    expect(mongoQuery.$and[0].subject.test('cinema')).toBe(true);
    expect(mongoQuery.$and[0].subject.test('Cinema and friends')).toBe(false);
    expect(mongoQuery.$and.some((condition) => condition.diedAt === null)).toBe(true);
    expect(mongoQuery.$and.some((condition) => condition.isHiddenByModeration?.$ne === true)).toBe(true);
  });
});
