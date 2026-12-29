// ============================================================
// BOLHA - REDE SOCIAL EFÊMERA
// Arquivo: services/bubbleService.js
// Propósito: Serviço central de vitalidade (Oxygen Level) e
//            lógica de herança da Mente Coletiva.
// ============================================================

const Bubble = require('../models/Bubble');
const Wallet = require('../models/Wallet');
const logger = require('../utils/logger');
const { receiptExpression } = require('./profileInteractionHistory');
const { confirmedLifetimeGain } = require('../utils/lifetimeGain');
const {
  MAX_REMAINING_LIFETIME_MS,
  withActiveCycle,
  withLiveMutation,
} = require('../utils/bubbleLifecycle');

// ============================================================
// CONSTANTES DO ECOSSISTEMA
// ============================================================
const OXYGEN = {
  MAX_DEFAULT: 100,
  DECAY_RATE_DEFAULT: 2.0833333333, // 100 O₂ representam 48 horas restantes
  INITIAL_LIFETIME_HOURS: 24,
  CRITICAL_THRESHOLD: 0.15,     // 15% — zona crítica
  PROMOTION_BONUS: 20,          // O₂ ganho ao ser promovida de filha a mãe
  PROMOTION_MIN_RATIO: 0.30,    // Mínimo 30% de O₂ para ser promovida
  SOPRO_LIFETIME_MINUTES: 15,
  INJECTION: {
    LIKE: 0.0173611111, // 30 segundos de vida
    COMMENT: 0.0347222222, // 1 minuto de vida
    SOPRO: 0.5208333333, // 15 minutos de vida
    PROMOTION: 20, // ~9h36 de vida (bônus)
  },
  MAX_DEPTH: 5,                  // Profundidade máxima da árvore
};

// ============================================================
// HELPERS DE SINCRONIZAÇÃO ENTRE oxygenLevel E expiresAt
// Fonte da verdade: expiresAt. O oxigênio representa o tempo restante em até 48h.
// ============================================================

/**
 * Recalcula expiresAt a partir do oxygenLevel atual.
 * Deve ser chamado sempre que o oxigênio for alterado.
 * @param {Object} bubble - documento da bolha (mongoose ou POJO)
 */
const syncExpiresAtFromOxygen = (bubble) => {
  const now = new Date();
  const maxOxygen = bubble.maxOxygen || OXYGEN.MAX_DEFAULT;
  const maxHours = MAX_REMAINING_LIFETIME_MS / (60 * 60 * 1000);
  const decayRate = maxOxygen / maxHours;
  bubble.oxygenDecayRate = decayRate;
  const oxygen = Math.max(0, Math.min(bubble.oxygenLevel ?? 0, maxOxygen));

  if (oxygen > 0) {
    const hoursRemaining = oxygen / decayRate;
    bubble.expiresAt = new Date(Math.min(
      now.getTime() + hoursRemaining * 60 * 60 * 1000,
      now.getTime() + MAX_REMAINING_LIFETIME_MS,
    ));
    bubble.oxygenLevel = Math.min(oxygen, Math.max(0, (bubble.expiresAt.getTime() - now.getTime()) / (60 * 60 * 1000) * decayRate));
  } else {
    bubble.expiresAt = now;
  }
  return bubble;
};

/**
 * Recalcula oxygenLevel a partir do expiresAt atual.
 * Deve ser chamado sempre que expiresAt for alterado diretamente (controllers).
 * @param {Object} bubble - documento da bolha (mongoose ou POJO)
 */
const syncOxygenFromExpiresAt = (bubble) => {
  const now = new Date();
  const maxOxygen = bubble.maxOxygen || OXYGEN.MAX_DEFAULT;
  const maxHours = MAX_REMAINING_LIFETIME_MS / (60 * 60 * 1000);
  const decayRate = maxOxygen / maxHours;
  bubble.oxygenDecayRate = decayRate;
  const maxExpiry = new Date(now.getTime() + MAX_REMAINING_LIFETIME_MS);
  if (bubble.expiresAt && new Date(bubble.expiresAt) > maxExpiry) bubble.expiresAt = maxExpiry;

  if (bubble.expiresAt && new Date(bubble.expiresAt).getTime() > now.getTime()) {
    const hoursRemaining = (new Date(bubble.expiresAt).getTime() - now.getTime()) / (1000 * 60 * 60);
    bubble.oxygenLevel = Math.max(0, Math.min(hoursRemaining * decayRate, maxOxygen));
  } else {
    bubble.oxygenLevel = 0;
    bubble.expiresAt = now;
  }
  return bubble;
};

// ============================================================
// 1. calculateVitality — Aplica decaimento sob demanda
// ============================================================

/**
 * Calcula e atualiza o oxygenLevel de uma bolha com base no tempo
 * desde a última verificação (lastOxygenDecayCheck).
 * 
 * Este método é IDEMPOTENTE: pode ser chamado quantas vezes quiser
 * sobre a mesma bolha sem efeitos colaterais duplicados.
 * 
 * @param {Object} bubble - Documento da bolha (mongoose ou POJO com _id)
 * @param {boolean} [save=true] - Se true, persiste as alterações no banco
 * @returns {Object} bubble atualizado com oxygenLevel recalculado
 */
const calculateVitality = async (bubble, save = true) => {
  const now = new Date();
  const maxOxygen = bubble.maxOxygen || OXYGEN.MAX_DEFAULT;
  const maxHours = MAX_REMAINING_LIFETIME_MS / (60 * 60 * 1000);
  const decayRate = maxOxygen / maxHours;
  const maxExpiry = new Date(now.getTime() + MAX_REMAINING_LIFETIME_MS);
  const currentExpiry = bubble.expiresAt ? new Date(bubble.expiresAt) : now;

  bubble.expiresAt = currentExpiry > maxExpiry ? maxExpiry : currentExpiry;
  bubble.oxygenDecayRate = decayRate;
  bubble.oxygenLevel = bubble.expiresAt > now
    ? Math.max(0, Math.min(maxOxygen, ((bubble.expiresAt.getTime() - now.getTime()) / (60 * 60 * 1000)) * decayRate))
    : 0;
  bubble.lastOxygenDecayCheck = now;

  if (save && bubble._id) {
    await Bubble.updateOne({ _id: bubble._id, diedAt: null, expiresAt: currentExpiry }, {
      $set: {
        oxygenLevel: bubble.oxygenLevel,
        lastOxygenDecayCheck: now,
        expiresAt: bubble.expiresAt,
        oxygenDecayRate: decayRate,
      }
    });
  }

  return bubble;
};

// ============================================================
// 2. injectOxygen — Adiciona oxigênio e registra a injeção
// ============================================================

/**
 * Injeta oxigênio em uma bolha a partir de uma interação.
 * 
 * @param {Object} options - Parâmetros da injeção
 * @param {ObjectId} options.bubbleId - ID da bolha alvo
 * @param {ObjectId} options.userId - ID do usuário que realizou a interação
 * @param {string} options.source - 'like' | 'comment' | 'sopro' | 'promotion'
  * @param {number} [options.customAmount] - Quantidade customizada (opcional)
 * @param {boolean} [options.deductFromWallet=false] - Se true, debita 1 da wallet do usuário
 * @param {boolean} [options.applyVipMultiplier=false] - Se true, aplica multiplicador VIP
 * @param {boolean} [options.addToSoprosArray=false] - Se true, adiciona userId ao array sopros (proteção $nin)
 * @returns {Object|null} bubble atualizado ou null se conflito/duplicata
 */
const injectOxygen = async ({
  bubbleId,
  userId,
  source,
  customAmount = null,
  deductFromWallet = false,
  applyVipMultiplier = false,
  addToSoprosArray = false,
  reportLifetimeGain = false,
} = {}) => {
  let amount = customAmount || OXYGEN.INJECTION[source.toUpperCase()] || 0;
  let soproTimeMultiplier = 1;
  if (amount <= 0) {
    logger.warn(`Tentativa de injecao de oxigenio com valor invalido: source=${source}, amount=${amount}`);
    return null;
  }

  if (source === 'sopro') {
    const ownBubble = await Bubble.exists({ _id: bubbleId, author: userId });
    if (ownBubble) {
      const error = new Error('Você não pode usar sopro na sua própria bolha.');
      error.code = 'SELF_SOPRO';
      throw error;
    }
  }

  let walletDebited = false;
  let bubbleUpdated = false;
  let refundAttempted = false;

  const refundWalletDebit = async () => {
    if (!walletDebited || refundAttempted) return;
    refundAttempted = true;

    const refundedWallet = await Wallet.atomicRefund(userId, 1, {
      description: `Estorno de sopro na bolha ${bubbleId}`,
      referenceId: bubbleId,
      referenceModel: 'Bubble',
      metadata: { source },
    });

    if (!refundedWallet) {
      throw new Error(`Não foi possível estornar o débito da wallet para a bolha ${bubbleId}`);
    }

    walletDebited = false;
  };

  try {
    // ============================================================
    // FASE 1: DÉBITO ATÔMICO DA WALLET (se aplicável)
    // ============================================================
    if (deductFromWallet) {
      const wallet = await Wallet.atomicDebit(userId, 1, {
        description: `Sopro na bolha ${bubbleId}`,
        referenceId: bubbleId,
        referenceModel: 'Bubble',
        metadata: { source },
      });

      if (!wallet) {
        const error = new Error('Saldo insuficiente na carteira');
        error.code = 'INSUFFICIENT_WALLET_BALANCE';
        throw error;
      }
      walletDebited = true;

      // Aplica multiplicador VIP se solicitado
      if (applyVipMultiplier && wallet.oxygenMultiplier) {
        if (source === 'sopro') soproTimeMultiplier = wallet.oxygenMultiplier;
        amount = Number((amount * wallet.oxygenMultiplier).toFixed(4));
        logger.debug(`Multiplicador VIP aplicado: ${wallet.oxygenMultiplier}x -> amount=${amount}`);
      }
    }

    // ============================================================
    // FASE 2: DECAIMENTO, INJEÇÃO E VALIDADE EM UMA ÚNICA OPERAÇÃO
    // ============================================================
    const now = new Date();
    const maxOxygenExpression = { $ifNull: ['$maxOxygen', OXYGEN.MAX_DEFAULT] };
    const decayRateExpression = {
      $divide: [maxOxygenExpression, MAX_REMAINING_LIFETIME_MS / (60 * 60 * 1000)],
    };
    const remainingOxygenFromExpiryExpression = {
      $max: [
        0,
        {
          $multiply: [
            { $divide: [{ $subtract: ['$expiresAt', now] }, 60 * 60 * 1000] },
            decayRateExpression,
          ],
        },
      ],
    };
    // O tempo de sopro usa a taxa da própria bolha.
    const injectionAmountExpression = source === 'sopro'
      ? { $multiply: [decayRateExpression, OXYGEN.SOPRO_LIFETIME_MINUTES / 60, soproTimeMultiplier] }
      : amount;
    const oxygenAfterInjectionExpression = {
      $min: [
        maxOxygenExpression,
        { $add: [remainingOxygenFromExpiryExpression, source === 'sopro' && customAmount === null
          ? { $multiply: [maxOxygenExpression, amount / OXYGEN.MAX_DEFAULT] }
          : amount] },
      ],
    };
    const injection = {
      source: deductFromWallet ? 'sopro' : source,
      amount,
      byUser: userId,
      at: now,
      metadata: deductFromWallet ? { deductedFromWallet: true, vipMultiplierApplied: applyVipMultiplier } : {},
    };

    // Barreira de segurança: só atualiza se a bolha estiver viva e
    // se o usuário ainda não soprou (quando addToSoprosArray=true).
    const matchFilter = withLiveMutation({
      _id: bubbleId,
      expiresAt: { $gt: now },
    });

    // Um sopro não pode consumir saldo quando o contador já está no teto.
    if (source === 'sopro') {
      matchFilter.$expr = {
        $lt: ['$expiresAt', { $add: [now, MAX_REMAINING_LIFETIME_MS] }],
      };
    }

    if (addToSoprosArray) {
      matchFilter.sopros = { $nin: [userId] };
    }
    if (source === 'sopro') {
      matchFilter.author = { $ne: userId };
    }

    const updatePipeline = [
      {
        $set: {
          oxygenLevel: oxygenAfterInjectionExpression,
          lastOxygenDecayCheck: now,
          oxygenDecayRate: decayRateExpression,
          expiresAt: source === 'sopro'
            ? { $min: [{ $add: [now, MAX_REMAINING_LIFETIME_MS] }, { $add: ['$expiresAt', Math.round(OXYGEN.SOPRO_LIFETIME_MINUTES * 60000 * soproTimeMultiplier)] }] }
            : {
            $cond: [
              { $gt: [oxygenAfterInjectionExpression, 0] },
              {
                $min: [
                  { $add: [now, MAX_REMAINING_LIFETIME_MS] },
                  {
                    $add: [now, {
                      $multiply: [
                        { $divide: [oxygenAfterInjectionExpression, decayRateExpression] },
                        60 * 60 * 1000,
                      ],
                    }],
                  },
                ],
              },
              now,
            ],
          },
          oxygenInjections: {
            $concatArrays: [
              { $ifNull: ['$oxygenInjections', []] },
              source === 'sopro' && customAmount === null
                ? [{ $mergeObjects: [{ $literal: injection }, { amount: { $multiply: [maxOxygenExpression, amount / OXYGEN.MAX_DEFAULT] } }] }]
                : { $literal: [injection] },
            ],
          },
          ...(addToSoprosArray && {
            sopros: {
              $setUnion: [
                { $ifNull: ['$sopros', []] },
                { $literal: [userId] },
              ],
            },
          }),
          ...(source === 'sopro' && {
            profileReceipts: receiptExpression('sopros', { actor: userId, id: userId }),
          }),
        },
      },
    ];

    const updatedBubble = await Bubble.findOneAndUpdate(
      matchFilter,
      updatePipeline,
      { returnDocument: reportLifetimeGain ? 'before' : 'after', updatePipeline: true }
    );

    // Se retornou null, a condição $nin falhou → usuário já soprou
    if (!updatedBubble) {
      if (addToSoprosArray) {
        logger.warn('Conflito de sopro (duplicata):', { userId, bubbleId });
      }
      await refundWalletDebit();
      if (source === 'sopro' && addToSoprosArray) {
        const currentBubble = await Bubble.findById(bubbleId).select('expiresAt sopros diedAt').lean();
        const isDuplicate = currentBubble?.sopros?.some((id) => id.toString() === userId.toString());
        const isAtCap = currentBubble
          && !currentBubble.diedAt
          && currentBubble.expiresAt > now
          && currentBubble.expiresAt.getTime() >= now.getTime() + MAX_REMAINING_LIFETIME_MS;
        if (isAtCap && !isDuplicate) {
          const error = new Error('Esta bolha já está com 48 horas restantes. Aguarde o contador baixar para usar um sopro.');
          error.code = 'LIFETIME_AT_CAP';
          error.statusCode = 409;
          throw error;
        }
      }
      return null;
    }
    bubbleUpdated = true;

    if (reportLifetimeGain) {
      const maxOxygen = updatedBubble.maxOxygen || OXYGEN.MAX_DEFAULT;
      const decayRate = maxOxygen / (MAX_REMAINING_LIFETIME_MS / 3600000);
      const addedOxygen = source === 'sopro' && customAmount === null
        ? maxOxygen * amount / OXYGEN.MAX_DEFAULT : amount;
      const requestedMs = addedOxygen / decayRate * 3600000;
      const lifetimeAddedMs = confirmedLifetimeGain(updatedBubble.expiresAt, now, requestedMs);
      return { bubble: await Bubble.findById(bubbleId), lifetimeAddedMs };
    }

    return updatedBubble;
  } catch (error) {
    if (walletDebited && !bubbleUpdated) {
      try {
        await refundWalletDebit();
      } catch (refundError) {
        logger.error('Falha ao estornar débito da wallet:', {
          userId,
          bubbleId,
          error: refundError.message,
        });
        throw refundError;
      }
    }
    if (error.code === 'INSUFFICIENT_WALLET_BALANCE') {
      logger.warn('Saldo insuficiente na wallet para sopro:', { userId, bubbleId });
    } else {
      logger.error('Erro ao injetar oxigenio:', { bubbleId, userId, source, error: error.message });
    }
    throw error;
  }
};

// ============================================================
// 3. handleBubbleDeath — Morte com herança recursiva (Fila)
// ============================================================

/**
 * Processa a morte de uma bolha e decide o destino das filhas.
 * Usa uma fila (array como work queue) em vez de recursão direta
 * para evitar estouro de pilha em árvores profundas.
 * 
 * @param {ObjectId} deadBubbleId - ID da bolha que morreu
 * @param {Object} [io] - Instância do Socket.io para notificações
 * @param {Set} [processedIds] - Conjunto de IDs já processados (evita loops)
 * @returns {Object} Resultado com promoções e mortes
 */
const handleBubbleDeath = async (deadBubbleId, io = null, processedIds = new Set()) => {
  // Fila de processamento: { bubbleId, depth, expectedParent }
  const queue = [{ bubbleId: deadBubbleId, depth: 0 }];
  const result = {
    promoted: [],
    dead: [],
    totalProcessed: 0,
  };

  while (queue.length > 0) {
    const current = queue.shift();

    // Evita processar o mesmo ID duas vezes
    if (processedIds.has(current.bubbleId.toString())) continue;
    processedIds.add(current.bubbleId.toString());

    // Busca a bolha atual com suas filhas
    const currentBubble = await Bubble.findById(current.bubbleId)
      .select('oxygenLevel maxOxygen depthLevel author hasLeaked parentBubble topicGroupId expiresAt')
      .lean();

    if (!currentBubble) continue;

    // Morte e vazamento são estados independentes.
    if (currentBubble.oxygenLevel <= 0 || current.depth > 0) {
      const diedAt = new Date();
      const deathFilter = { _id: current.bubbleId, diedAt: null };
      if (current.depth === 0) {
        // Não encerra uma bolha raiz que tenha sido salva por uma interação
        // simultânea à varredura de vitalidade.
        deathFilter.expiresAt = { $lte: diedAt };
      } else if (current.expectedParent) {
        // A árvore pode ser reorganizada entre a leitura e o processamento.
        deathFilter.parentBubble = current.expectedParent;
      }

      // O relógio da retenção começa na expiração real, mesmo após o servidor dormir.
      const deathTime = { $min: ['$expiresAt', diedAt] };
      const deathClaim = await Bubble.updateOne(deathFilter, [{ $set: {
        oxygenLevel: 0, diedAt: deathTime, expiresAt: deathTime,
      } }], { updatePipeline: true });
      if (deathClaim.modifiedCount === 0) continue;
      result.dead.push(current.bubbleId);

      // Notifica quem está acompanhando a bolha; vazamento e morte seguem separados.
      if (io) {
        const deathPayload = {
          bubbleId: current.bubbleId,
          diedAt: new Date(Math.min(currentBubble.expiresAt.getTime(), diedAt.getTime())),
          message: 'Esta bolha morreu por falta de conversa.',
        };
        io.to(current.bubbleId.toString()).emit('bubble_died', deathPayload);
      }

      // Busca as FILHAS desta bolha e adiciona na fila
      const children = await Bubble.find(withActiveCycle({
        parentBubble: current.bubbleId,
        oxygenLevel: { $gt: 0 },
      }))
        .select('_id oxygenLevel maxOxygen depthLevel topicGroupId commentsCount oxygenDecayRate')
        .lean();

      const topicChildren = currentBubble.topicGroupId
        ? children.filter((child) => String(child.topicGroupId) === String(currentBubble.topicGroupId))
        : [];
      const nextTopicMother = topicChildren
        .filter((child) => child.oxygenLevel / (child.maxOxygen || OXYGEN.MAX_DEFAULT) > OXYGEN.PROMOTION_MIN_RATIO)
        .sort((a, b) => (b.commentsCount || 0) - (a.commentsCount || 0))[0];

      for (const child of children) {
        if (processedIds.has(child._id.toString())) continue;

        const isSameTopic = currentBubble.topicGroupId &&
          String(child.topicGroupId) === String(currentBubble.topicGroupId);
        if (isSameTopic && nextTopicMother && String(child._id) !== String(nextTopicMother._id)) {
          await Bubble.findOneAndUpdate(withLiveMutation({
            _id: child._id, parentBubble: current.bubbleId,
          }), {
            $set: { parentBubble: nextTopicMother._id, depthLevel: 1 },
          });
          continue;
        }

        const childOxygen = child.oxygenLevel || 0;
        const childMaxOxygen = child.maxOxygen || OXYGEN.MAX_DEFAULT;
        const oxygenRatio = childMaxOxygen > 0 ? childOxygen / childMaxOxygen : 0;

        // Critério de promoção: oxigênio > 30% da capacidade
        if (oxygenRatio > OXYGEN.PROMOTION_MIN_RATIO) {
          // PROMOÇÃO: filha vira mãe independente
          const promotionBonus = OXYGEN.INJECTION.PROMOTION;
          const newOxygen = Math.min(childMaxOxygen, childOxygen + promotionBonus);

          // Recalcula expiresAt a partir do novo oxygenLevel (sincronização vitalidade)
          const childDecayRate = child.oxygenDecayRate || OXYGEN.DECAY_RATE_DEFAULT;
          const childExpiresAt = newOxygen > 0
            ? new Date(Date.now() + (newOxygen / childDecayRate) * 60 * 60 * 1000)
            : new Date();

          const promoted = await Bubble.updateOne(withLiveMutation({ _id: child._id, parentBubble: current.bubbleId }), {
            $set: {
              parentBubble: null,
              parentBubbleAuthor: null,
              isOrphan: true,
              promotedFromChild: true,
              depthLevel: 0,
              oxygenLevel: newOxygen,
              expiresAt: childExpiresAt,
              lastOxygenDecayCheck: new Date(),
            },
            $push: {
              inheritanceChain: {
                originalParent: current.bubbleId,
                promotedAt: new Date(),
                inheritedOxygenAtPromotion: childOxygen,
              },
              oxygenInjections: {
                source: 'promotion',
                amount: promotionBonus,
                byUser: null,
                at: new Date(),
              },
            },
          });
          if (!promoted.modifiedCount) continue;
          result.promoted.push(child._id);

          if (io) {
            io.to(child._id.toString()).emit('bubble_promoted', {
              bubbleId: child._id,
              oxygenLevel: newOxygen,
              expiresAt: childExpiresAt,
              message: '🆙 Sua bolha sobreviveu à mãe e agora é independente! +20 de oxigênio.',
            });
          }
        } else {
          // MORTE EM CASCATA: coloca na fila para processar
          queue.push({
            bubbleId: child._id,
            depth: current.depth + 1,
            expectedParent: current.bubbleId,
          });
        }
      }
    }

    result.totalProcessed = processedIds.size;
  }

  logger.info(`Morte processada para bolha ${deadBubbleId}: ${result.promoted.length} promocoes, ${result.dead.length} mortes.`);
  return result;
};

// ============================================================
// 4. checkAndProcessExpiredBubbles — Varredura de expiradas
// ============================================================

/**
 * Varre todas as bolhas com oxygenLevel <= 0 e hasLeaked = false,
 * e processa a morte com herança para cada uma.
 * Chamado periodicamente pelo job.
 * 
 * @param {Object} [io] - Instância do Socket.io
 * @param {number} [batchSize=100] - Tamanho do lote de processamento
 * @returns {Object} Resultado agregado
 */
const checkAndProcessExpiredBubbles = async (io = null, batchSize = 100) => {
  const aggregatedResult = {
    promoted: [],
    dead: [],
    totalProcessed: 0,
    batches: 0,
  };

  try {
    // Mantém o oxigênio sincronizado com expiresAt. O limite é renovável: agora+48h.
    const now = new Date();
    const staleCheckBefore = new Date(now.getTime() - 60000);
    const maxOxygenExpression = { $ifNull: ['$maxOxygen', OXYGEN.MAX_DEFAULT] };
    const decayRateExpression = {
      $divide: [maxOxygenExpression, MAX_REMAINING_LIFETIME_MS / (60 * 60 * 1000)],
    };
    const bulkDecayResult = await Bubble.updateMany(
      {
        diedAt: null,
        expiresAt: { $gt: now },
        $or: [
          { lastOxygenDecayCheck: { $lt: staleCheckBefore } },
          { lastOxygenDecayCheck: { $exists: false } },
        ],
      },
      [
        {
          $set: {
            maxOxygen: maxOxygenExpression,
            oxygenDecayRate: decayRateExpression,
            oxygenLevel: {
              $min: [
                maxOxygenExpression,
                {
                  $max: [
                    0,
                    {
                      $multiply: [
                        { $divide: [{ $subtract: ['$expiresAt', now] }, 3600000] },
                        decayRateExpression,
                      ],
                    },
                  ],
                },
              ],
            },
            lastOxygenDecayCheck: now,
          },
        },
      ],
      { updatePipeline: true }
    );

    await Bubble.updateMany(
      { diedAt: null, expiresAt: { $lte: now }, oxygenLevel: { $gt: 0 } },
      { $set: { oxygenLevel: 0, lastOxygenDecayCheck: now } }
    );

    logger.info(`Decaimento em massa aplicado para ${bulkDecayResult.modifiedCount} bolhas.`);

    // expiresAt é a fonte da verdade da vida; O₂ é apenas sua representação visual.
    while (true) {
      const deadBubbles = await Bubble.find({
        diedAt: null,
        expiresAt: { $lte: now },
      })
        .select('_id')
        .limit(batchSize)
        .lean();

      if (deadBubbles.length === 0) break;

      const processedIds = new Set();
      for (const dead of deadBubbles) {
        const result = await handleBubbleDeath(dead._id, io, processedIds);
        aggregatedResult.promoted.push(...result.promoted);
        aggregatedResult.dead.push(...result.dead);
        aggregatedResult.totalProcessed += result.totalProcessed;
        aggregatedResult.batches++;
      }

    }

    logger.info(`Varredura de expiradas concluida: ${aggregatedResult.dead.length} mortas, ${aggregatedResult.promoted.length} promocoes.`);
  } catch (error) {
    logger.error('Erro na varredura de bolhas expiradas:', { error: error.message, stack: error.stack });
  }

  return aggregatedResult;
};

// ============================================================
// EXPORTS
// ============================================================

module.exports = {
  OXYGEN,
  calculateVitality,
  injectOxygen,
  syncExpiresAtFromOxygen,
  syncOxygenFromExpiresAt,
  handleBubbleDeath,
  checkAndProcessExpiredBubbles,
};
