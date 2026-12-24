process.env.BOLHA_EXPERIENCE_MODE = 'full';
const {
  startMemoryServer,
  stopMemoryServer,
  clearDatabase,
  createApp,
  createTestUser,
} = require('../setup');
const User = require('../../src/models/User');
const VerificationSubscription = require('../../src/models/VerificationSubscription');
const crypto = require('node:crypto');
const userRoutes = require('../../src/routes/userRoutes');
const moderationRoutes = require('../../src/routes/moderationRoutes');
const verificationRoutes = require('../../src/routes/verificationRoutes');

describe('verification endpoints', () => {
  let app;
  let request;

  beforeAll(async () => {
    await startMemoryServer();
    app = createApp();
    app.use('/api/users', userRoutes);
    app.use('/api/moderation', moderationRoutes);
    app.use('/api/verification', verificationRoutes);
    request = require('supertest');
  });

  afterAll(async () => {
    await stopMemoryServer();
  });

  afterEach(async () => {
    await clearDatabase();
  });

  it('exposes the derived popularity badge and score only at the threshold', async () => {
    const below = await createTestUser({
      username: 'below_popular',
      followersCount: 999,
      timesLeaked: 0,
    });
    const eligible = await createTestUser({
      username: 'eligible_popular',
      followersCount: 700,
      timesLeaked: 300,
    });

    const belowResponse = await request(app)
      .get(`/api/users/${below.user.username}`)
      .set('Authorization', `Bearer ${below.token}`);
    const eligibleResponse = await request(app)
      .get('/api/verification/status')
      .set('Authorization', `Bearer ${eligible.token}`);

    expect(belowResponse.body.user.verificationTypes).not.toContain('popular');
    expect(eligibleResponse.status).toBe(200);
    expect(eligibleResponse.body).toMatchObject({
      popularityScore: 1000,
      popularityThreshold: 1000,
      verificationTypes: ['popular'],
    });
  });

  it('restricts network verification to admins and records private audit history', async () => {
    const member = await createTestUser({ username: 'network_member' });
    const regular = await createTestUser({ username: 'network_regular' });
    const admin = await createTestUser({ username: 'network_admin', role: 'admin' });
    const endpoint = `/api/moderation/verifications/${member.user._id}`;

    expect((await request(app)
      .get('/api/moderation/verifications')
      .query({ search: 'network' })
      .set('Authorization', `Bearer ${regular.token}`)).status).toBe(403);
    const searchResponse = await request(app)
      .get('/api/moderation/verifications')
      .query({ search: 'network' })
      .set('Authorization', `Bearer ${admin.token}`);
    expect(searchResponse.status).toBe(200);
    expect(searchResponse.body.users.map((result) => result.username)).toContain(member.user.username);

    expect((await request(app)
      .patch(endpoint)
      .set('Authorization', `Bearer ${regular.token}`)
      .send({ action: 'grant', reason: 'Official organization.' })).status).toBe(403);

    const missingReason = await request(app)
      .patch(endpoint)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ action: 'grant', reason: ' ' });
    expect(missingReason.status).toBe(422);

    const granted = await request(app)
      .patch(endpoint)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ action: 'grant', reason: 'Official organization.' });
    expect(granted.status).toBe(200);
    expect(granted.body.user.verificationTypes).toContain('network');
    expect(granted.body.user).not.toHaveProperty('verificationHistory');

    const storedUser = await User.findById(member.user._id).lean();
    expect(storedUser.verificationHistory).toMatchObject([{
      type: 'network',
      action: 'grant',
      actor: admin.user._id,
      reason: 'Official organization.',
    }]);

    const publicProfile = await request(app).get(`/api/users/${member.user.username}`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(publicProfile.body.user.verificationTypes).toContain('network');
    expect(publicProfile.body.user).not.toHaveProperty('verificationHistory');

    const revoked = await request(app)
      .patch(endpoint)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ action: 'revoke', reason: 'Review complete.' });
    expect(revoked.body.user.verificationTypes).not.toContain('network');
    expect((await User.findById(member.user._id)).verificationHistory).toHaveLength(2);
  });

  it('does not activate paid verification when the payment provider is unconfigured', async () => {
    const account = await createTestUser({ username: 'checkout_member' });
    const previousToken = process.env.MERCADO_PAGO_ACCESS_TOKEN;
    const previousFrontendUrl = process.env.FRONTEND_URL;
    delete process.env.MERCADO_PAGO_ACCESS_TOKEN;
    process.env.FRONTEND_URL = 'https://bolha.example';

    try {
      const response = await request(app)
        .post('/api/verification/checkout')
        .set('Authorization', `Bearer ${account.token}`)
        .send({ plan: 'monthly' });
      expect(response.status).toBe(503);
      expect(response.body.message).toMatch(/não está configurado/i);
      expect((await User.findById(account.user._id)).verifiedTypes).not.toContain('purchased');
      expect(await VerificationSubscription.findOne({ user: account.user._id }).select('+initPoint'))
        .toMatchObject({ status: 'failed' });
    } finally {
      if (previousToken === undefined) delete process.env.MERCADO_PAGO_ACCESS_TOKEN;
      else process.env.MERCADO_PAGO_ACCESS_TOKEN = previousToken;
      if (previousFrontendUrl === undefined) delete process.env.FRONTEND_URL;
      else process.env.FRONTEND_URL = previousFrontendUrl;
    }
  });

  it('activates and revokes purchased verification only from Mercado Pago subscription state', async () => {
    const account = await createTestUser({ username: 'paid_member' });
    const subscription = await VerificationSubscription.create({
      user: account.user._id,
      plan: 'monthly',
      amountCents: 990,
      currency: 'BRL',
      externalReference: 'local-subscription-123',
      providerPreapprovalId: 'mp-preapproval-123',
      status: 'pending',
    });
    const previousToken = process.env.MERCADO_PAGO_ACCESS_TOKEN;
    const previousSecret = process.env.MERCADO_PAGO_WEBHOOK_SECRET;
    process.env.MERCADO_PAGO_ACCESS_TOKEN = 'test-access-token';
    process.env.MERCADO_PAGO_WEBHOOK_SECRET = 'test-webhook-secret';
    const requestId = 'request-456';
    const timestamp = '1704908010';
    const makeSignature = () => {
      const manifest = `id:mp-preapproval-123;request-id:${requestId};ts:${timestamp};`;
      const digest = crypto
        .createHmac('sha256', process.env.MERCADO_PAGO_WEBHOOK_SECRET)
        .update(manifest)
        .digest('hex');
      return `ts=${timestamp},v1=${digest}`;
    };
    const providerResource = (status) => ({
      id: 'mp-preapproval-123',
      external_reference: subscription.externalReference,
      status,
      auto_recurring: { transaction_amount: 9.9, currency_id: 'BRL' },
      next_payment_date: '2027-01-01T00:00:00.000Z',
    });
    let providerStatus = 'pending';
    const fetchMock = vi.fn(async (_url, options) => ({
      ok: true,
      json: async () => {
        if (options.method === 'PUT') providerStatus = 'cancelled';
        else if (options.method === 'GET' && providerStatus === 'pending') providerStatus = 'authorized';
        return providerResource(providerStatus);
      },
    }));
    vi.stubGlobal('fetch', fetchMock);

    try {
      const webhook = await request(app)
        .post('/api/verification/webhook?data.id=mp-preapproval-123')
        .set('x-signature', makeSignature())
        .set('x-request-id', requestId)
        .send({ type: 'subscription_preapproval', data: { id: 'mp-preapproval-123' } });

      expect(webhook.status).toBe(200);
      expect((await User.findById(account.user._id)).verifiedTypes).toContain('purchased');
      expect((await VerificationSubscription.findById(subscription._id)).status).toBe('authorized');

      const cancelled = await request(app)
        .post('/api/verification/cancel')
        .set('Authorization', `Bearer ${account.token}`);
      expect(cancelled.status).toBe(200);
      expect((await User.findById(account.user._id)).verifiedTypes).toContain('purchased');
      expect((await VerificationSubscription.findById(subscription._id)).status).toBe('cancelled');
      expect(cancelled.body.message).toMatch(/permanece ativo até/i);
      expect((await VerificationSubscription.findById(subscription._id)
        .select('+reservationKey')).reservationKey).toBeUndefined();
      await VerificationSubscription.create({
        user: account.user._id,
        reservationKey: account.user._id.toString(),
        plan: 'annual',
        amountCents: 9900,
        currency: 'BRL',
        externalReference: 'replacement-subscription-456',
        status: 'pending',
      });
      expect(fetchMock).toHaveBeenCalledTimes(3);
    } finally {
      vi.unstubAllGlobals();
      if (previousToken === undefined) delete process.env.MERCADO_PAGO_ACCESS_TOKEN;
      else process.env.MERCADO_PAGO_ACCESS_TOKEN = previousToken;
      if (previousSecret === undefined) delete process.env.MERCADO_PAGO_WEBHOOK_SECRET;
      else process.env.MERCADO_PAGO_WEBHOOK_SECRET = previousSecret;
    }
  });
});
