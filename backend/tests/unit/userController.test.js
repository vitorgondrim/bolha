const { getPublicProfileById, updateProfile } = require('../../src/controllers/userController');
const User = require('../../src/models/User');
const Bubble = require('../../src/models/Bubble');
const Follow = require('../../src/models/Follow');

describe('getPublicProfileById', () => {
  it('rejects malformed ids before querying MongoDB', async () => {
    const response = {
      statusCode: 200,
      body: null,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(body) {
        this.body = body;
        return this;
      },
    };

    await getPublicProfileById({ params: { id: 'invalid-id' } }, response, (error) => {
      throw error;
    });

    expect(response.statusCode).toBe(400);
    expect(response.body.message).toBe('Identificador de usuario invalido.');
  });
});

describe('updateProfile themes', () => {
  afterEach(() => vi.restoreAllMocks());

  it('persists only the authenticated user’s explicit theme choices', async () => {
    const userId = 'owner-id';
    const savedUser = { _id: userId, username: 'owner', bio: '', commonThemes: ['Praia', 'Música', 'Esportes'] };
    const select = vi.fn().mockResolvedValue(savedUser);
    const update = vi.spyOn(User, 'findByIdAndUpdate').mockReturnValue({ select });
    const followLookup = vi.spyOn(Follow, 'findOne');
    const response = {
      body: null,
      json(body) {
        this.body = body;
        return this;
      },
    };

    await updateProfile({
      user: { _id: userId },
      body: { commonThemes: ['Praia', 'Música', 'Esportes'] },
    }, response, (error) => { throw error; });

    expect(update).toHaveBeenCalledWith(
      userId,
      { $set: { commonThemes: ['Praia', 'Música', 'Esportes'] } },
      { returnDocument: 'after', runValidators: true }
    );
    expect(response.body.user.commonThemes).toEqual(['Praia', 'Música', 'Esportes']);
    expect(followLookup).not.toHaveBeenCalled();
  });

  it('returns saved themes after reloading the owner profile and tolerates legacy profiles', async () => {
    const savedUser = {
      _id: 'owner-id',
      username: 'owner',
      commonThemes: ['Praia', 'Música', 'Esportes'],
      lastSoproReset: new Date(),
    };
    const findUser = vi.spyOn(User, 'findById').mockReturnValue({ select: vi.fn().mockResolvedValue(savedUser) });
    const bubblesQuery = {
      select: vi.fn().mockReturnThis(),
      sort: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      lean: vi.fn().mockResolvedValue([]),
    };
    const findBubbles = vi.spyOn(Bubble, 'find').mockReturnValue(bubblesQuery);
    const response = { json: vi.fn() };

    await require('../../src/controllers/userController').getOwnProfile(
      { user: { _id: 'owner-id' } }, response, (error) => { throw error; }
    );
    expect(response.json.mock.calls[0][0].user.commonThemes).toEqual(savedUser.commonThemes);

    const legacyUser = { _id: 'legacy-id', username: 'legacy', lastSoproReset: new Date() };
    findUser.mockReturnValue({ select: vi.fn().mockResolvedValue(legacyUser) });
    findBubbles.mockReturnValue(bubblesQuery);
    const legacyResponse = { json: vi.fn() };
    await require('../../src/controllers/userController').getOwnProfile(
      { user: { _id: 'legacy-id' } }, legacyResponse, (error) => { throw error; }
    );
    expect(legacyResponse.json.mock.calls[0][0].user.commonThemes).toBeUndefined();
  });
});
