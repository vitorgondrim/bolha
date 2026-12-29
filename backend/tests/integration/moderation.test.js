const mongoose = require('mongoose');
const {
  startMemoryServer,
  stopMemoryServer,
  clearDatabase,
  createApp,
  createTestUser,
} = require('../setup');
const Bubble = require('../../src/models/Bubble');
const Follow = require('../../src/models/Follow');
const { ContentReport } = require('../../src/models/ContentReport');
const UserBlock = require('../../src/models/UserBlock');
const { createTestBubbleRouter } = require('../helpers/testRouter');
const userRoutes = require('../../src/routes/userRoutes');
const moderationRoutes = require('../../src/routes/moderationRoutes');

describe('Content reports and feed hiding', () => {
  let app;
  let request;

  beforeAll(async () => {
    await startMemoryServer();
    app = createApp();
    app.use('/api/bubbles', createTestBubbleRouter());
    app.use('/api/users', userRoutes);
    app.use('/api/moderation', moderationRoutes);
    request = require('supertest');
  });

  afterAll(async () => {
    await stopMemoryServer();
  });

  afterEach(async () => {
    await clearDatabase();
  });

  it('creates private reports for bubbles and comments and prevents duplicate reports', async () => {
    const reporter = await createTestUser({ username: 'reporter_user' });
    const author = await createTestUser({ username: 'reported_author' });
    const bubble = await Bubble.create({
      title: 'Reported thought',
      content: 'A reportable bubble.',
      author: author.user._id,
      comments: [{ author: author.user._id, text: 'A reportable comment.' }],
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    });
    const commentId = bubble.comments[0]._id.toString();
    const reportBubble = () => request(app)
      .post(`/api/bubbles/${bubble._id}/reports`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .send({ reason: 'spam' });

    const bubbleResponse = await reportBubble();
    expect(bubbleResponse.status).toBe(201);
    expect(bubbleResponse.body).not.toHaveProperty('reporter');
    expect((await reportBubble()).status).toBe(409);

    const commentResponse = await request(app)
      .post(`/api/bubbles/${bubble._id}/reports`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .send({
        targetType: 'comment',
        targetId: commentId,
        reason: 'harassment',
        details: 'Please review this comment.',
      });

    expect(commentResponse.status).toBe(201);
    const reports = await ContentReport.find().sort({ targetType: 1 }).lean();
    expect(reports).toHaveLength(2);
    expect(reports.find((report) => report.targetType === 'comment')).toMatchObject({
      targetId: new mongoose.Types.ObjectId(commentId),
      targetContent: 'A reportable comment.',
      reason: 'harassment',
    });
  });

  it('validates comment targets and only exposes the review queue to admins', async () => {
    const reporter = await createTestUser({ username: 'queue_reporter' });
    const admin = await createTestUser({ username: 'queue_admin', role: 'admin' });
    const author = await createTestUser({ username: 'queue_author' });
    const bubble = await Bubble.create({
      title: 'Queue thought',
      content: 'A thought for review.',
      author: author.user._id,
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    });
    const reportRequest = (token, targetId) => request(app)
      .post(`/api/bubbles/${bubble._id}/reports`)
      .set('Authorization', `Bearer ${token}`)
      .send({ targetType: 'comment', targetId, reason: 'other' });

    expect((await reportRequest(reporter.token, 'invalid-id')).status).toBe(422);
    expect((await reportRequest(reporter.token, new mongoose.Types.ObjectId().toString())).status).toBe(404);
    await request(app)
      .post(`/api/bubbles/${bubble._id}/reports`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .send({ reason: 'other' });

    expect((await request(app)
      .get('/api/moderation/reports')
      .set('Authorization', `Bearer ${reporter.token}`)).status).toBe(403);

    const queueResponse = await request(app)
      .get('/api/moderation/reports')
      .set('Authorization', `Bearer ${admin.token}`);
    expect(queueResponse.status).toBe(200);
    expect(queueResponse.body.reports).toHaveLength(1);
    expect(queueResponse.body.reports[0].reporter.username).toBe(reporter.user.username);

    const reportId = queueResponse.body.reports[0]._id;
    const reviewResponse = await request(app)
      .patch(`/api/moderation/reports/${reportId}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ status: 'resolved', reviewNote: 'Reviewed by the moderation team.' });
    expect(reviewResponse.status).toBe(200);
    expect(reviewResponse.body.report.status).toBe('resolved');
    const saved = await ContentReport.findById(reportId).lean();
    expect(saved.reviewedBy.toString()).toBe(admin.user._id.toString());
    expect(reviewResponse.body.report).not.toHaveProperty('targetContent');
  });

  it('hides and restores reported bubbles without deleting them', async () => {
    const reporter = await createTestUser({ username: 'hide_reporter' });
    const author = await createTestUser({ username: 'hide_author' });
    const admin = await createTestUser({ username: 'hide_admin', role: 'admin' });
    const bubble = await Bubble.create({
      title: 'Moderated thought',
      content: 'This content can be restored.',
      author: author.user._id,
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    });
    await request(app)
      .post(`/api/bubbles/${bubble._id}/reports`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .send({ reason: 'spam' });
    const report = await ContentReport.findOne({ bubble: bubble._id });

    const hideResponse = await request(app)
      .patch(`/api/moderation/reports/${report._id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ status: 'resolved', action: 'hide' });
    expect(hideResponse.status).toBe(200);
    expect((await Bubble.findById(bubble._id)).isHiddenByModeration).toBe(true);
    expect((await request(app).get('/api/bubbles')).body.bubbles).toHaveLength(0);
    expect((await request(app).get(`/api/bubbles/${bubble._id}`).set('Authorization', `Bearer ${reporter.token}`)).status).toBe(404);
    await request(app).get(`/api/bubbles/${bubble._id}`).expect(401);
    await request(app).get(`/api/bubbles/user/${author.user._id}`).expect(401);
    const publicProfile = await request(app).get(`/api/users/${author.user.username}`).expect(200);
    expect(publicProfile.body.activeBubbles).toHaveLength(0);
    expect(publicProfile.body.user).not.toHaveProperty('email');
    expect((await request(app)
      .get(`/api/bubbles/user/${author.user._id}`)
      .set('Authorization', `Bearer ${reporter.token}`)).body.bubbles).toHaveLength(0);
    expect((await request(app)
      .get(`/api/users/${author.user.username}`).set('Authorization', `Bearer ${reporter.token}`)).body.activeBubbles).toHaveLength(0);
    expect((await request(app)
      .patch(`/api/bubbles/${bubble._id}/like`)
      .set('Authorization', `Bearer ${reporter.token}`)).status).toBe(404);
    expect((await request(app)
      .get(`/api/bubbles/${bubble._id}`)
      .set('Authorization', `Bearer ${author.token}`)).status).toBe(200);
    expect((await request(app)
      .get(`/api/bubbles/user/${author.user._id}`)
      .set('Authorization', `Bearer ${author.token}`)).body.bubbles).toHaveLength(1);

    const restoreResponse = await request(app)
      .patch(`/api/moderation/reports/${report._id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ status: 'resolved', action: 'restore' });
    expect(restoreResponse.status).toBe(200);
    expect((await Bubble.findById(bubble._id)).isHiddenByModeration).toBe(false);
    expect((await request(app).get(`/api/bubbles/${bubble._id}`).set('Authorization', `Bearer ${reporter.token}`)).status).toBe(200);
  });

  it('hides comments from public pages and restores their visible count', async () => {
    const reporter = await createTestUser({ username: 'comment_reporter' });
    const author = await createTestUser({ username: 'bubble_author' });
    const commentAuthor = await createTestUser({ username: 'comment_author' });
    const admin = await createTestUser({ username: 'comment_admin', role: 'admin' });
    const bubble = await Bubble.create({
      title: 'Comment moderation',
      content: 'The bubble remains public.',
      author: author.user._id,
      comments: [{ author: commentAuthor.user._id, text: 'A moderated comment.' }],
      commentsCount: 1,
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    });
    const commentId = bubble.comments[0]._id.toString();
    await request(app)
      .post(`/api/bubbles/${bubble._id}/reports`)
      .set('Authorization', `Bearer ${reporter.token}`)
      .send({ targetType: 'comment', targetId: commentId, reason: 'harassment' });
    const report = await ContentReport.findOne({ targetType: 'comment', targetId: commentId });

    const hideResponse = await request(app)
      .patch(`/api/moderation/reports/${report._id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ status: 'resolved', action: 'hide' });
    expect(hideResponse.status).toBe(200);
    const repeatedHideResponse = await request(app)
      .patch(`/api/moderation/reports/${report._id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ status: 'resolved', action: 'hide' });
    expect(repeatedHideResponse.status).toBe(200);
    expect((await Bubble.findById(bubble._id)).hiddenCommentsCount).toBe(1);
    await request(app).get(`/api/bubbles/${bubble._id}`).expect(401);
    await request(app).get(`/api/bubbles/${bubble._id}/comments`).expect(401);
    const publicDetail = await request(app).get(`/api/bubbles/${bubble._id}`).set('Authorization', `Bearer ${reporter.token}`);
    expect(publicDetail.body.bubble.comments).toHaveLength(0);
    expect(publicDetail.body.bubble.commentsCount).toBe(0);
    const publicProfile = await request(app).get(`/api/users/${author.user.username}`)
      .set('Authorization', `Bearer ${reporter.token}`);
    expect(publicProfile.body.activeBubbles[0].commentsCount).toBe(0);
    expect(publicProfile.body.activeBubbles[0]).not.toHaveProperty('hiddenCommentsCount');
    expect((await request(app)
      .get(`/api/bubbles/${bubble._id}`)
      .set('Authorization', `Bearer ${commentAuthor.token}`)).body.bubble.comments).toHaveLength(1);
    expect((await request(app)
      .get(`/api/bubbles/${bubble._id}`)
      .set('Authorization', `Bearer ${admin.token}`)).body.bubble.comments).toHaveLength(1);

    const restoreResponse = await request(app)
      .patch(`/api/moderation/reports/${report._id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ status: 'resolved', action: 'restore' });
    expect(restoreResponse.status).toBe(200);
    const repeatedRestoreResponse = await request(app)
      .patch(`/api/moderation/reports/${report._id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ status: 'resolved', action: 'restore' });
    expect(repeatedRestoreResponse.status).toBe(200);
    expect((await Bubble.findById(bubble._id)).hiddenCommentsCount).toBe(0);
    const restoredDetail = await request(app).get(`/api/bubbles/${bubble._id}`).set('Authorization', `Bearer ${reporter.token}`);
    expect(restoredDetail.body.bubble.comments).toHaveLength(1);
    expect(restoredDetail.body.bubble.commentsCount).toBe(1);
  });

  it('hides a muted author from the viewer feeds and restores them after unmuting', async () => {
    const viewer = await createTestUser({ username: 'feed_viewer' });
    const hiddenAuthor = await createTestUser({ username: 'muted_author' });
    const visibleAuthor = await createTestUser({ username: 'visible_author' });
    const hiddenBubble = await Bubble.create({
      title: 'Hidden from feed',
      content: 'This remains visible on the public profile.',
      author: hiddenAuthor.user._id,
      hasLeaked: true,
    });
    const visibleBubble = await Bubble.create({
      title: 'Visible in feed',
      content: 'This is not muted.',
      author: visibleAuthor.user._id,
      hasLeaked: true,
    });
    await Follow.create([
      { follower: viewer.user._id, following: hiddenAuthor.user._id },
      { follower: viewer.user._id, following: visibleAuthor.user._id },
    ]);

    const blockResponse = await request(app)
      .post(`/api/users/block/${hiddenAuthor.user._id}`)
      .set('Authorization', `Bearer ${viewer.token}`);
    expect(blockResponse.status).toBe(200);
    expect(blockResponse.body.isBlocked).toBe(true);

    const feedResponse = await request(app)
      .get('/api/bubbles')
      .set('Authorization', `Bearer ${viewer.token}`);
    expect(feedResponse.body.bubbles.map((bubble) => String(bubble._id))).toContain(String(visibleBubble._id));
    expect(feedResponse.body.bubbles.map((bubble) => String(bubble._id))).not.toContain(String(hiddenBubble._id));
    const followingFeed = await request(app)
      .get('/api/bubbles/following')
      .set('Authorization', `Bearer ${viewer.token}`);
    expect(followingFeed.body.bubbles.map((bubble) => String(bubble._id))).toEqual([String(visibleBubble._id)]);
    const leakedFeed = await request(app)
      .get('/api/bubbles/leaked')
      .set('Authorization', `Bearer ${viewer.token}`);
    expect(leakedFeed.body.leaks.map((bubble) => String(bubble._id))).not.toContain(String(hiddenBubble._id));

    const profileResponse = await request(app)
      .get(`/api/users/${hiddenAuthor.user.username}`)
      .set('Authorization', `Bearer ${viewer.token}`);
    expect(profileResponse.body.user.isBlocked).toBe(true);
    expect(profileResponse.body.activeBubbles.map((bubble) => String(bubble._id))).toContain(String(hiddenBubble._id));
    expect(await UserBlock.countDocuments({ blocker: viewer.user._id, blocked: hiddenAuthor.user._id })).toBe(1);

    const unblockResponse = await request(app)
      .delete(`/api/users/block/${hiddenAuthor.user._id}`)
      .set('Authorization', `Bearer ${viewer.token}`);
    expect(unblockResponse.status).toBe(200);
    expect(unblockResponse.body.isBlocked).toBe(false);
    expect(await UserBlock.countDocuments()).toBe(0);

    const restoredFeed = await request(app)
      .get('/api/bubbles')
      .set('Authorization', `Bearer ${viewer.token}`);
    expect(restoredFeed.body.bubbles.map((bubble) => String(bubble._id))).toContain(String(hiddenBubble._id));
  });
});
