const mongoose = require('mongoose');
const User = require('../models/User');
const VerificationSubscription = require('../models/VerificationSubscription');
const walletController = require('./walletController');
const { formatPublicUserResponse } = require('../utils/formatUserResponse');

const formatVerificationUser = user => {
  const { _id, id, username, avatarUrl, verificationTypes } = formatPublicUserResponse(user);
  return { _id, id, username, avatarUrl, verificationTypes };
};
const logger = require('../utils/logger');
const {
  POPULAR_VERIFICATION_THRESHOLD,
  VERIFICATION_PLANS,
  calculatePopularityScore,
  getVerificationTypes,
  validateMercadoPagoSignature,
  isMercadoPagoCheckoutUrl,
  createMercadoPagoSubscription,
  getMercadoPagoSubscription,
  cancelMercadoPagoSubscription,
} = require('../services/verificationService');
const { getMercadoPagoPayment } = require('../services/mercadoPagoService');

const getMercadoPagoStatus = (status) => {
  const supportedStatuses = new Set([
    'pending',
    'authorized',
    'paused',
    'cancelled',
    'rejected',
    'expired',
  ]);
  return supportedStatuses.has(status) ? status : null;
};

const reconcilePreapproval = async (resource) => {
  const externalReference = String(resource.external_reference || '');
  const subscription = await VerificationSubscription.findOne({
    $or: [
      ...(resource.id ? [{ providerPreapprovalId: String(resource.id) }] : []),
      ...(externalReference ? [{ externalReference }] : []),
    ],
  });
  if (!subscription) return null;
  if (externalReference !== subscription.externalReference) {
    throw new Error('A referência da assinatura não corresponde ao registro local.');
  }

  const receivedAmount = Number(resource.auto_recurring?.transaction_amount);
  if (
    !Number.isFinite(receivedAmount)
    || Math.round(receivedAmount * 100) !== subscription.amountCents
    || resource.auto_recurring?.currency_id !== subscription.currency
  ) {
    throw new Error('O valor ou a moeda da assinatura não correspondem ao plano local.');
  }

  const nextStatus = getMercadoPagoStatus(resource.status);
  if (!nextStatus) return subscription;
  if (resource.id) subscription.providerPreapprovalId = String(resource.id);
  subscription.status = nextStatus;
  subscription.reservationKey = ['pending', 'authorized'].includes(nextStatus)
    ? subscription.user.toString()
    : undefined;
  if (resource.next_payment_date) {
    subscription.nextPaymentDate = new Date(resource.next_payment_date);
  } else if (nextStatus !== 'cancelled') {
    subscription.nextPaymentDate = null;
  }
  if (nextStatus === 'authorized' && !subscription.activatedAt) {
    subscription.activatedAt = new Date();
  }
  await subscription.save();

  if (nextStatus === 'authorized') {
    const userUpdate = { $addToSet: { verifiedTypes: 'purchased' } };
    if (subscription.nextPaymentDate) {
      userUpdate.$set = { purchasedVerificationExpiresAt: subscription.nextPaymentDate };
    }
    await User.updateOne({ _id: subscription.user }, userUpdate);
  } else if (['paused', 'cancelled', 'rejected', 'expired'].includes(nextStatus)) {
    const now = new Date();
    const otherPaidPeriods = await VerificationSubscription.find({
      user: subscription.user,
      _id: { $ne: subscription._id },
      status: { $in: ['authorized', 'cancelled'] },
      nextPaymentDate: { $gt: now },
    }).select('nextPaymentDate').lean();
    const activeUntil = [
      ...(nextStatus === 'cancelled' && subscription.nextPaymentDate > now
        ? [subscription.nextPaymentDate]
        : []),
      ...otherPaidPeriods.map((entry) => entry.nextPaymentDate),
    ].sort((left, right) => right - left)[0];

    if (activeUntil) {
      await User.updateOne(
        { _id: subscription.user },
        {
          $addToSet: { verifiedTypes: 'purchased' },
          $set: { purchasedVerificationExpiresAt: activeUntil },
        }
      );
    } else {
      await User.updateOne(
        { _id: subscription.user },
        {
          $pull: { verifiedTypes: 'purchased' },
          $unset: { purchasedVerificationExpiresAt: 1 },
        }
      );
    }
  }
  return subscription;
};

exports.getStatus = async (req, res, next) => {
  try {
    const [user, subscription] = await Promise.all([
      User.findById(req.user._id).select('followersCount timesLeaked verifiedTypes purchasedVerificationExpiresAt'),
      VerificationSubscription.findOne({ user: req.user._id })
        .sort({ createdAt: -1 })
        .select('plan status nextPaymentDate createdAt'),
    ]);
    if (!user) return res.status(404).json({ message: 'Usuário não encontrado.' });

    return res.json({
      verificationTypes: getVerificationTypes(user),
      popularityScore: calculatePopularityScore(user),
      popularityThreshold: POPULAR_VERIFICATION_THRESHOLD,
      subscription,
    });
  } catch (error) {
    return next(error);
  }
};

exports.createCheckout = async (req, res, next) => {
  try {
    const { plan } = req.body || {};
    if (!Object.hasOwn(VERIFICATION_PLANS, plan)) {
      return res.status(422).json({ message: 'Selecione um plano de verificação válido.' });
    }

    const existing = await VerificationSubscription.findOne({
      user: req.user._id,
      status: { $in: ['pending', 'authorized'] },
    }).sort({ createdAt: -1 }).select('+initPoint');
    if (existing?.status === 'authorized') {
      return res.status(409).json({ message: 'Sua verificação comprada já está ativa.' });
    }
    if (existing?.status === 'pending' && existing.plan !== plan) {
      return res.status(409).json({
        message: `Já existe um checkout pendente para o plano ${existing.plan === 'annual' ? 'anual' : 'mensal'}.`,
      });
    }
    if (existing?.status === 'pending' && existing.initPoint) {
      return res.json({ checkoutUrl: existing.initPoint, reused: true });
    }

    const user = await User.findById(req.user._id).select('email');
    if (!user) return res.status(404).json({ message: 'Usuário não encontrado.' });

    const subscription = existing || new VerificationSubscription({
      user: req.user._id,
      reservationKey: req.user._id.toString(),
      plan,
      amountCents: VERIFICATION_PLANS[plan].amountCents,
      currency: 'BRL',
      externalReference: new mongoose.Types.ObjectId().toString(),
      status: 'pending',
    });
    if (!existing) await subscription.save();

    let providerSubscription;
    try {
      providerSubscription = await createMercadoPagoSubscription(
        subscription,
        user,
        process.env.FRONTEND_URL
      );
    } catch (error) {
      if (error.code === 'MERCADO_PAGO_NOT_CONFIGURED') {
        subscription.status = 'failed';
        subscription.reservationKey = undefined;
        await subscription.save();
        return res.status(503).json({ message: error.message });
      }
      if (error.status >= 400 && error.status < 500) {
        subscription.status = 'failed';
        subscription.reservationKey = undefined;
        await subscription.save();
      }
      logger.error('Falha ao criar assinatura Mercado Pago', {
        subscriptionId: subscription._id.toString(),
        status: error.status,
      });
      return res.status(502).json({ message: 'Não foi possível iniciar o pagamento. Tente novamente.' });
    }

    if (!providerSubscription?.id || !isMercadoPagoCheckoutUrl(providerSubscription.init_point)) {
      subscription.status = 'failed';
      subscription.reservationKey = undefined;
      await subscription.save();
      logger.error('Mercado Pago retornou dados de checkout inválidos', {
        subscriptionId: subscription._id.toString(),
      });
      return res.status(502).json({ message: 'O provedor de pagamento retornou um checkout inválido.' });
    }

    subscription.providerPreapprovalId = String(providerSubscription.id);
    subscription.initPoint = providerSubscription.init_point;
    await subscription.save();
    return res.status(201).json({ checkoutUrl: subscription.initPoint });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ message: 'Já existe uma assinatura pendente ou ativa.' });
    }
    return next(error);
  }
};

exports.cancelSubscription = async (req, res, next) => {
  try {
    const subscription = await VerificationSubscription.findOne({
      user: req.user._id,
      status: 'authorized',
    }).sort({ createdAt: -1 });
    if (!subscription) {
      return res.status(404).json({ message: 'Nenhuma assinatura ativa foi encontrada.' });
    }
    if (!subscription.providerPreapprovalId) {
      return res.status(409).json({ message: 'A assinatura não possui referência válida no provedor.' });
    }

    let updatedSubscription;
    try {
      await cancelMercadoPagoSubscription(subscription.providerPreapprovalId);
      const providerSubscription = await getMercadoPagoSubscription(subscription.providerPreapprovalId);
      updatedSubscription = await reconcilePreapproval(providerSubscription);
    } catch (error) {
      logger.error('Falha ao cancelar assinatura de verificação', {
        userId: req.user._id.toString(),
        status: error.status,
      });
      return res.status(502).json({ message: 'Não foi possível cancelar a assinatura no Mercado Pago.' });
    }
    const accessUntil = updatedSubscription?.nextPaymentDate;
    const message = accessUntil > new Date()
      ? `Renovação cancelada. Seu selo permanece ativo até ${accessUntil.toLocaleDateString('pt-BR')}.`
      : 'Assinatura cancelada.';
    return res.json({ success: true, message });
  } catch (error) {
    return next(error);
  }
};

exports.handleWebhook = async (req, res, next) => {
  const webhookSecret = process.env.MERCADO_PAGO_WEBHOOK_SECRET;
  if (!webhookSecret) {
    return res.status(503).json({ message: 'Webhook do Mercado Pago não configurado.' });
  }

  const dataId = req.query['data.id'];
  const validation = validateMercadoPagoSignature({
    signature: req.get('x-signature'),
    requestId: req.get('x-request-id'),
    dataId: dataId ? String(dataId) : '',
    secret: webhookSecret,
  });
  if (!validation.isValid) {
    logger.warn({
      timestamp: new Date().toISOString(),
      category: validation.failureCategory,
    });
    return res.status(401).json({ message: 'Assinatura do webhook inválida.' });
  }

  const eventType = req.body?.type || req.query.type || req.query.topic;
  if (eventType === 'payment') {
    try {
      const payment = await getMercadoPagoPayment(String(dataId));
      if (String(payment.id) !== String(dataId)) {
        throw new Error('O ID do pagamento retornado não corresponde à notificação.');
      }
      const purchase = await walletController.reconcilePayment(payment);
      if (!purchase) {
        return res.status(200).json({ received: true, ignored: true });
      }
      return res.status(200).json({ received: true, status: purchase.status });
    } catch (error) {
      if (error.code === 'MERCADO_PAGO_REQUEST_FAILED' && error.status === 404) {
        return res.status(200).json({ received: true, ignored: true });
      }
      logger.error('Falha ao reconciliar pagamento de sopros', {
        providerId: String(dataId),
        status: error.status,
      });
      return next(error);
    }
  }

  if (eventType !== 'subscription_preapproval') {
    return res.status(200).json({ received: true, ignored: true });
  }

  try {
    const providerSubscription = await getMercadoPagoSubscription(String(dataId));
    if (String(providerSubscription.id) !== String(dataId)) {
      throw new Error('O ID da assinatura retornada não corresponde à notificação.');
    }
    const subscription = await reconcilePreapproval(providerSubscription);
    if (!subscription) {
      return res.status(200).json({ received: true, ignored: true });
    }
    return res.status(200).json({ received: true });
  } catch (error) {
    logger.error('Falha ao reconciliar webhook Mercado Pago', {
      providerId: String(dataId),
      status: error.status,
    });
    return next(error);
  }
};

exports.searchUsers = async (req, res, next) => {
  try {
    const search = String(req.query.search || '').trim().toLowerCase();
    if (search.length < 3 || search.length > 20) {
      return res.status(422).json({ message: 'Informe ao menos 3 caracteres do nome de usuário.' });
    }

    const escapedSearch = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const users = await User.find({ username: { $regex: `^${escapedSearch}` } })
      .select('username avatarUrl followersCount timesLeaked verifiedTypes purchasedVerificationExpiresAt')
      .sort({ username: 1 })
      .limit(20)
      .lean();

    return res.json({
      users: users.map(formatVerificationUser),
    });
  } catch (error) {
    return next(error);
  }
};

exports.updateNetworkVerification = async (req, res, next) => {
  try {
    const { action, reason = '' } = req.body || {};
    if (!['grant', 'revoke'].includes(action)) {
      return res.status(422).json({ message: 'Ação de verificação inválida.' });
    }
    if (typeof reason !== 'string' || reason.length > 500) {
      return res.status(422).json({ message: 'A justificativa deve ter no máximo 500 caracteres.' });
    }
    if (action === 'grant' && !reason.trim()) {
      return res.status(422).json({ message: 'Informe a justificativa para conceder o selo.' });
    }

    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ message: 'Usuário não encontrado.' });

    const isVerified = (user.verifiedTypes || []).includes('network');
    const shouldVerify = action === 'grant';
    if (isVerified === shouldVerify) {
      return res.json({ user: formatVerificationUser(user), unchanged: true });
    }

    const update = {
      $push: {
        verificationHistory: {
          type: 'network',
          action,
          actor: req.user._id,
          reason: reason.trim(),
          createdAt: new Date(),
        },
      },
    };
    if (shouldVerify) {
      update.$addToSet = { verifiedTypes: 'network' };
    } else {
      update.$pull = { verifiedTypes: 'network' };
    }

    const updatedUser = await User.findByIdAndUpdate(
      user._id,
      update,
      { returnDocument: 'after', runValidators: true }
    );
    return res.json({ user: formatVerificationUser(updatedUser) });
  } catch (error) {
    return next(error);
  }
};
