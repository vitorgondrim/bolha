const request = require('supertest');
const {
  startMemoryServer,
  stopMemoryServer,
  clearDatabase,
  createApp,
  createTestUser,
} = require('../setup');
const Bubble = require('../../src/models/Bubble');
const { createTestBubbleRouter } = require('../helpers/testRouter');

let app;

const createBubble = (author, overrides = {}) => Bubble.create({
  title: 'Título privado de teste',
  content: 'Conteúdo privado de teste',
  author,
  expiresAt: new Date(Date.now() - 60_000),
  diedAt: new Date(Date.now() - 60_000),
  ...overrides,
});

describe('Profile bubble history', () => {
  beforeAll(async () => {
    await startMemoryServer();
    app = createApp();
    app.use('/api/bubbles', createTestBubbleRouter());
  });

  afterAll(async () => {
    await stopMemoryServer();
  });

  afterEach(async () => {
    await clearDatabase();
  });

  it('returns total expired counts for own and public profiles without returning expired content', async () => {
    const { user: owner, token: ownerToken } = await createTestUser({ username: 'hist_owner' });
    const { user: oneExpiredUser } = await createTestUser({ username: 'hist_one' });
    const { user: zeroExpiredUser } = await createTestUser({ username: 'hist_zero' });
    const { token: visitorToken } = await createTestUser({ username: 'hist_visitor' });

    await Promise.all([
      createBubble(owner._id, { title: 'Expired public one' }),
      createBubble(owner._id, { title: 'Expired public two' }),
      createBubble(owner._id, { title: 'Expired hidden', isHiddenByModeration: true }),
      createBubble(owner._id, { title: 'Expired anonymous', isAnonymous: true }),
      createBubble(owner._id, {
        title: 'Living bubble',
        expiresAt: new Date(Date.now() + 60_000),
        diedAt: null,
      }),
      createBubble(oneExpiredUser._id, { title: 'One expired bubble' }),
    ]);

    const ownProfile = await request(app)
      .get(`/api/bubbles/user/${owner._id}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    const publicOwnProfile = await request(app)
      .get(`/api/bubbles/user/${owner._id}`)
      .set('Authorization', `Bearer ${visitorToken}`);
    await request(app).get(`/api/bubbles/user/${oneExpiredUser._id}`).expect(401);
    const oneExpiredProfile = await request(app).get(`/api/bubbles/user/${oneExpiredUser._id}`).set('Authorization', `Bearer ${visitorToken}`);
    const zeroExpiredProfile = await request(app).get(`/api/bubbles/user/${zeroExpiredUser._id}`).set('Authorization', `Bearer ${visitorToken}`);

    expect(ownProfile.status).toBe(200);
    expect(ownProfile.body.expiredCount).toBe(3);
    expect(ownProfile.body.bubbles.map(({ title }) => title)).toEqual(['Living bubble']);

    expect(publicOwnProfile.status).toBe(200);
    expect(publicOwnProfile.body.expiredCount).toBe(2);
    expect(oneExpiredProfile.body.expiredCount).toBe(1);
    expect(zeroExpiredProfile.body.expiredCount).toBe(0);

    for (const response of [ownProfile, publicOwnProfile, oneExpiredProfile, zeroExpiredProfile]) {
      expect(JSON.stringify(response.body)).not.toMatch(/Expired public|Expired hidden|Expired anonymous|One expired bubble/);
      expect(response.body.bubbles.every((bubble) => new Date(bubble.expiresAt) > new Date())).toBe(true);
    }
  });
});
