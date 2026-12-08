const mongoose = require('mongoose');
const {
  startMemoryServer,
  stopMemoryServer,
  clearDatabase,
  createApp,
  createTestUser,
} = require('../setup');
const User = require('../../src/models/User');
const Follow = require('../../src/models/Follow');
const userRoutes = require('../../src/routes/userRoutes');

describe('User follow relationships', () => {
  let app;

  beforeAll(async () => {
    await startMemoryServer();
    app = createApp();
    app.use('/api/users', userRoutes);
  });

  afterAll(async () => {
    await stopMemoryServer();
  });

  afterEach(async () => {
    await clearDatabase();
  });

  it('creates and removes a follow while keeping both counters in sync', async () => {
    const follower = await createTestUser({ username: 'follow_author' });
    const target = await createTestUser({ username: 'follow_target' });

    const followResponse = await require('supertest')(app)
      .post(`/api/users/follow/${target.user._id}`)
      .set('Authorization', `Bearer ${follower.token}`);

    expect(followResponse.status).toBe(200);
    expect(followResponse.body).toMatchObject({ success: true, isFollowing: true, followerCount: 1 });
    expect(await Follow.countDocuments({ follower: follower.user._id, following: target.user._id })).toBe(1);
    expect((await User.findById(follower.user._id)).followingCount).toBe(1);

    const unfollowResponse = await require('supertest')(app)
      .post(`/api/users/follow/${target.user._id}`)
      .set('Authorization', `Bearer ${follower.token}`);

    expect(unfollowResponse.status).toBe(200);
    expect(unfollowResponse.body).toMatchObject({ success: true, isFollowing: false, followerCount: 0 });
    expect(await Follow.countDocuments({ follower: follower.user._id, following: target.user._id })).toBe(0);
    expect((await User.findById(follower.user._id)).followingCount).toBe(0);
    expect((await User.findById(target.user._id)).followersCount).toBe(0);
  });

  it('rejects invalid, missing, and self-follow targets', async () => {
    const follower = await createTestUser({ username: 'follow_validation' });
    const request = require('supertest')(app);
    const sendFollow = (targetId) => request
      .post(`/api/users/follow/${targetId}`)
      .set('Authorization', `Bearer ${follower.token}`);

    expect((await sendFollow('invalid-id')).status).toBe(400);
    expect((await sendFollow(new mongoose.Types.ObjectId().toString())).status).toBe(404);
    expect((await sendFollow(follower.user._id.toString())).status).toBe(400);
    expect(await Follow.countDocuments()).toBe(0);
  });
});
