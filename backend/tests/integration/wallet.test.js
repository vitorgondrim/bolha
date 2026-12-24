process.env.BOLHA_EXPERIENCE_MODE = 'full';
const crypto = require('node:crypto');
const {
  startMemoryServer,
  stopMemoryServer,
  clearDatabase,
  createApp,
  createTestUser,
} = require('../setup');
const Wallet = require('../../src/models/Wallet');
const SoproPurchase = require('../../src/models/SoproPurchase');
const walletController = require('../../src/controllers/walletController');
const walletRoutes = require('../../src/routes/walletRoutes');
const verificationRoutes = require('../../src/routes/verificationRoutes');

describe('sopro wallet endpoints', () => {
  let app;
  let request;

  beforeAll(async () => {
    await startMemoryServer();
    app = createApp();
    app.use('/api/wallet', walletRoutes);
    app.use('/api/verification', verificationRoutes);
    request = require('supertest');
  });

  afterAll(async () => {
    await stopMemoryServer();
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    await clearDatabase();
  });

  it('requires authentication and exposes the configured packs with the wallet balance', async () => {
    const account = await createTestUser({ username: 'wallet_member' });
    await Wallet.create({ user: account.user._id, balance: 7 });

    expect((await request(app).get('/api/wallet/status')).status).toBe(401);

    const response = await request(app)
      .get('/api/wallet/status')
      .set('Authorization', `Bearer ${account.token}`);

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      balance: 7,
      dailyLimit: 2,
      dailyRemaining: 2,
      totalAvailable: 9,
      packs: [
        { id: 'essential', sopros: 10, amountCents: 790 },
        { id: 'popular', sopros: 30, amountCents: 1990 },
        { id: 'value', sopros: 75, amountCents: 3990 },
      ],
    });
  });

  it('does not open a checkout or credit sopros when Mercado Pago is unconfigured', async () => {
    const account = await createTestUser({ username: 'wallet_unconfigured' });
    const previousEnv = {
      accessToken: process.env.MERCADO_PAGO_ACCESS_TOKEN,
      webhookSecret: process.env.MERCADO_PAGO_WEBHOOK_SECRET,
      webhookUrl: process.env.MERCADO_PAGO_WEBHOOK_URL,
      frontendUrl: process.env.FRONTEND_URL,
    };
    delete process.env.MERCADO_PAGO_ACCESS_TOKEN;
    delete process.env.MERCADO_PAGO_WEBHOOK_SECRET;
    delete process.env.MERCADO_PAGO_WEBHOOK_URL;
    process.env.FRONTEND_URL = 'https://bolha.example';

    try {
      const response = await request(app)
        .post('/api/wallet/checkout')
        .set('Authorization', `Bearer ${account.token}`)
        .send({ pack: 'essential' });

      expect(response.status).toBe(503);
      expect(response.body.message).toMatch(/não está configurado/i);
      expect((await SoproPurchase.findOne({ user: account.user._id })).status).toBe('failed');
      expect(await Wallet.findOne({ user: account.user._id })).toBeNull();
    } finally {
      if (previousEnv.accessToken === undefined) delete process.env.MERCADO_PAGO_ACCESS_TOKEN;
      else process.env.MERCADO_PAGO_ACCESS_TOKEN = previousEnv.accessToken;
      if (previousEnv.webhookSecret === undefined) delete process.env.MERCADO_PAGO_WEBHOOK_SECRET;
      else process.env.MERCADO_PAGO_WEBHOOK_SECRET = previousEnv.webhookSecret;
      if (previousEnv.webhookUrl === undefined) delete process.env.MERCADO_PAGO_WEBHOOK_URL;
      else process.env.MERCADO_PAGO_WEBHOOK_URL = previousEnv.webhookUrl;
      if (previousEnv.frontendUrl === undefined) delete process.env.FRONTEND_URL;
      else process.env.FRONTEND_URL = previousEnv.frontendUrl;
    }
  });

  it('credits an approved Mercado Pago payment once, even when its webhook is repeated', async () => {
    const account = await createTestUser({ username: 'wallet_buyer' });
    const previousEnv = {
      accessToken: process.env.MERCADO_PAGO_ACCESS_TOKEN,
      webhookSecret: process.env.MERCADO_PAGO_WEBHOOK_SECRET,
      webhookUrl: process.env.MERCADO_PAGO_WEBHOOK_URL,
      frontendUrl: process.env.FRONTEND_URL,
    };
    process.env.MERCADO_PAGO_ACCESS_TOKEN = 'test-access-token';
    process.env.MERCADO_PAGO_WEBHOOK_SECRET = 'test-webhook-secret';
    process.env.MERCADO_PAGO_WEBHOOK_URL = 'https://api.bolha.example/api/verification/webhook';
    process.env.FRONTEND_URL = 'https://bolha.example';

    let preferencePayload;
    let payment;
    const fetchMock = vi.fn(async (url, options) => ({
      ok: true,
      json: async () => {
        if (url.endsWith('/checkout/preferences')) {
          preferencePayload = JSON.parse(options.body);
          return {
            id: 'preference-123',
            init_point: 'https://www.mercadopago.com.br/checkout/123',
          };
        }
        return payment;
      },
    }));
    vi.stubGlobal('fetch', fetchMock);

    try {
      const checkout = await request(app)
        .post('/api/wallet/checkout')
        .set('Authorization', `Bearer ${account.token}`)
        .send({ pack: 'essential' });

      expect(checkout.status).toBe(201);
      expect(checkout.body.checkoutUrl).toBe('https://www.mercadopago.com.br/checkout/123');
      const purchase = await SoproPurchase.findOne({ user: account.user._id });
      expect(preferencePayload).toMatchObject({
        external_reference: purchase.externalReference,
        notification_url: 'https://api.bolha.example/api/verification/webhook',
        items: [{ quantity: 1, unit_price: 7.9, currency_id: 'BRL' }],
        metadata: { purchase_type: 'sopro_credit', purchase_id: purchase._id.toString() },
      });

      payment = {
        id: 'payment-456',
        external_reference: purchase.externalReference,
        transaction_amount: 7.9,
        currency_id: 'BRL',
        status: 'approved',
        metadata: { purchase_id: purchase._id.toString() },
      };
      const requestId = 'request-789';
      const timestamp = '1704908010';
      const manifest = `id:payment-456;request-id:${requestId};ts:${timestamp};`;
      const signature = crypto
        .createHmac('sha256', process.env.MERCADO_PAGO_WEBHOOK_SECRET)
        .update(manifest)
        .digest('hex');
      const sendWebhook = () => request(app)
        .post('/api/verification/webhook?data.id=payment-456')
        .set('x-signature', `ts=${timestamp},v1=${signature}`)
        .set('x-request-id', requestId)
        .send({ type: 'payment', data: { id: 'payment-456' } });

      expect((await sendWebhook()).status).toBe(200);
      expect((await Wallet.findOne({ user: account.user._id })).balance).toBe(10);
      expect((await SoproPurchase.findById(purchase._id)).status).toBe('approved');

      expect((await sendWebhook()).status).toBe(200);
      const wallet = await Wallet.findOne({ user: account.user._id });
      expect(wallet.balance).toBe(10);
      expect(wallet.transactionHistory).toHaveLength(1);
      expect(fetchMock).toHaveBeenCalledTimes(3);
    } finally {
      if (previousEnv.accessToken === undefined) delete process.env.MERCADO_PAGO_ACCESS_TOKEN;
      else process.env.MERCADO_PAGO_ACCESS_TOKEN = previousEnv.accessToken;
      if (previousEnv.webhookSecret === undefined) delete process.env.MERCADO_PAGO_WEBHOOK_SECRET;
      else process.env.MERCADO_PAGO_WEBHOOK_SECRET = previousEnv.webhookSecret;
      if (previousEnv.webhookUrl === undefined) delete process.env.MERCADO_PAGO_WEBHOOK_URL;
      else process.env.MERCADO_PAGO_WEBHOOK_URL = previousEnv.webhookUrl;
      if (previousEnv.frontendUrl === undefined) delete process.env.FRONTEND_URL;
      else process.env.FRONTEND_URL = previousEnv.frontendUrl;
    }
  });

  it('does not credit pending or mismatched payments', async () => {
    const account = await createTestUser({ username: 'wallet_pending' });
    const purchase = await SoproPurchase.create({
      user: account.user._id,
      pack: 'essential',
      sopros: 10,
      amountCents: 790,
      currency: 'BRL',
      externalReference: 'wallet-pending-reference',
      status: 'pending',
    });

    await expect(walletController.reconcilePayment({
      id: 'payment-pending',
      external_reference: purchase.externalReference,
      transaction_amount: 7.9,
      currency_id: 'BRL',
      status: 'pending',
    })).resolves.toMatchObject({ status: 'pending', lastPaymentStatus: 'pending' });
    await expect(walletController.reconcilePayment({
      id: 'payment-wrong-amount',
      external_reference: purchase.externalReference,
      transaction_amount: 99,
      currency_id: 'BRL',
      status: 'approved',
    })).rejects.toThrow(/valor ou a moeda/i);

    expect(await Wallet.findOne({ user: account.user._id })).toBeNull();
    expect((await SoproPurchase.findById(purchase._id)).status).toBe('pending');
  });
});
