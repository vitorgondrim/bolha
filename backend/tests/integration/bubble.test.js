// Credenciais fictícias para o fluxo OAuth simulado nos testes.
process.env.GOOGLE_CLIENT_ID = 'test-client-id';
process.env.GOOGLE_CLIENT_SECRET = 'test-client-secret';
process.env.GOOGLE_CALLBACK_URL = 'http://localhost:5000/api/auth/google/callback';
process.env.FRONTEND_URL = 'http://localhost:5173';

// ============================================================
// BOLHA - INTEGRATION TESTS: Bubble Atomicity & Critical Flows
// Stack: Vitest + Supertest + mongodb-memory-server
// Coverage: Creation validation, Sopro race condition (C3)
// ============================================================

const request = require('supertest');
const mongoose = require('mongoose');
const cookieParser = require('cookie-parser');
const jwt = require('jsonwebtoken');

const {
  startMemoryServer,
  stopMemoryServer,
  clearDatabase,
  createApp,
  createTestUser,
} = require('../setup');
const authController = require('../../src/controllers/authController');
const { protect, optionalAuth } = require('../../src/middlewares/authMiddleware');
const { createTestBubbleRouter } = require('../helpers/testRouter');
const userRoutes = require('../../src/routes/userRoutes');
const Bubble = require('../../src/models/Bubble');
const Follow = require('../../src/models/Follow');
const Notification = require('../../src/models/Notification');
const User = require('../../src/models/User');
const Wallet = require('../../src/models/Wallet');
const RefreshSession = require('../../src/models/RefreshSession');
const { cloudinary } = require('../../src/middlewares/uploadMiddleware');
const {
  OXYGEN,
  checkAndProcessExpiredBubbles,
  handleBubbleDeath,
  injectOxygen,
} = require('../../src/services/bubbleService');
const {
  checkCriticalOxygenWarning,
} = require('../../src/jobs/checkVitality');

// ─── Shared state ────────────────────────────────────────────
let app;
let bubbleId;

// ============================================================
// SUITE: Bubble Critical Flows (Create + Sopro Atomicity)
// ============================================================
describe('Bubble Integration Suite', () => {
  describe('Bubble retention indexes', () => {
    it('should use a non-TTL index for controlled cleanup after death', () => {
      const indexes = Bubble.schema.indexes();
      expect(indexes.some(([keys]) => keys.diedAt === 1 && keys.expiresAt === 1)).toBe(true);
      expect(indexes.some(([, options]) => options.expireAfterSeconds !== undefined)).toBe(false);
    });
  });

  describe('Expired bubble batch processing', () => {
    it('should process every expired bubble when each batch mutates the query results', async () => {
      const { user } = await createTestUser({ username: 'expired_batch_author' });
      const bubbles = await Promise.all(
        Array.from({ length: 5 }, (_, index) => Bubble.create({
          title: `Expired bubble ${index}`,
          content: 'Bubble for expired batch processing.',
          author: user._id,
          oxygenLevel: 0,
          expiresAt: new Date(Date.now() - 60_000),
          hasLeaked: false,
          lastOxygenDecayCheck: new Date(),
        }))
      );

      const emitted = [];
      const io = {
        to: (room) => ({
          emit: (event, payload) => emitted.push({ room, event, payload }),
        }),
      };
      const result = await checkAndProcessExpiredBubbles(io, 2);
      const remaining = await Bubble.countDocuments({
        _id: { $in: bubbles.map(bubble => bubble._id) },
        diedAt: null,
      });

      expect(result.dead).toHaveLength(5);
      expect(remaining).toBe(0);
      const deadRecords = await Bubble.find({ _id: { $in: bubbles.map(bubble => bubble._id) } }).lean();
      expect(deadRecords.every((bubble) => bubble.diedAt && !bubble.hasLeaked)).toBe(true);
      expect(emitted.filter(({ event }) => event === 'bubble_died')).toHaveLength(5);
      expect(new Set(emitted.filter(({ event }) => event === 'bubble_died').map(({ room }) => room)))
        .toEqual(new Set(bubbles.map((bubble) => String(bubble._id))));
    });

    it('should make the most discussed living sub-bubble the new mother when its mother dies', async () => {
      const { user } = await createTestUser({ username: 'topic_successor' });
      const topicGroupId = new mongoose.Types.ObjectId();
      const mother = await Bubble.create({
        title: 'Mãe do assunto',
        content: 'A conversa principal acabou.',
        author: user._id,
        topicGroupId,
        oxygenLevel: 0,
        expiresAt: new Date(Date.now() - 60_000),
        diedAt: null,
      });
      const lessDiscussed = await Bubble.create({
        title: 'Subbolha com menos conversa',
        content: 'Ainda está viva.',
        author: user._id,
        topicGroupId,
        parentBubble: mother._id,
        oxygenLevel: 50,
        maxOxygen: 100,
        commentsCount: 2,
      });
      const mostDiscussed = await Bubble.create({
        title: 'Subbolha mais comentada',
        content: 'Esta conversa continua.',
        author: user._id,
        topicGroupId,
        parentBubble: mother._id,
        oxygenLevel: 80,
        maxOxygen: 100,
        commentsCount: 8,
      });

      const emitted = [];
      const io = {
        to: (room) => ({
          emit: (event, payload) => emitted.push({ room, event, payload }),
        }),
      };
      await checkAndProcessExpiredBubbles(io, 10);

      const [savedMother, savedLessDiscussed, savedMostDiscussed] = await Promise.all([
        Bubble.findById(mother._id).lean(),
        Bubble.findById(lessDiscussed._id).lean(),
        Bubble.findById(mostDiscussed._id).lean(),
      ]);
      expect(savedMother.diedAt).toBeInstanceOf(Date);
      expect(savedMother.hasLeaked).toBe(false);
      expect(savedMostDiscussed.parentBubble).toBeNull();
      expect(String(savedLessDiscussed.parentBubble)).toBe(String(mostDiscussed._id));
      expect(emitted).toContainEqual(expect.objectContaining({
        room: String(mostDiscussed._id),
        event: 'bubble_promoted',
      }));
    });

    it('should claim cascading deaths once when multiple workers process the same parent', async () => {
      const { user } = await createTestUser({ username: 'death_claim_author' });
      const parent = await Bubble.create({
        title: 'Bolha mãe expirada',
        content: 'O fim desta conversa não deve ser processado duas vezes.',
        author: user._id,
        oxygenLevel: 0,
        expiresAt: new Date(Date.now() - 60_000),
      });
      const child = await Bubble.create({
        title: 'Subbolha sem oxigênio suficiente',
        content: 'Esta subbolha também vai morrer.',
        author: user._id,
        parentBubble: parent._id,
        oxygenLevel: 20,
        maxOxygen: 100,
      });
      const emitted = [];
      const io = {
        to: (room) => ({
          emit: (event, payload) => emitted.push({ room, event, payload }),
        }),
      };

      await Promise.all([
        handleBubbleDeath(parent._id, io),
        handleBubbleDeath(parent._id, io),
      ]);

      expect(emitted.filter(({ event }) => event === 'bubble_died')).toHaveLength(2);
      expect(new Set(emitted.filter(({ event }) => event === 'bubble_died').map(({ room }) => room)))
        .toEqual(new Set([String(parent._id), String(child._id)]));
      const savedChild = await Bubble.findById(child._id).lean();
      expect(savedChild.diedAt).toBeInstanceOf(Date);
      expect(savedChild.oxygenLevel).toBe(0);
    });
  });

  // ─── Global Arrange (once per suite, database is fresh) ───
  describe('Atomic oxygen injection', () => {
    it('should cap concurrent injections at 48 hours remaining', async () => {
      const { user } = await createTestUser({ username: 'oxygen_race_author' });
      const bubble = await Bubble.create({
        title: 'Bolha de teste de concorrência',
        content: 'Várias interações simultâneas não podem sobrescrever oxigênio.',
        author: user._id,
        oxygenLevel: 90,
        expiresAt: new Date(Date.now() + 48 * 3600000 - 60000),
        maxOxygen: 100,
        oxygenDecayRate: 10,
        lastOxygenDecayCheck: new Date(Date.now() - 60 * 60 * 1000),
      });

      await Promise.all(Array.from({ length: 5 }, () => injectOxygen({
        bubbleId: bubble._id,
        userId: user._id,
        source: 'like',
          customAmount: 10,
      })));

      const updatedBubble = await Bubble.findById(bubble._id).lean();
      expect(updatedBubble.oxygenLevel).toBeCloseTo(100, 4);
      expect(updatedBubble.oxygenInjections).toHaveLength(5);
      expect(updatedBubble.lastOxygenDecayCheck.getTime()).toBeGreaterThan(
        new Date(Date.now() - 5 * 60 * 1000).getTime()
      );
    });

    it('should include elapsed decay before applying an interaction', async () => {
      const { user } = await createTestUser({ username: 'oxygen_decay_author' });
      const bubble = await Bubble.create({
        title: 'Bolha de teste de decaimento',
        content: 'O tempo sem conversa reduz o oxigênio antes da próxima interação.',
        author: user._id,
        oxygenLevel: 50,
        expiresAt: new Date(Date.now() + 24 * 3600000),
        maxOxygen: 100,
        oxygenDecayRate: 10,
        lastOxygenDecayCheck: new Date(Date.now() - 2 * 60 * 60 * 1000),
      });

      const initialExpiry = bubble.expiresAt.getTime();
      await injectOxygen({ bubbleId: bubble._id, userId: user._id, source: 'like' });

      const updatedBubble = await Bubble.findById(bubble._id).lean();
      expect(updatedBubble.expiresAt.getTime()).toBe(
        bubble.expiresAt.getTime() + 30_000
      );
      expect(updatedBubble.oxygenLevel).toBeCloseTo(50 + OXYGEN.INJECTION.LIKE, 2);
    });
  });

  describe('Bubble search', () => {
    it('should search active bubbles by text and @username with literal query matching', async () => {
      const { user, token } = await createTestUser({ username: 'search_bubble_author' });
      const bubble = await Bubble.create({
        title: 'Basquete no bairro',
        content: 'Uma conversa sobre esporte e comunidade.',
        subject: 'Esportes',
        author: user._id,
      });

      const textResults = await request(app)
        .get('/api/bubbles')
        .query({ q: 'basquete', limit: 10 });
      const authorResults = await request(app)
        .get('/api/bubbles')
        .set('Authorization', `Bearer ${token}`)
        .query({ q: '@search_bubble_author', limit: 10 });
      const literalResults = await request(app)
        .get('/api/bubbles')
        .query({ q: '.*', limit: 10 });

      expect(textResults.status).toBe(200);
      expect(textResults.body.bubbles.map((result) => String(result._id))).toContain(String(bubble._id));
      expect(authorResults.body.bubbles.map((result) => String(result._id))).toContain(String(bubble._id));
      expect(literalResults.body.total).toBe(0);
    });
  });

  beforeAll(async () => {
    await startMemoryServer();

    app = createApp();
    app.use(cookieParser());
    app.use('/api/bubbles', createTestBubbleRouter());
    app.use('/api/users', userRoutes);
    app.post('/api/auth/login', authController.login);
    app.post('/api/auth/refresh-token', authController.refreshToken);
    app.get('/api/auth/google', authController.googleAuth);
    app.get('/api/auth/google/callback', authController.googleCallback);
  });

  afterAll(async () => {
    await stopMemoryServer();
  });

  // Full isolation: clean DB after each test
  afterEach(async () => {
    await clearDatabase();
  });

  describe('Optional authentication', () => {
    it('should ignore a token with an invalid signature', async () => {
      const token = jwt.sign(
        { id: new mongoose.Types.ObjectId().toString() },
        'untrusted-secret',
        { expiresIn: '1h' }
      );
      const req = { cookies: { token }, headers: {} };
      const next = vi.fn();

      await optionalAuth(req, {}, next);

      expect(next).toHaveBeenCalledOnce();
      expect(next).toHaveBeenCalledWith();
      expect(req.user).toBeUndefined();
    });

    describe('Protected authentication', () => {
      it('should reject refresh tokens signed with the access-token secret', async () => {
        const { user } = await createTestUser({ username: 'refresh_as_access' });
        const secret = process.env.JWT_SECRET || 'test-secret-key';
        const token = jwt.sign(
          { id: user._id.toString(), type: 'refresh' },
          secret,
          { expiresIn: '1h' }
        );
        const req = { cookies: { token }, headers: {} };
        const res = {
          status: vi.fn().mockReturnThis(),
          json: vi.fn(),
        };

        await protect(req, res, vi.fn());

        expect(res.status).toHaveBeenCalledWith(401);
        expect(res.json).toHaveBeenCalledWith({
          message: 'Refresh token não pode autenticar esta rota.',
        });
      });
    });

    it('should forward database errors instead of treating them as anonymous', async () => {
      const secret = process.env.JWT_SECRET || 'test-secret-key';
      const token = jwt.sign(
        { id: new mongoose.Types.ObjectId().toString() },
        secret,
        { expiresIn: '1h' }
      );
      const databaseError = new Error('database unavailable');
      const findByIdSpy = vi.spyOn(User, 'findById').mockImplementation(() => {
        throw databaseError;
      });
      const req = { cookies: { token }, headers: {} };
      const next = vi.fn();

      try {
        await optionalAuth(req, {}, next);
      } finally {
        findByIdSpy.mockRestore();
      }

      expect(next).toHaveBeenCalledWith(databaseError);
    });
  });

  describe('Bubble survivor records', () => {
    it('should never lower the stored record when an older bubble is liked', async () => {
      const { user, token } = await createTestUser({
        username: 'survivor_record_user',
        maxBubbleLifeMinutes: 120,
      });
      const author = await createTestUser({ username: 'surv_record_author' });
      const bubble = await Bubble.create({
        title: 'Older Bubble',
        content: 'This bubble is younger than the saved survivor record.',
        author: author.user._id,
        createdAt: new Date(Date.now() - 60 * 60 * 1000),
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      });

      const response = await request(app)
        .patch(`/api/bubbles/${bubble._id}/like`)
        .set('Authorization', `Bearer ${token}`);

      expect(response.status).toBe(200);
      const updatedUser = await User.findById(user._id).lean();
      expect(updatedUser.maxBubbleLifeMinutes).toBe(120);
    });
  });

  describe('Atomic like and dislike toggles', () => {
    it('returns the actual partial lifetime gain at the cap and zero on unlike', async () => {
      const { user, token } = await createTestUser({ username: 'partial_liker' });
      const expiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000 - 5000);
      const bubble = await Bubble.create({
        title: 'Ganho parcial', content: 'Teste de limite', author: user._id, expiresAt,
      });
      const added = await request(app).patch(`/api/bubbles/${bubble._id}/like`).set('Authorization', `Bearer ${token}`);
      expect(added.status).toBe(200);
      const saved = await Bubble.findById(bubble._id).lean();
      expect(added.body.lifetimeAddedMs).toBe(saved.expiresAt.getTime() - expiresAt.getTime());
      expect(added.body.lifetimeAddedMs).toBeLessThan(30000);
      const removed = await request(app).patch(`/api/bubbles/${bubble._id}/like`).set('Authorization', `Bearer ${token}`);
      expect(removed.body.lifetimeAddedMs).toBe(0);
    });

    it('should not duplicate or double-extend concurrent identical reactions', async () => {
      const { user, token } = await createTestUser({ username: 'reaction_owner' });
      const likeExpiry = new Date(Date.now() + 24 * 60 * 60 * 1000);
      const likeBubble = await Bubble.create({
        title: 'Concurrent likes',
        content: 'Repeated concurrent likes should have one effect.',
        author: user._id,
        expiresAt: likeExpiry,
      });

      const likeResponses = await Promise.all([
        request(app).patch(`/api/bubbles/${likeBubble._id}/like`).set('Authorization', `Bearer ${token}`),
        request(app).patch(`/api/bubbles/${likeBubble._id}/like`).set('Authorization', `Bearer ${token}`),
      ]);
      expect(likeResponses.map((response) => response.status)).toEqual([200, 200]);

      const savedLikeBubble = await Bubble.findById(likeBubble._id).lean();
      expect(savedLikeBubble.likes.length).toBeLessThanOrEqual(1);
      expect(savedLikeBubble.expiresAt.getTime() - likeExpiry.getTime()).toBe(
        savedLikeBubble.likes.length === 1 ? 30_000 : 0
      );

      const dislikeExpiry = new Date(Date.now() + 24 * 60 * 60 * 1000);
      const dislikeBubble = await Bubble.create({
        title: 'Concurrent dislikes',
        content: 'Repeated concurrent dislikes should have one effect.',
        author: user._id,
        expiresAt: dislikeExpiry,
      });
      const dislikeResponses = await Promise.all([
        request(app).patch(`/api/bubbles/${dislikeBubble._id}/dislike`).set('Authorization', `Bearer ${token}`),
        request(app).patch(`/api/bubbles/${dislikeBubble._id}/dislike`).set('Authorization', `Bearer ${token}`),
      ]);
      expect(dislikeResponses.map((response) => response.status)).toEqual([200, 200]);

      const savedDislikeBubble = await Bubble.findById(dislikeBubble._id).lean();
      expect(savedDislikeBubble.dislikes.length).toBeLessThanOrEqual(1);
      expect(savedDislikeBubble.expiresAt.getTime() - dislikeExpiry.getTime()).toBe(
        savedDislikeBubble.dislikes.length === 1 ? -15 * 60 * 1000 : 0
      );
    });

    it('should preserve separate concurrent likes and add both lifetime extensions', async () => {
      const author = await createTestUser({ username: 'reaction_target' });
      const firstLiker = await createTestUser({ username: 'first_liker' });
      const secondLiker = await createTestUser({ username: 'second_liker' });
      const initialExpiry = new Date(Date.now() + 24 * 60 * 60 * 1000);
      const bubble = await Bubble.create({
        title: 'Independent concurrent likes',
        content: 'Distinct users should each be applied once.',
        author: author.user._id,
        expiresAt: initialExpiry,
      });

      const responses = await Promise.all([
        request(app)
          .patch(`/api/bubbles/${bubble._id}/like`)
          .set('Authorization', `Bearer ${firstLiker.token}`),
        request(app)
          .patch(`/api/bubbles/${bubble._id}/like`)
          .set('Authorization', `Bearer ${secondLiker.token}`),
      ]);
      expect(responses.map((response) => response.status)).toEqual([200, 200]);

      const savedBubble = await Bubble.findById(bubble._id).lean();
      expect(savedBubble.likes).toHaveLength(2);
      expect(savedBubble.expiresAt.getTime()).toBe(initialExpiry.getTime() + 60_000);
      const expectedOxygen = Math.min(
        savedBubble.maxOxygen,
        Math.max(0, ((savedBubble.expiresAt.getTime() - Date.now()) / (60 * 60 * 1000)) * savedBubble.oxygenDecayRate)
      );
      expect(Math.abs(savedBubble.oxygenLevel - expectedOxygen)).toBeLessThan(0.05);
    });
  });

  describe('Bubble comments', () => {
    it('should elect the most discussed topic bubble and leak the whole group', async () => {
      const author = await createTestUser({ username: 'topic_mother_author' });
      const commenter = await createTestUser({ username: 'topic_commenter' });
      const mother = await Bubble.create({
        title: 'Basquete e futebol',
        subject: 'Esportes',
        content: 'A conexão entre futebol e basquete.',
        author: author.user._id,
        topicGroupId: new mongoose.Types.ObjectId(),
        commentsCount: 1,
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      });
      const child = await Bubble.create({
        title: 'Basquete brasileiro',
        subject: 'Esportes',
        content: 'Times e campeonato de basquete.',
        author: author.user._id,
        topicGroupId: mother.topicGroupId,
        parentBubble: mother._id,
        commentsCount: 3,
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      });

      const response = await request(app)
        .post(`/api/bubbles/${child._id}/comment`)
        .set('Authorization', `Bearer ${commenter.token}`)
        .send({ text: 'Mais uma conversa sobre basquete.' });

      expect(response.status).toBe(201);
      const [savedMother, savedChild] = await Promise.all([
        Bubble.findById(mother._id).lean(),
        Bubble.findById(child._id).lean(),
      ]);
      expect(savedChild.parentBubble).toBeNull();
      expect(String(savedMother.parentBubble)).toBe(String(child._id));
      expect(savedMother.hasLeaked).toBe(true);
      expect(savedChild.hasLeaked).toBe(true);
    });

    it('should enforce the 30-second cooldown atomically for concurrent comments', async () => {
      const { user, token } = await createTestUser({ username: 'comment_author' });
      const bubble = await Bubble.create({
        title: 'Comment cooldown',
        content: 'Only one concurrent comment should be accepted.',
        author: user._id,
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      });

      const responses = await Promise.all([
        request(app)
          .post(`/api/bubbles/${bubble._id}/comment`)
          .set('Authorization', `Bearer ${token}`)
          .send({ text: 'First concurrent comment' }),
        request(app)
          .post(`/api/bubbles/${bubble._id}/comment`)
          .set('Authorization', `Bearer ${token}`)
          .send({ text: 'Second concurrent comment' }),
      ]);

      expect(responses.map((response) => response.status).sort()).toEqual([201, 429]);
      const savedBubble = await Bubble.findById(bubble._id).lean();
      expect(savedBubble.comments).toHaveLength(1);
      expect(savedBubble.commentsCount).toBe(1);
    });

    it('should reject comments before 30 seconds and allow them after the cooldown', async () => {
      const { user, token } = await createTestUser({ username: 'comment_cooldown' });
      const bubble = await Bubble.create({
        title: 'Comment cooldown boundary',
        content: 'The cooldown should expire after thirty seconds.',
        author: user._id,
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      });
      const cooldownPath = `lastCommentAtByAuthor.${user._id}`;

      await Bubble.updateOne(
        { _id: bubble._id },
        { $set: { [cooldownPath]: new Date(Date.now() - 10000) } }
      );
      const tooSoon = await request(app)
        .post(`/api/bubbles/${bubble._id}/comment`)
        .set('Authorization', `Bearer ${token}`)
        .send({ text: 'Too soon' });
      expect(tooSoon.status).toBe(429);

      await Bubble.updateOne(
        { _id: bubble._id },
        { $set: { [cooldownPath]: new Date(Date.now() - 31000) } }
      );
      const afterCooldown = await request(app)
        .post(`/api/bubbles/${bubble._id}/comment`)
        .set('Authorization', `Bearer ${token}`)
        .send({ text: 'Cooldown passed' });
      expect(afterCooldown.status).toBe(201);
    });

    it('should extend the expiration once per accepted concurrent comment', async () => {
      const author = await createTestUser({ username: 'com_ext_author' });
      const firstCommenter = await createTestUser({ username: 'com_ext_first' });
      const secondCommenter = await createTestUser({ username: 'com_ext_second' });
      const initialExpiry = new Date(Date.now() + 24 * 60 * 60 * 1000);
      const bubble = await Bubble.create({
        title: 'Concurrent comment extensions',
        content: 'Each accepted comment should extend the lifetime.',
        author: author.user._id,
        expiresAt: initialExpiry,
      });

      const responses = await Promise.all([
        request(app)
          .post(`/api/bubbles/${bubble._id}/comment`)
          .set('Authorization', `Bearer ${firstCommenter.token}`)
          .send({ text: 'First commenter' }),
        request(app)
          .post(`/api/bubbles/${bubble._id}/comment`)
          .set('Authorization', `Bearer ${secondCommenter.token}`)
          .send({ text: 'Second commenter' }),
      ]);

      expect(responses.map((response) => response.status)).toEqual([201, 201]);
      const savedBubble = await Bubble.findById(bubble._id).lean();
      expect(savedBubble.commentsCount).toBe(2);
      expect(savedBubble.expiresAt.getTime()).toBe(initialExpiry.getTime() + 120_000);
      const expectedOxygen = Math.min(
        savedBubble.maxOxygen,
        Math.max(0, ((savedBubble.expiresAt.getTime() - Date.now()) / (60 * 60 * 1000)) * savedBubble.oxygenDecayRate)
      );
      expect(Math.abs(savedBubble.oxygenLevel - expectedOxygen)).toBeLessThan(0.05);
    });

    it('should return the newest comments first and allow loading older pages', async () => {
      const author = await createTestUser({ username: 'comment_page_author' });
      const commenter = await createTestUser({ username: 'comment_page_user' });
      const comments = Array.from({ length: 25 }, (_, index) => ({
        author: commenter.user._id,
        text: `Comment ${index + 1}`,
        createdAt: new Date(Date.now() - (25 - index) * 1000),
      }));
      const bubble = await Bubble.create({
        title: 'Comment pagination',
        content: 'Every page should preserve chronological order.',
        author: author.user._id,
        comments,
        commentsCount: comments.length,
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      });

      const latestPage = await request(app).get(`/api/bubbles/${bubble._id}`).set('Authorization', `Bearer ${author.token}`);
      expect(latestPage.status).toBe(200);
      expect(latestPage.body.bubble.commentsCount).toBe(25);
      expect(latestPage.body.bubble.comments).toHaveLength(20);
      expect(latestPage.body.bubble.comments[0].text).toBe('Comment 6');
      expect(latestPage.body.bubble.comments[19].text).toBe('Comment 25');
      expect(latestPage.body.bubble.commentsHasMore).toBe(true);

      const olderPage = await request(app).get(`/api/bubbles/${bubble._id}/comments?page=2`).set('Authorization', `Bearer ${author.token}`);
      expect(olderPage.status).toBe(200);
      expect(olderPage.body.comments).toHaveLength(5);
      expect(olderPage.body.comments[0].text).toBe('Comment 1');
      expect(olderPage.body.comments[4].text).toBe('Comment 5');
      expect(olderPage.body.hasMore).toBe(false);

      const invalidPage = await request(app).get(`/api/bubbles/${bubble._id}/comments?page=0`).set('Authorization', `Bearer ${author.token}`);
      expect(invalidPage.status).toBe(400);
    });
  });

  describe('Anonymous bubble details', () => {
    it('should hide authors of anonymous bubbles in the detail, parent chain, and children', async () => {
      const { user } = await createTestUser({ username: 'private_bubble_owner' });
      const root = await Bubble.create({
        title: 'Anonymous root',
        content: 'Anonymous ancestor',
        author: user._id,
        isAnonymous: true,
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      });
      const detailBubble = await Bubble.create({
        title: 'Anonymous detail',
        content: 'Anonymous detail bubble',
        author: user._id,
        isAnonymous: true,
        parentBubble: root._id,
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      });
      await Bubble.create({
        title: 'Anonymous child',
        content: 'Anonymous child bubble',
        author: user._id,
        isAnonymous: true,
        parentBubble: detailBubble._id,
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      });

      const viewer = await createTestUser({ username: 'detail_viewer' });
      const response = await request(app).get(`/api/bubbles/${detailBubble._id}`).set('Authorization', `Bearer ${viewer.token}`);

      expect(response.status).toBe(200);
      expect(response.body.bubble.author).toEqual({ username: 'Anônimo' });
      expect(response.body.parentChain[0].author).toEqual({ username: 'Anônimo' });
      expect(response.body.childBubbles[0].author).toEqual({ username: 'Anônimo' });
      expect(JSON.stringify(response.body)).not.toContain('private_bubble_owner');
    });

    it('should mask anonymous authors in feeds and exclude anonymous bubbles from public profiles', async () => {
      const owner = await createTestUser({ username: 'anonymous_owner' });
      const viewer = await createTestUser({ username: 'anonymous_viewer' });
      await Follow.create({ follower: viewer.user._id, following: owner.user._id });

      const anonymousBubble = await Bubble.create({
        title: 'Anonymous feed bubble',
        content: 'This identity should not be exposed in lists.',
        author: owner.user._id,
        isAnonymous: true,
        hasLeaked: true,
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      });
      const publicBubble = await Bubble.create({
        title: 'Public feed bubble',
        content: 'This author remains public.',
        author: owner.user._id,
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      });

      const allBubbles = await request(app)
        .get('/api/bubbles')
        .set('Authorization', `Bearer ${viewer.token}`);
      const feedAnonymousBubble = allBubbles.body.bubbles.find((bubble) => bubble._id === String(anonymousBubble._id));
      expect(feedAnonymousBubble.author).toEqual({ username: 'Anônimo' });

      const followingFeed = await request(app)
        .get('/api/bubbles/following')
        .set('Authorization', `Bearer ${viewer.token}`);
      const followingAnonymousBubble = followingFeed.body.bubbles.find((bubble) => bubble._id === String(anonymousBubble._id));
      expect(followingAnonymousBubble).toBeUndefined();

      const leakedFeed = await request(app)
        .get('/api/bubbles/leaked')
        .set('Authorization', `Bearer ${viewer.token}`);
      expect(leakedFeed.body.leaks[0].author).toEqual({ username: 'Anônimo' });

      const ownerBubbles = await request(app)
        .get('/api/bubbles/my')
        .set('Authorization', `Bearer ${owner.token}`);
      const ownerAnonymousBubble = ownerBubbles.body.bubbles.find((bubble) => bubble._id === String(anonymousBubble._id));
      expect(ownerAnonymousBubble.author).toEqual({
        _id: String(owner.user._id),
        username: 'Anônimo',
      });

      await request(app).get(`/api/bubbles/user/${owner.user._id}`).expect(401);
      const publicUserBubbles = await request(app).get(`/api/bubbles/user/${owner.user._id}`).set('Authorization', `Bearer ${viewer.token}`);
      expect(publicUserBubbles.body.bubbles.map((bubble) => bubble._id)).toContain(String(publicBubble._id));
      expect(publicUserBubbles.body.bubbles.map((bubble) => bubble._id)).not.toContain(String(anonymousBubble._id));

      const publicProfile = await request(app).get(`/api/users/${owner.user.username}`)
        .set('Authorization', `Bearer ${owner.token}`);
      expect(publicProfile.body.activeBubbles.map((bubble) => bubble._id)).not.toContain(String(anonymousBubble._id));

      const ownProfile = await request(app)
        .get('/api/users/me')
        .set('Authorization', `Bearer ${owner.token}`);
      const ownAnonymousBubble = ownProfile.body.activeBubbles.find((bubble) => bubble._id === String(anonymousBubble._id));
      expect(ownAnonymousBubble.author).toEqual({
        _id: String(owner.user._id),
        username: 'Anônimo',
      });

      const createdAnonymousBubble = await request(app)
        .post('/api/bubbles')
        .set('Authorization', `Bearer ${owner.token}`)
        .send({
          title: 'Anonymous creation',
          content: 'The create response should keep the author anonymous.',
          isAnonymous: true,
        });
      expect(createdAnonymousBubble.status).toBe(422);
    });
  });

  describe('Google email normalization', () => {
    it('should reject linking a Google alias to an existing normalized local email', async () => {
      const { user } = await createTestUser({
        username: 'google_email_link',
        email: 'a@gmail.com',
      });
      const previousClientId = process.env.GOOGLE_CLIENT_ID;
      const previousFetch = global.fetch;
      process.env.GOOGLE_CLIENT_ID = 'test-google-client-id';
      global.fetch = vi.fn()
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ id_token: 'test-id-token' }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            aud: 'test-google-client-id',
            email_verified: true,
            email: 'A+bolha@gmail.com',
            sub: 'google-email-link-id',
          }),
        });

      try {
        // Agente mantém o cookie de sessão entre a emissão do state e o callback
        const agent = request.agent(app);

        // 1. Inicia o fluxo OAuth: gera o state vinculado à sessão
        const authRes = await agent.get('/api/auth/google');
        expect(authRes.status).toBe(302);
        const state = new URL(authRes.headers.location).searchParams.get('state');
        expect(state).toBeDefined();

        // 2. Callback com o state da sessão
        const response = await agent
          .get('/api/auth/google/callback')
          .query({ code: 'test-oauth-code', state });

        expect(response.status).toBe(302);
        expect(response.headers.location).toContain('google_account_collision');

        const linkedUser = await User.findById(user._id);
        expect(linkedUser.googleId).toBeUndefined();
        expect(linkedUser.email).toBe('a@gmail.com');
        expect(linkedUser.authProvider).toBe('local');
      } finally {
        global.fetch = previousFetch;
        if (previousClientId === undefined) {
          delete process.env.GOOGLE_CLIENT_ID;
        } else {
          process.env.GOOGLE_CLIENT_ID = previousClientId;
        }
      }
    });
  });

  describe('Atomic wallet credits', () => {
    it('should record correct balances for concurrent credits', async () => {
      const { user } = await createTestUser({ username: 'concurrent_credit' });
      await Wallet.atomicCredit(user._id, 1, {
        type: 'bonus',
        description: 'Initial credit',
      });

      const creditCount = 8;
      const amount = 2;
      await Promise.all(
        Array.from({ length: creditCount }, () =>
          Wallet.atomicCredit(user._id, amount, {
            type: 'bonus',
            description: 'Concurrent credit test',
          })
        )
      );

      const wallet = await Wallet.findOne({ user: user._id }).lean();
      const creditTransactions = wallet.transactionHistory
        .filter(transaction => transaction.description === 'Concurrent credit test')
        .sort((left, right) => left.balanceBefore - right.balanceBefore);

      expect(wallet.balance).toBe(1 + creditCount * amount);
      expect(wallet.lifetimeConsumed).toBe(0);
      expect(creditTransactions).toHaveLength(creditCount);
      expect(creditTransactions.map(transaction => [
        transaction.balanceBefore,
        transaction.balanceAfter,
      ])).toEqual(
        Array.from({ length: creditCount }, (_, index) => [
          1 + index * amount,
          1 + (index + 1) * amount,
        ])
      );
    });
  });

  describe('Atomic wallet debits', () => {
    it('should preserve each balance pair for concurrent debits', async () => {
      const { user } = await createTestUser({ username: 'concurrent_debit' });
      const debitCount = 8;
      await Wallet.create({ user: user._id, balance: debitCount });

      await Promise.all(
        Array.from({ length: debitCount }, () =>
          Wallet.atomicDebit(user._id, 1, {
            description: 'Concurrent debit test',
          })
        )
      );

      const wallet = await Wallet.findOne({ user: user._id }).lean();
      const debitTransactions = wallet.transactionHistory
        .filter(transaction => transaction.description === 'Concurrent debit test')
        .sort((left, right) => left.balanceAfter - right.balanceAfter);

      expect(wallet.balance).toBe(0);
      expect(wallet.lifetimeConsumed).toBe(debitCount);
      expect(debitTransactions).toHaveLength(debitCount);
      expect(debitTransactions.map(transaction => [
        transaction.balanceBefore,
        transaction.balanceAfter,
      ])).toEqual(
        Array.from({ length: debitCount }, (_, index) => [
          index + 1,
          index,
        ])
      );
    });
  });

  describe('Refresh token rotation', () => {
    it('should rotate the refresh cookie and revoke the session when the old token is reused', async () => {
      const { user } = await createTestUser({ username: 'refresh_rotation' });
      const login = await request(app)
        .post('/api/auth/login')
        .send({ email: user.email, password: 'password123' });

      expect(login.status).toBe(200);
      const initialCookies = login.headers['set-cookie'];
      const initialRefreshCookie = initialCookies.find(cookie => cookie.startsWith('refreshToken='))
        .split(';')[0];

      const refresh = await request(app)
        .post('/api/auth/refresh-token')
        .set('Cookie', initialRefreshCookie);

      expect(refresh.status).toBe(200);
      const rotatedCookies = refresh.headers['set-cookie'];
      const rotatedRefreshCookie = rotatedCookies.find(cookie => cookie.startsWith('refreshToken='))
        .split(';')[0];
      expect(rotatedRefreshCookie).not.toBe(initialRefreshCookie);
      expect(rotatedCookies.find(cookie => cookie.startsWith('refreshToken=')))
        .toMatch(/Max-Age=604800/i);
      expect(rotatedCookies.find(cookie => cookie.startsWith('token=')))
        .toMatch(/Max-Age=900/i);

      const replay = await request(app)
        .post('/api/auth/refresh-token')
        .set('Cookie', initialRefreshCookie);
      expect(replay.status).toBe(401);

      const rotatedTokenAfterReplay = await request(app)
        .post('/api/auth/refresh-token')
        .set('Cookie', rotatedRefreshCookie);
      expect(rotatedTokenAfterReplay.status).toBe(401);

      const session = await RefreshSession.findOne({ user: user._id, revokedAt: { $ne: null } }).lean();
      expect(session.revokedAt).toBeInstanceOf(Date);
    });
  });

  describe('Profile response normalization', () => {
    it('should return the same sanitized user shape from both profile endpoints', async () => {
      const { token } = await createTestUser({
        username: 'profile_format',
        lastSoproReset: new Date(),
      });

      const bubbleProfile = await request(app)
        .get('/api/bubbles/profile')
        .set('Authorization', `Bearer ${token}`);
      const ownProfile = await request(app)
        .get('/api/users/me')
        .set('Authorization', `Bearer ${token}`);

      expect(bubbleProfile.status).toBe(200);
      expect(ownProfile.status).toBe(200);
      expect(bubbleProfile.body.user).toEqual(ownProfile.body.user);
      expect(bubbleProfile.body.user).not.toHaveProperty('email');
      expect(bubbleProfile.body.user).not.toHaveProperty('password');
      expect(bubbleProfile.body.user).not.toHaveProperty('googleId');
      expect(bubbleProfile.body.user).toHaveProperty('bubblesCreated');
      expect(bubbleProfile.body.user).toHaveProperty('leaksCount');
      expect(bubbleProfile.body.user).toHaveProperty('soprosGiven');
    });
  });

  // ==========================================================
  // SCENARIO: POST /api/bubbles — Creation
  // ==========================================================
  describe('POST /api/bubbles — Bubble Creation', () => {
    it('should create a bubble with valid payload (AAA)', async () => {
      // ─── ARRANGE ──────────────────────────────────────────
      const { token } = await createTestUser({ username: 'author_create' });
      const validPayload = {
        title: 'Bolha de Teste',
        content: 'Conteúdo válido para testes de integração.',
        subject: 'Tecnologia',
        isAnonymous: false,
      };

      // ─── ACT ──────────────────────────────────────────────
      const response = await request(app)
        .post('/api/bubbles')
        .set('Authorization', `Bearer ${token}`)
        .send(validPayload);

      // ─── ASSERT ───────────────────────────────────────────
      expect(response.status).toBe(201);
      expect(response.body.success).toBe(true);
      expect(response.body.bubble).toBeDefined();
      expect(response.body.bubble.title).toBe(validPayload.title);
      expect(response.body.bubble.content).toBe(validPayload.content);
      expect(response.body.bubble.subject).toBe(validPayload.subject);
      expect(response.body.bubble.author).toBeDefined();

      // Save for subsequent tests
      bubbleId = response.body.bubble._id;
    });

    it('should group a similar new idea under the most discussed mother and return it in the feed', async () => {
      const { token, user } = await createTestUser({ username: 'topic_group_author' });
      const mother = await Bubble.create({
        title: 'Basquete brasileiro',
        subject: 'Basquete',
        content: 'Times brasileiros e campeonato nacional de basquete.',
        author: user._id,
        commentsCount: 5,
        topicGroupId: undefined,
      });

      const response = await request(app)
        .post('/api/bubbles')
        .set('Authorization', `Bearer ${token}`)
        .send({
          title: 'Meu time de basquete',
          subject: 'Basquete',
          content: 'Quero falar do campeonato e dos times brasileiros.',
        });

      expect(response.status).toBe(201);
      expect(String(response.body.bubble.parentBubble)).toBe(String(mother._id));
      expect(String(response.body.bubble.topicGroupId)).toBe(String(mother._id));

      const feed = await request(app).get('/api/bubbles');
      const feedMother = feed.body.bubbles.find((bubble) => bubble._id === String(mother._id));
      expect(feedMother.children).toHaveLength(1);
      expect(feedMother.children[0]._id).toBe(response.body.bubble._id);
    });

    it('should maintain child relationships through parentBubble references', async () => {
      const { user, token } = await createTestUser({ username: 'author_child' });
      const parent = await Bubble.create({
        title: 'Parent Bubble',
        content: 'Parent for the child relation test.',
        author: user._id,
      });

      const response = await request(app)
        .post('/api/bubbles')
        .set('Authorization', `Bearer ${token}`)
        .send({
          title: 'Child Bubble',
          content: 'Child linked through parentBubble.',
          parentBubble: parent._id.toString(),
        });

      expect(response.status).toBe(201);
      expect(response.body.bubble.parentBubble.toString()).toBe(parent._id.toString());
      expect(response.body.bubble.topicGroupId.toString()).toBe(parent._id.toString());

      const children = await Bubble.find({ parentBubble: parent._id }).lean();
      expect(children).toHaveLength(1);
      expect(children[0].title).toBe('Child Bubble');
      expect(children[0]).not.toHaveProperty('childrenBubbles');
    });

    it('should assign hierarchy depth and reject children beyond depth five', async () => {
      const { user, token } = await createTestUser({ username: 'author_depth_limit' });
      let parent = await Bubble.create({
        title: 'Hierarchy Root',
        content: 'Root for the depth limit test.',
        author: user._id,
      });

      for (let depth = 1; depth <= 5; depth += 1) {
        const response = await request(app)
          .post('/api/bubbles')
          .set('Authorization', `Bearer ${token}`)
          .send({
            title: `Hierarchy Level ${depth}`,
            content: `Bubble at hierarchy depth ${depth}.`,
            parentBubble: parent._id.toString(),
          });

        expect(response.status).toBe(201);
        parent = await Bubble.findById(response.body.bubble._id);
        expect(parent.depthLevel).toBe(depth);
      }

      const tooDeepResponse = await request(app)
        .post('/api/bubbles')
        .set('Authorization', `Bearer ${token}`)
        .send({
          title: 'Hierarchy Level Six',
          content: 'This bubble exceeds the hierarchy depth limit.',
          parentBubble: parent._id.toString(),
        });

      expect(tooDeepResponse.status).toBe(400);
      expect(tooDeepResponse.body.message).toBe('Profundidade máxima da hierarquia de bolhas excedida.');
      expect(await Bubble.countDocuments({ author: user._id })).toBe(6);
    });

    it('should reject video media types while uploads are image-only', async () => {
      const { token } = await createTestUser({ username: 'author_video_media' });
      const response = await request(app)
        .post('/api/bubbles')
        .set('Authorization', `Bearer ${token}`)
        .send({
          title: 'Unsupported Video',
          content: 'Video uploads are not supported.',
          mediaUrl: 'https://res.cloudinary.com/demo/video/upload/sample.mp4',
          mediaType: 'video',
        });

      expect(response.status).toBe(422);
      expect(response.body.errors).toEqual(
        expect.arrayContaining([expect.objectContaining({ field: 'mediaUrl' })])
      );
    });

    it('should reject invalid payloads with 422 (Zod validation)', async () => {
      // ─── ARRANGE ──────────────────────────────────────────
      const { token } = await createTestUser({ username: 'author_invalid' });
      const invalidCases = [
        { title: '', content: 'válido' },
        { title: 'ok', content: '' },
        { title: 'ok', content: '   ' },
        { title: 'a'.repeat(61), content: 'válido' },
        { content: 'sem título' },
        {},
      ];

      for (const payload of invalidCases) {
        // ─── ACT ────────────────────────────────────────────
        const response = await request(app)
          .post('/api/bubbles')
          .set('Authorization', `Bearer ${token}`)
          .send(payload);

        // ─── ASSERT ─────────────────────────────────────────
        expect(response.status).toBe(422);
        expect(response.body.success).toBe(false);
        expect(response.body.errors).toBeDefined();
        expect(Array.isArray(response.body.errors)).toBe(true);
        expect(response.body.errors.length).toBeGreaterThanOrEqual(1);
      }
    });

    it('should reject without authentication (401)', async () => {
      // ─── ACT ──────────────────────────────────────────────
      const response = await request(app)
        .post('/api/bubbles')
        .send({ title: 'ok', content: 'conteúdo' });

      // ─── ASSERT ───────────────────────────────────────────
      expect(response.status).toBe(401);
    });

    it('should parse multipart fields and attach uploaded media', async () => {
      const { token } = await createTestUser({ username: 'author_multipart' });
      const mediaProvider = require('../../src/services/mediaProvider');
      const originalUpload = mediaProvider.upload;
      const originalCloudName = cloudinary.config().cloud_name;
      cloudinary.config({ cloud_name: 'test' });
      mediaProvider.upload = async (_buffer, publicId) => ({
        secure_url: `https://res.cloudinary.com/test/image/upload/${publicId}.png`,
        public_id: publicId, asset_id: 'fixture-asset-id', resource_type: 'image', type: 'upload', format: 'png',
      });

      let response;
      try {
        response = await request(app)
          .post('/api/bubbles')
          .set('Authorization', `Bearer ${token}`)
          .field('title', 'Bolha Multipart')
          .field('subject', 'Tecnologia')
          .field('content', 'Conteúdo enviado com multipart/form-data.')
          .attach('media', Buffer.from('fake image data'), {
            filename: 'test.png',
            contentType: 'image/png',
          });
      } finally {
        mediaProvider.upload = originalUpload;
        cloudinary.config({ cloud_name: originalCloudName });
      }

      expect(response.status).toBe(201);
      expect(response.body.bubble.title).toBe('Bolha Multipart');
      expect(response.body.bubble.mediaUrl)
        .toMatch(/^https:\/\/res\.cloudinary\.com\/test\/image\/upload\/bolha\/media\/.+\.png$/);
      expect(response.body.bubble.mediaType).toBe('image');
    });
  });

  // ==========================================================
  // SCENARIO: C3 — Sopro Race Condition (Atomic $nin Barrier)
  // ==========================================================
  describe('POST /api/bubbles/:id/sopro — Bubble Atomicity (C3)', () => {
    it('should notify once when a sopro rescues a bubble below 25% oxygen', async () => {
      const author = await createTestUser({ username: 'critical_author' });
      const { token } = await createTestUser({ username: 'critical_voter' });
      const bubble = await Bubble.create({
        title: 'Critical Sopro Bubble',
        content: 'Bubble with a non-default oxygen capacity.',
        author: author.user._id,
        oxygenLevel: 40,
        maxOxygen: 200,
        expiresAt: new Date(Date.now() + 9.6 * 60 * 60 * 1000),
      });

      const response = await request(app)
        .post(`/api/bubbles/${bubble._id}/sopro`)
        .set('Authorization', `Bearer ${token}`);

      expect(response.status).toBe(200);
      expect(await Notification.countDocuments({
        bubbleId: bubble._id,
        type: 'saved_from_expiry',
      })).toBe(1);
    });

    it('should reject self-sopro in the service before debiting the wallet', async () => {
      const { user } = await createTestUser({ username: 'self_sopro_service' });
      const bubble = await Bubble.create({
        title: 'Own Bubble Sopro',
        content: 'The author cannot sopro their own bubble.',
        author: user._id,
        oxygenLevel: 100,
        maxOxygen: 1000,
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      });
      await Wallet.atomicCredit(user._id, 1, {
        type: 'bonus',
        description: 'Sopro for self-sopro guard test',
      });

      await expect(injectOxygen({
        bubbleId: bubble._id,
        userId: user._id,
        source: 'sopro',
        deductFromWallet: true,
        addToSoprosArray: true,
      })).rejects.toMatchObject({ code: 'SELF_SOPRO' });

      const wallet = await Wallet.findOne({ user: user._id }).lean();
      const unchangedBubble = await Bubble.findById(bubble._id).lean();
      expect(wallet.balance).toBe(1);
      expect(unchangedBubble.oxygenLevel).toBe(100);
      expect(unchangedBubble.sopros).toHaveLength(0);
    });

    // Helper: create fresh author + bubble + voter
    async function arrangeSoproTest() {
      const auth = await createTestUser({ username: 'sopro_author' });
      const vot = await createTestUser({ username: 'sopro_voter' });

      const bubble = await Bubble.create({
        title: 'Sopro Race Bubble',
        content: 'Bubble for atomic sopro test.',
        author: auth.user._id,
        oxygenLevel: 100,
        maxOxygen: 1000,
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      });

      return { authorToken: auth.token, voterToken: vot.token, bubble };
    }

    it('should allow only 1 successful sopro out of 5 concurrent requests', async () => {
      // ─── ARRANGE ──────────────────────────────────────────
      const { voterToken, bubble } = await arrangeSoproTest();

      // Fire 5 concurrent sopro requests from the same user
      const soproRequests = Array.from({ length: 5 }, () =>
        request(app)
          .post(`/api/bubbles/${bubble._id}/sopro`)
          .set('Authorization', `Bearer ${voterToken}`)
      );

      // ─── ACT ──────────────────────────────────────────────
      const responses = await Promise.all(soproRequests);

      // ─── ASSERT ───────────────────────────────────────────
      const statusCodes = responses.map(r => r.status).sort();
      const successCount = responses.filter(r => r.status === 200).length;
      const conflictCount = responses.filter(r => r.status === 409).length;
      const insufficientCount = responses.filter(r => r.status === 400).length;

      // Only 1 request must succeed (atomic $nin barrier)
      expect(successCount).toBe(1);

      // As 4 requisições restantes devem falhar — seja por conflito na barreira
      // atômica $nin (409) ou por saldo insuficiente na wallet (400).
      // A soma de ambos deve ser exatamente 4.
      expect(conflictCount + insufficientCount).toBe(4);

      // ─── FINAL ASSERT: oxygenLevel = 100 + 40 = 140 ──────
      const updatedBubble = await Bubble.findById(bubble._id).lean();
      expect(updatedBubble.expiresAt.getTime()).toBe(bubble.expiresAt.getTime() + 15 * 60 * 1000);
      // Only 1 sopro entry in the array
      expect(updatedBubble.sopros).toHaveLength(1);
    });

    it('should return 409 on duplicate sopro (idempotency)', async () => {
      // ─── ARRANGE ──────────────────────────────────────────
      const { voterToken, bubble } = await arrangeSoproTest();

      // First sopro (should succeed)
      const first = await request(app)
        .post(`/api/bubbles/${bubble._id}/sopro`)
        .set('Authorization', `Bearer ${voterToken}`);
      expect(first.status).toBe(200);

      // ─── ACT ──────────────────────────────────────────────
      const second = await request(app)
        .post(`/api/bubbles/${bubble._id}/sopro`)
        .set('Authorization', `Bearer ${voterToken}`);

      // ─── ASSERT ───────────────────────────────────────────
      expect(second.status).toBe(409);
      expect(second.body.message).toContain('já soprou');
      expect(second.body.code).toBe('DUPLICATE_SOPRO');
    });

    it('should refund a purchased sopro debit when a concurrent duplicate loses the bubble barrier', async () => {
      const { user, token } = await createTestUser({
        username: 'purchased_sopro_user',
        dailySoprosUsed: 3,
        lastSoproReset: new Date(),
        soprosPurchased: 9,
      });
      const author = await createTestUser({ username: 'purch_sopro_author' });
      const bubble = await Bubble.create({
        title: 'Purchased Sopro Race',
        content: 'Bubble for wallet compensation test.',
        author: author.user._id,
        oxygenLevel: 100,
        maxOxygen: 1000,
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      });
      await Wallet.atomicCredit(user._id, 2, {
        type: 'bonus',
        description: 'Purchased sopros for test',
      });

      const responses = await Promise.all(
        Array.from({ length: 2 }, () =>
          request(app)
            .post(`/api/bubbles/${bubble._id}/sopro`)
            .set('Authorization', `Bearer ${token}`)
        )
      );

      expect(responses.filter(response => response.status === 200)).toHaveLength(1);
      expect(responses.filter(response => response.status === 409)).toHaveLength(1);

      const wallet = await Wallet.findOne({ user: user._id }).lean();
      const updatedUser = await User.findById(user._id).lean();
      const updatedBubble = await Bubble.findById(bubble._id).lean();

      expect(wallet.balance).toBe(1);
      expect(wallet.lifetimeConsumed).toBe(1);
      expect(wallet.transactionHistory.filter(tx => tx.type === 'refund')).toHaveLength(1);
      expect(updatedUser.soprosPurchased).toBe(9);
      expect(updatedUser.totalSoprosGiven).toBe(1);
      expect(updatedBubble.sopros).toHaveLength(1);
      expect(updatedBubble.expiresAt.getTime()).toBe(bubble.expiresAt.getTime() + 15 * 60 * 1000);
    });

    it('should not spend the legacy purchased counter when the wallet has no balance', async () => {
      const { user, token } = await createTestUser({
        username: 'legacy_sopro_user',
        dailySoprosUsed: 3,
        lastSoproReset: new Date(),
        soprosPurchased: 4,
      });
      const author = await createTestUser({ username: 'legacy_sopro_author' });
      const bubble = await Bubble.create({
        title: 'No Wallet Sopro',
        content: 'Bubble for wallet source-of-truth test.',
        author: author.user._id,
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      });

      const response = await request(app)
        .post(`/api/bubbles/${bubble._id}/sopro`)
        .set('Authorization', `Bearer ${token}`);

      expect(response.status).toBe(400);
      expect(response.body.message).toContain('Sem sopros disponíveis');
      const updatedUser = await User.findById(user._id).lean();
      expect(updatedUser.soprosPurchased).toBe(4);
      expect(updatedUser.totalSoprosGiven).toBe(0);
    });

    it('should prevent author from soproing own bubble (400)', async () => {
      // ─── ARRANGE ──────────────────────────────────────────
      const auth = await createTestUser({ username: 'self_sopro' });

      const bubble = await Bubble.create({
        title: 'Self Sopro Test',
        content: 'Bubble for self-sopro prohibition.',
        author: auth.user._id,
        oxygenLevel: 100,
        maxOxygen: 1000,
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      });

      // ─── ACT ──────────────────────────────────────────────
      const response = await request(app)
        .post(`/api/bubbles/${bubble._id}/sopro`)
        .set('Authorization', `Bearer ${auth.token}`);

      // ─── ASSERT ───────────────────────────────────────────
      expect(response.status).toBe(400);
      expect(response.body.message).toContain('não pode usar sopro');
    });
  });

  // ==========================================================
  // SCENARIO: POST /api/bubbles/:id/pop — Pop Atomicity
  // ==========================================================
  describe('POST /api/bubbles/:id/pop — Bubble Atomicity', () => {
    it('should count one pop per user, including concurrent requests', async () => {
      const author = await createTestUser({ username: 'pop_author' });
      const user = await createTestUser({ username: 'pop_user' });
      const bubble = await Bubble.create({
        title: 'Pop Test Bubble',
        content: 'Bubble for pop atomicity test.',
        author: author.user._id,
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      });

      const responses = await Promise.all(
        Array.from({ length: 5 }, () =>
          request(app)
            .post(`/api/bubbles/${bubble._id}/pop`)
            .set('Authorization', `Bearer ${user.token}`)
        )
      );

      expect(responses.filter(response => response.status === 200)).toHaveLength(1);
      expect(responses.filter(response => response.status === 400)).toHaveLength(4);
      expect(responses.find(response => response.status === 400).body.message)
        .toBe('Você já estourou esta bolha!');
      expect(responses.find(response => response.status === 200).body.popCount).toBe(1);

      const updatedBubble = await Bubble.findById(bubble._id).lean();
      expect(updatedBubble.poppedBy.map(id => id.toString())).toEqual([user.user._id.toString()]);
      expect(updatedBubble.popCount).toBe(1);
    });
  });

  // ==========================================================
  // SCENARIO: Vitality notification types
  // ==========================================================
  describe('Vitality notifications', () => {
    it('should dispatch critical oxygen warnings and accept promotion notifications', async () => {
      const { user } = await createTestUser({ username: 'notification_author' });
      const bubble = await Bubble.create({
        title: 'Critical Oxygen Bubble',
        content: 'Bubble with critical oxygen.',
        author: user._id,
        oxygenLevel: 10,
        maxOxygen: 100,
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      });

      await checkCriticalOxygenWarning(null);

      const warning = await Notification.findOne({
        bubbleId: bubble._id,
        type: 'critical_oxygen_warning',
      });
      expect(warning).not.toBeNull();
      expect(warning.recipient.toString()).toBe(user._id.toString());

      const promotion = new Notification({
        recipient: user._id,
        type: 'promoted_from_child',
        content: 'Bolha promovida.',
      });
      await expect(promotion.validate()).resolves.toBeUndefined();
    });

    it('should apply bulk decay once per processing cycle', async () => {
      const { user } = await createTestUser({ username: 'decay_author' });
      const bubble = await Bubble.create({
        title: 'Decay Test Bubble',
        content: 'Bubble for single-decay test.',
        author: user._id,
        oxygenLevel: 100,
        oxygenDecayRate: 10,
        lastOxygenDecayCheck: new Date(Date.now() - 2 * 60 * 60 * 1000),
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      });

      const updateManySpy = vi.spyOn(Bubble, 'updateMany');
      let bulkDecayCalls;
      try {
        await checkAndProcessExpiredBubbles();
      } finally {
        bulkDecayCalls = updateManySpy.mock.calls.filter(([, update]) => Array.isArray(update));
        updateManySpy.mockRestore();
      }

      expect(bulkDecayCalls).toHaveLength(1);
      const updatedBubble = await Bubble.findById(bubble._id).lean();
      expect(updatedBubble.expiresAt.getTime()).toBe(bubble.expiresAt.getTime());
      expect(updatedBubble.oxygenLevel).toBeCloseTo(50, 2);
    });
  });
});
