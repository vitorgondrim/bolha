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

  it('allows retaining the owner’s legacy themes without allowing new long themes', async () => {
    const legacy = 'Cultura e entretenimento';
    const find = vi.spyOn(User, 'findById').mockReturnValue({
      select: () => ({ lean: vi.fn().mockResolvedValue({ commonThemes: [legacy] }) }),
    });
    const update = vi.spyOn(User, 'findByIdAndUpdate').mockReturnValue({
      select: vi.fn().mockResolvedValue({ _id: 'owner', commonThemes: [legacy, 'Praia', 'Habbo'] }),
    });
    const response = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json: vi.fn() };
    await updateProfile({ user: { _id: 'owner' }, body: { commonThemes: [legacy, 'Praia', 'Habbo'] } }, response, error => { throw error; });
    expect(find).toHaveBeenCalledWith('owner');
    expect(update).toHaveBeenCalledOnce();
    update.mockClear();
    await updateProfile({ user: { _id: 'owner' }, body: { commonThemes: ['Outro tema muito longo', 'Praia', 'Habbo'] } }, response, error => { throw error; });
    expect(response.statusCode).toBe(400);
    expect(update).not.toHaveBeenCalled();
  });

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
      authProvider: 'google',
      usernameChangeUsed: false,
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
    expect(response.json.mock.calls[0][0].user.canChangeUsername).toBe(true);

    const legacyUser = { _id: 'legacy-id', username: 'legacy', lastSoproReset: new Date() };
    findUser.mockReturnValue({ select: vi.fn().mockResolvedValue(legacyUser) });
    findBubbles.mockReturnValue(bubblesQuery);
    const legacyResponse = { json: vi.fn() };
    await require('../../src/controllers/userController').getOwnProfile(
      { user: { _id: 'legacy-id' } }, legacyResponse, (error) => { throw error; }
    );
    expect(legacyResponse.json.mock.calls[0][0].user.commonThemes).toBeUndefined();
    expect(legacyResponse.json.mock.calls[0][0].user.canChangeUsername).toBe(false);
  });
});

describe('one-time Google username change', () => {
  afterEach(() => vi.restoreAllMocks());

  const makeResponse = () => ({
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  });

  it('updates a Google-created account atomically and consumes its one change', async () => {
    const savedUser = { _id: 'google-user', username: 'new_nick', bio: 'Olá', authProvider: 'google', usernameChangeUsed: true };
    const findOneAndUpdate = vi.spyOn(User, 'findOneAndUpdate').mockReturnValue({ select: vi.fn().mockResolvedValue(savedUser) });
    const response = makeResponse();

    await updateProfile({
      user: { _id: 'google-user', username: 'old_nick' },
      body: { username: 'new_nick', bio: 'Olá' },
    }, response, (error) => { throw error; });

    expect(findOneAndUpdate).toHaveBeenCalledWith(
      { _id: 'google-user', authProvider: 'google', usernameChangeUsed: { $ne: true } },
      { $set: { bio: 'Olá', username: 'new_nick', usernameChangeUsed: true } },
      { returnDocument: 'after', runValidators: true }
    );
    expect(response.body.user.username).toBe('new_nick');
    expect(response.body.user.canChangeUsername).toBe(false);
    expect(response.body.user.usernameChangeUsed).toBeUndefined();
  });

  it('allows only one of two concurrent change requests to consume the permission', async () => {
    let used = false;
    let currentUsername = 'google_old';
    vi.spyOn(User, 'findOneAndUpdate').mockImplementation((filter, update) => ({
      select: vi.fn().mockImplementation(async () => {
        if (filter.authProvider !== 'google' || used || filter.usernameChangeUsed.$ne !== true) return null;
        used = true;
        currentUsername = update.$set.username;
        return { _id: 'google-user', username: currentUsername, authProvider: 'google', usernameChangeUsed: true };
      }),
    }));
    vi.spyOn(User, 'exists').mockResolvedValue(true);
    const requests = ['first_nick', 'second_nick'].map((username) => {
      const response = makeResponse();
      return updateProfile({ user: { _id: 'google-user', username: 'google_old' }, body: { username } }, response, (error) => { throw error; })
        .then(() => response);
    });

    const [first, second] = await Promise.all(requests);
    expect([first.statusCode, second.statusCode].sort()).toEqual([200, 403]);
    expect(used).toBe(true);
    expect(['first_nick', 'second_nick']).toContain(currentUsername);
  });

  it('does not consume the change when the requested username is already taken', async () => {
    const duplicateKey = Object.assign(new Error('private db detail'), { code: 11000, keyPattern: { username: 1 } });
    const findOneAndUpdate = vi.spyOn(User, 'findOneAndUpdate').mockReturnValue({ select: vi.fn().mockRejectedValue(duplicateKey) });
    const response = makeResponse();

    await updateProfile({ user: { _id: 'google-user', username: 'google_old' }, body: { username: 'occupied' } }, response, (error) => { throw error; });

    expect(response.statusCode).toBe(409);
    expect(response.body.message).toMatch(/já está em uso/i);
    expect(findOneAndUpdate).toHaveBeenCalledTimes(1);
  });

  it('denies a local account linked to Google and does not spend the change', async () => {
    const findOneAndUpdate = vi.spyOn(User, 'findOneAndUpdate').mockReturnValue({ select: vi.fn().mockResolvedValue(null) });
    vi.spyOn(User, 'exists').mockResolvedValue(true);
    const response = makeResponse();

    await updateProfile({ user: { _id: 'local-linked-user', username: 'local_nick' }, body: { username: 'new_nick' } }, response, (error) => { throw error; });

    expect(findOneAndUpdate).toHaveBeenCalledWith(
      { _id: 'local-linked-user', authProvider: 'google', usernameChangeUsed: { $ne: true } },
      expect.any(Object),
      expect.any(Object)
    );
    expect(response.statusCode).toBe(403);
  });

  it('does not consume the permission when the submitted username is unchanged', async () => {
    const findOneAndUpdate = vi.spyOn(User, 'findOneAndUpdate');
    const savedUser = { _id: 'google-user', username: 'same_nick', authProvider: 'google', usernameChangeUsed: false };
    const findByIdAndUpdate = vi.spyOn(User, 'findByIdAndUpdate').mockReturnValue({ select: vi.fn().mockResolvedValue(savedUser) });
    const response = makeResponse();

    await updateProfile({ user: { _id: 'google-user', username: 'same_nick' }, body: { username: 'same_nick', bio: 'Bio atualizada' } }, response, (error) => { throw error; });

    expect(findOneAndUpdate).not.toHaveBeenCalled();
    expect(findByIdAndUpdate).toHaveBeenCalledWith(
      'google-user',
      { $set: { bio: 'Bio atualizada' } },
      { returnDocument: 'after', runValidators: true }
    );
    expect(response.statusCode).toBe(200);
  });
});
