const {
  verifyMercadoPagoSignature,
  validateMercadoPagoSignature,
  mercadoPagoRequest,
  isMercadoPagoCheckoutUrl,
  getCheckoutConfig,
} = require('./mercadoPagoService');

const POPULAR_VERIFICATION_THRESHOLD = 1000;
const VERIFICATION_PLANS = Object.freeze({
  monthly: Object.freeze({ amountCents: 990, frequency: 1 }),
  annual: Object.freeze({ amountCents: 9900, frequency: 12 }),
});

const calculatePopularityScore = (user) => (
  Math.max(0, Number(user?.followersCount) || 0)
  + Math.max(0, Number(user?.timesLeaked) || 0)
);

const getVerificationTypes = (user) => {
  const types = new Set(Array.isArray(user?.verifiedTypes) ? user.verifiedTypes : []);
  const purchaseExpiry = user?.purchasedVerificationExpiresAt
    ? new Date(user.purchasedVerificationExpiresAt)
    : null;
  if (purchaseExpiry && purchaseExpiry <= new Date()) {
    types.delete('purchased');
  }
  if (calculatePopularityScore(user) >= POPULAR_VERIFICATION_THRESHOLD) {
    types.add('popular');
  }
  return [...types];
};

const createMercadoPagoSubscription = (subscription, user, frontendUrl) => {
  const plan = VERIFICATION_PLANS[subscription.plan];
  if (!plan) throw new Error('Plano de verificação inválido.');
  const { notificationUrl, frontend } = getCheckoutConfig(frontendUrl);
  const backUrl = new URL('/wallet?section=verification&source=mercadopago', frontend).toString();
  return mercadoPagoRequest('/preapproval', {
    method: 'POST',
    idempotencyKey: subscription._id.toString(),
    body: {
      reason: `Verificação Bolha - ${subscription.plan === 'annual' ? 'anual' : 'mensal'}`,
      external_reference: subscription.externalReference,
      payer_email: user.email,
      auto_recurring: {
        frequency: plan.frequency,
        frequency_type: 'months',
        transaction_amount: plan.amountCents / 100,
        currency_id: 'BRL',
      },
      back_url: backUrl,
      notification_url: notificationUrl,
      status: 'pending',
    },
  });
};

const getMercadoPagoSubscription = (preapprovalId) => (
  mercadoPagoRequest(`/preapproval/${encodeURIComponent(preapprovalId)}`)
);

const cancelMercadoPagoSubscription = (preapprovalId) => (
  mercadoPagoRequest(`/preapproval/${encodeURIComponent(preapprovalId)}`, {
    method: 'PUT',
    body: { status: 'cancelled' },
  })
);

module.exports = {
  POPULAR_VERIFICATION_THRESHOLD,
  VERIFICATION_PLANS,
  calculatePopularityScore,
  getVerificationTypes,
  verifyMercadoPagoSignature,
  validateMercadoPagoSignature,
  isMercadoPagoCheckoutUrl,
  createMercadoPagoSubscription,
  getMercadoPagoSubscription,
  cancelMercadoPagoSubscription,
};
