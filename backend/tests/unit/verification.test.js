const {
  POPULAR_VERIFICATION_THRESHOLD,
  VERIFICATION_PLANS,
  calculatePopularityScore,
  getVerificationTypes,
  verifyMercadoPagoSignature,
  validateMercadoPagoSignature,
  isMercadoPagoCheckoutUrl,
  createMercadoPagoSubscription,
} = require('../../src/services/verificationService');
const crypto = require('node:crypto');
const verificationController = require('../../src/controllers/verificationController');
const logger = require('../../src/utils/logger');

describe('verification rules', () => {
  it('calculates popularity from followers and viral bubbles, clamping invalid counters', () => {
    expect(calculatePopularityScore({ followersCount: 700, timesLeaked: 300 })).toBe(1000);
    expect(calculatePopularityScore({ followersCount: -2, timesLeaked: 'invalid' })).toBe(0);
    expect(getVerificationTypes({ followersCount: 999, timesLeaked: 0 })).not.toContain('popular');
    expect(getVerificationTypes({ followersCount: 999, timesLeaked: 1 })).toContain('popular');
    expect(getVerificationTypes({ followersCount: 1, verifiedTypes: ['network', 'purchased'] }))
      .toEqual(['network', 'purchased']);
    expect(getVerificationTypes({
      verifiedTypes: ['purchased'],
      purchasedVerificationExpiresAt: new Date(Date.now() - 1000),
    })).not.toContain('purchased');
    expect(POPULAR_VERIFICATION_THRESHOLD).toBe(1000);
  });

  it('verifies Mercado Pago signatures against the documented manifest', () => {
    const secret = 'test-webhook-secret';
    const requestId = 'request-123';
    const dataId = 'preapproval-456';
    const ts = '1704908010';
    const manifest = `id:${dataId};request-id:${requestId};ts:${ts};`;
    const signature = crypto.createHmac('sha256', secret).update(manifest).digest('hex');
    const header = `ts=${ts},v1=${signature}`;

    expect(verifyMercadoPagoSignature({ signature: header, requestId, dataId, secret })).toBe(true);
    expect(verifyMercadoPagoSignature({ signature: header, requestId, dataId: 'other-id', secret })).toBe(false);
    expect(verifyMercadoPagoSignature({ signature: header, requestId: '', dataId, secret })).toBe(false);
  });

  it('classifies webhook signature failures without exposing signature inputs', () => {
    const secret = 'fake-webhook-secret-for-tests';
    const requestId = 'fake-request-id';
    const dataId = 'fake-payment-id';
    const timestamp = '1704908010';
    const manifest = `id:${dataId};request-id:${requestId};ts:${timestamp};`;
    const validHash = crypto.createHmac('sha256', secret).update(manifest).digest('hex');
    const validHeader = `ts=${timestamp},v1=${validHash}`;

    expect(validateMercadoPagoSignature({ signature: '', requestId, dataId, secret }))
      .toEqual({ isValid: false, failureCategory: 'missing_field:x-signature' });
    expect(validateMercadoPagoSignature({ signature: validHeader, requestId: '', dataId, secret }))
      .toEqual({ isValid: false, failureCategory: 'missing_field:x-request-id' });
    expect(validateMercadoPagoSignature({ signature: validHeader, requestId, dataId: '', secret }))
      .toEqual({ isValid: false, failureCategory: 'missing_field:data.id' });
    expect(validateMercadoPagoSignature({ signature: 'ts=bad,v1=invalid', requestId, dataId, secret }))
      .toEqual({ isValid: false, failureCategory: 'malformed_signature' });
    expect(validateMercadoPagoSignature({
      signature: `ts=${timestamp},v1=${'0'.repeat(64)}`,
      requestId,
      dataId,
      secret,
    })).toEqual({ isValid: false, failureCategory: 'hmac_mismatch' });
    expect(validateMercadoPagoSignature({ signature: validHeader, requestId, dataId, secret }))
      .toEqual({ isValid: true, failureCategory: null });
  });

  it('validates webhooks with the signed query data.id and rejects a body-only ID', async () => {
    const secret = 'fake-webhook-secret-for-tests';
    const requestId = 'request-query-check';
    const dataId = 'payment-query-123';
    const ts = '1704908010';
    const manifest = `id:${dataId};request-id:${requestId};ts:${ts};`;
    const signature = crypto.createHmac('sha256', secret).update(manifest).digest('hex');
    const header = `ts=${ts},v1=${signature}`;
    const originalSecret = process.env.MERCADO_PAGO_WEBHOOK_SECRET;
    process.env.MERCADO_PAGO_WEBHOOK_SECRET = secret;

    const warnSpy = vi.spyOn(logger, 'warn').mockImplementation(() => {});
    const invokeWebhook = async ({ query, body, requestSignature = header }) => {
      const res = {
        status: vi.fn().mockReturnThis(),
        json: vi.fn().mockReturnThis(),
      };
      const req = {
        query,
        body,
        get: (name) => ({
          'x-signature': requestSignature,
          'x-request-id': requestId,
        })[name],
      };

      await verificationController.handleWebhook(req, res, vi.fn());
      return res;
    };

    try {
      const validResponse = await invokeWebhook({
        query: { 'data.id': dataId },
        body: { data: { id: 'different-body-id' } },
      });
      expect(validResponse.status).toHaveBeenCalledWith(200);

      const bodyOnlyResponse = await invokeWebhook({
        query: {},
        body: { data: { id: dataId } },
      });
      expect(bodyOnlyResponse.status).toHaveBeenCalledWith(401);
      expect(bodyOnlyResponse.json).toHaveBeenCalledWith({ message: 'Assinatura do webhook inválida.' });
      expect(warnSpy).toHaveBeenCalledWith({
        timestamp: expect.any(String),
        category: 'missing_field:data.id',
      });

      const mismatchedResponse = await invokeWebhook({
        query: { 'data.id': dataId },
        body: { data: { id: dataId } },
        requestSignature: `ts=${ts},v1=${'0'.repeat(64)}`,
      });
      expect(mismatchedResponse.status).toHaveBeenCalledWith(401);
      expect(warnSpy).toHaveBeenLastCalledWith({
        timestamp: expect.any(String),
        category: 'hmac_mismatch',
      });
    } finally {
      warnSpy.mockRestore();
      if (originalSecret === undefined) delete process.env.MERCADO_PAGO_WEBHOOK_SECRET;
      else process.env.MERCADO_PAGO_WEBHOOK_SECRET = originalSecret;
    }
  });

  it('only accepts secure Mercado Pago checkout destinations', () => {
    expect(isMercadoPagoCheckoutUrl('https://www.mercadopago.com.br/subscriptions/checkout?id=1')).toBe(true);
    expect(isMercadoPagoCheckoutUrl('http://www.mercadopago.com.br/checkout')).toBe(false);
    expect(isMercadoPagoCheckoutUrl('https://mercadopago.com.br.attacker.example/checkout')).toBe(false);
    expect(isMercadoPagoCheckoutUrl('javascript:alert(1)')).toBe(false);
  });

  it('creates monthly and annual subscriptions with the configured prices and idempotency key', async () => {
    const previousToken = process.env.MERCADO_PAGO_ACCESS_TOKEN;
    const previousWebhookUrl = process.env.MERCADO_PAGO_WEBHOOK_URL;
    const previousWebhookSecret = process.env.MERCADO_PAGO_WEBHOOK_SECRET;
    process.env.MERCADO_PAGO_ACCESS_TOKEN = 'test-access-token';
    process.env.MERCADO_PAGO_WEBHOOK_URL = 'https://api.bolha.example/api/verification/webhook';
    process.env.MERCADO_PAGO_WEBHOOK_SECRET = 'test-webhook-secret';
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({ id: 'mp-123', init_point: 'https://www.mercadopago.com.br/checkout' }),
    }));
    vi.stubGlobal('fetch', fetchMock);
    const subscription = {
      _id: { toString: () => 'local-subscription-id' },
      externalReference: 'external-reference',
      plan: 'annual',
    };

    try {
      const response = await createMercadoPagoSubscription(
        subscription,
        { email: 'user@example.com' },
        'https://bolha.example'
      );
      const [url, options] = fetchMock.mock.calls[0];
      const payload = JSON.parse(options.body);

      expect(response.id).toBe('mp-123');
      expect(url).toBe('https://api.mercadopago.com/preapproval');
      expect(options.headers['X-Idempotency-Key']).toBe('local-subscription-id');
      expect(payload.auto_recurring).toMatchObject({
        frequency: VERIFICATION_PLANS.annual.frequency,
        frequency_type: 'months',
        transaction_amount: 99,
        currency_id: 'BRL',
      });
      expect(payload.back_url).toBe('https://bolha.example/wallet?section=verification&source=mercadopago');
      expect(payload.notification_url).toBe('https://api.bolha.example/api/verification/webhook');
      expect(payload.status).toBe('pending');
    } finally {
      vi.unstubAllGlobals();
      if (previousToken === undefined) delete process.env.MERCADO_PAGO_ACCESS_TOKEN;
      else process.env.MERCADO_PAGO_ACCESS_TOKEN = previousToken;
      if (previousWebhookUrl === undefined) delete process.env.MERCADO_PAGO_WEBHOOK_URL;
      else process.env.MERCADO_PAGO_WEBHOOK_URL = previousWebhookUrl;
      if (previousWebhookSecret === undefined) delete process.env.MERCADO_PAGO_WEBHOOK_SECRET;
      else process.env.MERCADO_PAGO_WEBHOOK_SECRET = previousWebhookSecret;
    }
  });

  it('keeps prices in cents for both recurring plans', () => {
    expect(VERIFICATION_PLANS.monthly.amountCents).toBe(990);
    expect(VERIFICATION_PLANS.annual.amountCents).toBe(9900);
  });

  it('acknowledges a signed payment notification when the provider resource does not exist', async () => {
    const secret = 'fake-webhook-secret-for-tests';
    const accessToken = 'fake-access-token-for-tests';
    const requestId = 'fake-request-id';
    const dataId = '123456';
    const ts = '1704908010';
    const manifest = `id:${dataId};request-id:${requestId};ts:${ts};`;
    const digest = crypto.createHmac('sha256', secret).update(manifest).digest('hex');
    const originalSecret = process.env.MERCADO_PAGO_WEBHOOK_SECRET;
    const originalAccessToken = process.env.MERCADO_PAGO_ACCESS_TOKEN;
    process.env.MERCADO_PAGO_WEBHOOK_SECRET = secret;
    process.env.MERCADO_PAGO_ACCESS_TOKEN = accessToken;
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: false,
      status: 404,
      json: async () => ({ message: 'not found' }),
    })));

    const res = {
      status: vi.fn().mockReturnThis(),
      json: vi.fn().mockReturnThis(),
    };
    const next = vi.fn();

    try {
      await verificationController.handleWebhook({
        query: { 'data.id': dataId },
        body: { type: 'payment' },
        get: (name) => ({
          'x-signature': `ts=${ts},v1=${digest}`,
          'x-request-id': requestId,
        })[name],
      }, res, next);

      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({ received: true, ignored: true });
      expect(next).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
      if (originalSecret === undefined) delete process.env.MERCADO_PAGO_WEBHOOK_SECRET;
      else process.env.MERCADO_PAGO_WEBHOOK_SECRET = originalSecret;
      if (originalAccessToken === undefined) delete process.env.MERCADO_PAGO_ACCESS_TOKEN;
      else process.env.MERCADO_PAGO_ACCESS_TOKEN = originalAccessToken;
    }
  });
});
