const mongoose = require('mongoose');
const User = require('../models/User');
const Wallet = require('../models/Wallet');
const SoproPurchase = require('../models/SoproPurchase');
const logger = require('../utils/logger');
const {
  resetDailySoprosIfNeeded,
  DAILY_FREE_SOPROS,
  DAILY_VERIFIED_SOPROS,
} = require('../utils/soproUtils');
const {
  createMercadoPagoPreference,
  isMercadoPagoCheckoutUrl,
} = require('../services/mercadoPagoService');
const { getVerificationTypes } = require('../services/verificationService');

const SOPRO_PACKS = Object.freeze({
  essential: Object.freeze({ label: 'Essencial', sopros: 10, amountCents: 790 }),
  popular: Object.freeze({ label: 'Popular', sopros: 30, amountCents: 1990 }),
  value: Object.freeze({ label: 'Melhor custo-benefício', sopros: 75, amountCents: 3990 }),
});

const markPurchaseFailed = (purchaseId) => SoproPurchase.updateOne(
  { _id: purchaseId, status: 'pending' },
  { $set: { status: 'failed' }, $unset: { reservationKey: 1 } }
);

exports.getStatus = async (req, res, next) => {
  try {
    const user = await User.findById(req.user._id)
      .select('_id dailySoprosUsed lastSoproReset email verifiedTypes purchasedVerificationExpiresAt');
    if (!user) return res.status(404).json({ message: 'Usuário não encontrado.' });
    await resetDailySoprosIfNeeded(user);

    const [wallet, purchases] = await Promise.all([
      Wallet.findOne({ user: user._id })
        .select('balance vipStatus vipExpiresAt dailySoproLimit')
        .lean(),
      SoproPurchase.find({ user: user._id })
        .sort({ createdAt: -1 })
        .limit(10)
        .select('pack sopros amountCents status lastPaymentStatus createdAt approvedAt')
        .lean(),
    ]);

    const isVipActive = wallet?.vipStatus !== 'none'
      && wallet?.vipExpiresAt
      && new Date() <= new Date(wallet.vipExpiresAt);
    const vipDailyLimit = isVipActive ? (wallet.dailySoproLimit || DAILY_FREE_SOPROS) : DAILY_FREE_SOPROS;
    const hasActivePaidVerification = getVerificationTypes(user).includes('purchased');
    const dailyLimit = Math.max(
      vipDailyLimit,
      hasActivePaidVerification ? DAILY_VERIFIED_SOPROS : DAILY_FREE_SOPROS,
    );
    const dailyUsed = user.dailySoprosUsed || 0;
    const dailyRemaining = Math.max(0, dailyLimit - dailyUsed);

    return res.json({
      balance: wallet?.balance || 0,
      dailyLimit,
      dailyUsed,
      dailyRemaining,
      totalAvailable: dailyRemaining + (wallet?.balance || 0),
      purchases,
      packs: Object.entries(SOPRO_PACKS).map(([id, pack]) => ({ id, ...pack })),
    });
  } catch (error) {
    return next(error);
  }
};

exports.createCheckout = async (req, res, next) => {
  try {
    const { pack: packId } = req.body || {};
    if (!Object.hasOwn(SOPRO_PACKS, packId)) {
      return res.status(422).json({ message: 'Selecione um pacote de sopros válido.' });
    }

    const existing = await SoproPurchase.findOne({
      user: req.user._id,
      status: 'pending',
    }).sort({ createdAt: -1 }).select('+initPoint');
    if (existing && existing.pack !== packId) {
      return res.status(409).json({
        message: 'Você já tem um checkout pendente. Conclua esse pagamento antes de escolher outro pacote.',
      });
    }
    if (existing?.initPoint) {
      return res.json({ checkoutUrl: existing.initPoint, reused: true });
    }

    const user = await User.findById(req.user._id).select('email');
    if (!user) return res.status(404).json({ message: 'Usuário não encontrado.' });

    const pack = SOPRO_PACKS[packId];
    const purchase = existing || new SoproPurchase({
      user: req.user._id,
      reservationKey: req.user._id.toString(),
      pack: packId,
      sopros: pack.sopros,
      amountCents: pack.amountCents,
      currency: 'BRL',
      externalReference: new mongoose.Types.ObjectId().toString(),
      status: 'pending',
    });
    if (!existing) await purchase.save();

    let preference;
    try {
      preference = await createMercadoPagoPreference(
        purchase,
        user,
        process.env.FRONTEND_URL
      );
    } catch (error) {
      if (error.code === 'MERCADO_PAGO_NOT_CONFIGURED') {
        await markPurchaseFailed(purchase._id);
        return res.status(503).json({ message: error.message });
      }
      if (error.status >= 400 && error.status < 500) {
        await markPurchaseFailed(purchase._id);
      }
      logger.error('Falha ao criar checkout de sopros', {
        purchaseId: purchase._id.toString(),
        status: error.status,
      });
      return res.status(502).json({ message: 'Não foi possível iniciar o pagamento. Tente novamente.' });
    }

    if (!preference?.id || !isMercadoPagoCheckoutUrl(preference.init_point)) {
      await markPurchaseFailed(purchase._id);
      logger.error('Mercado Pago retornou checkout de sopros inválido', {
        purchaseId: purchase._id.toString(),
      });
      return res.status(502).json({ message: 'O provedor de pagamento retornou um checkout inválido.' });
    }

    const savedPurchase = await SoproPurchase.findOneAndUpdate(
      { _id: purchase._id, status: 'pending' },
      {
        $set: {
          providerPreferenceId: String(preference.id),
          initPoint: preference.init_point,
        },
      },
      { returnDocument: 'after' }
    );
    if (!savedPurchase) {
      const currentPurchase = await SoproPurchase.findById(purchase._id).select('status');
      if (currentPurchase?.status === 'approved') {
        return res.json({ completed: true });
      }
      return res.status(409).json({ message: 'O pagamento foi atualizado em outra solicitação.' });
    }

    return res.status(201).json({ checkoutUrl: preference.init_point });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ message: 'Já existe um checkout de sopros pendente.' });
    }
    return next(error);
  }
};

exports.reconcilePayment = async (payment) => {
  const externalReference = String(payment.external_reference || '');
  const purchase = await SoproPurchase.findOne({ externalReference });
  if (!purchase) return null;
  if (!payment.id) throw new Error('O pagamento não possui identificador válido.');

  const paymentId = String(payment.id);
  const amount = Number(payment.transaction_amount);
  if (
    !Number.isFinite(amount)
    || Math.round(amount * 100) !== purchase.amountCents
    || payment.currency_id !== purchase.currency
  ) {
    throw new Error('O valor ou a moeda do pagamento não correspondem ao pacote local.');
  }
  if (
    payment.metadata?.purchase_id
    && String(payment.metadata.purchase_id) !== purchase._id.toString()
  ) {
    throw new Error('A referência do pagamento não corresponde à compra local.');
  }

  if (purchase.status === 'approved') {
    if (purchase.providerPaymentId !== paymentId && payment.status === 'approved') {
      throw new Error('Outro pagamento já foi aplicado a esta compra.');
    }
    if (['refunded', 'charged_back'].includes(payment.status)) {
      logger.error('Pagamento de sopros aprovado foi estornado pelo Mercado Pago', {
        purchaseId: purchase._id.toString(),
        paymentId,
        status: payment.status,
      });
      purchase.lastPaymentStatus = payment.status;
      await purchase.save();
    }
    return purchase;
  }

  if (payment.status !== 'approved') {
    purchase.lastPaymentStatus = String(payment.status || 'unknown').slice(0, 40);
    await purchase.save();
    return purchase;
  }

  await Wallet.atomicCredit(purchase.user, purchase.sopros, {
    type: 'purchase',
    description: `Compra do pacote ${purchase.pack}: ${purchase.sopros} sopros`,
    referenceId: purchase._id,
    referenceModel: 'Purchase',
    idempotencyKey: `sopro-purchase:${purchase._id}`,
    metadata: { paymentId, pack: purchase.pack },
  });

  const updatedPurchase = await SoproPurchase.findOneAndUpdate(
    { _id: purchase._id, status: 'pending' },
    {
      $set: {
        status: 'approved',
        lastPaymentStatus: 'approved',
        providerPaymentId: paymentId,
        approvedAt: new Date(),
      },
      $unset: { reservationKey: 1 },
    },
    { returnDocument: 'after' }
  );
  if (updatedPurchase) return updatedPurchase;

  const currentPurchase = await SoproPurchase.findById(purchase._id);
  if (currentPurchase?.status === 'approved' && currentPurchase.providerPaymentId === paymentId) {
    return currentPurchase;
  }
  throw new Error('Não foi possível finalizar a compra após creditar a carteira.');
};

exports.SOPRO_PACKS = SOPRO_PACKS;
