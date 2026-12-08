// ============================================================
// BOLHA - REDE SOCIAL EFÊMERA
// Arquivo: models/Wallet.js
// Propósito: Modelo de Carteira de Usuário para Economia Interna.
//            Gerencia saldo de sopros, status VIP, multiplicadores
//            e histórico de transações com consistência atômica.
// ============================================================

const mongoose = require('mongoose');

// ============================================================
// SUB-SCHEMA: TRANSAÇÃO INDIVIDUAL (Audit Trail)
// ============================================================
const transactionSchema = new mongoose.Schema({
  type: {
    type: String,
    enum: ['purchase', 'consumption', 'bonus', 'refund', 'admin_adjustment'],
    required: [true, 'Tipo de transacao obrigatorio'],
  },
  amount: {
    type: Number,
    required: [true, 'Valor da transacao obrigatorio'],
  },
  balanceBefore: {
    type: Number,
    required: true,
  },
  balanceAfter: {
    type: Number,
    required: true,
  },
  description: {
    type: String,
    trim: true,
    maxlength: 200,
    default: '',
  },
  referenceId: {
    type: mongoose.Schema.Types.ObjectId,
    default: null,
  },
  referenceModel: {
    type: String,
    enum: ['Bubble', 'User', 'Purchase', null],
    default: null,
  },
  metadata: {
    type: mongoose.Schema.Types.Mixed,
    default: {},
  },
}, {
  timestamps: { createdAt: 'createdAt', updatedAt: false },
  _id: false, // Evita _id desnecessário em subdocumentos históricos
});

// ============================================================
// SCHEMA PRINCIPAL: WALLET
// ============================================================
const walletSchema = new mongoose.Schema({
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    unique: true,
    index: true,
  },

  // ============================================================
  // SALDO E ECONOMIA
  // ============================================================
  balance: {
    type: Number,
    default: 0,
    min: [0, 'Saldo nao pode ser negativo'],
    validate: {
      validator: function (v) { return v >= 0; },
      message: 'Saldo invalido: nao pode ser negativo',
    },
  },
  lifetimePurchased: {
    type: Number,
    default: 0,
    min: 0,
  },
  lifetimeConsumed: {
    type: Number,
    default: 0,
    min: 0,
  },

  // ============================================================
  // STATUS VIP E MULTIPLICADORES
  // ============================================================
  vipStatus: {
    type: String,
    enum: ['none', 'bronze', 'silver', 'gold'],
    default: 'none',
  },
  vipExpiresAt: {
    type: Date,
    default: null,
  },
  vipActivatedAt: {
    type: Date,
    default: null,
  },

  // Multiplicador de oxigênio por nível VIP
  // none = 1.0, bronze = 1.2, silver = 1.5, gold = 2.0
  oxygenMultiplier: {
    type: Number,
    default: 1.0,
    min: 1.0,
    max: 3.0,
  },

  // Limite diário de sopros (ajustado por VIP)
  // padrão = 2, bronze = 5, silver = 10, gold = 999 (ilimitado)
  dailySoproLimit: {
    type: Number,
    default: 2,
    min: 0,
    max: 999,
  },

  // ============================================================
  // HISTÓRICO DE TRANSAÇÕES (Audit Trail)
  // ============================================================
  transactionHistory: {
    type: [transactionSchema],
    default: [],
  },
}, {
  timestamps: true,
  toJSON: { virtuals: true },
  toObject: { virtuals: true },
});

// ============================================================
// ÍNDICES DE PERFORMANCE
// ============================================================
// Índice composto para consultas de VIP ativos
walletSchema.index({ vipStatus: 1, vipExpiresAt: 1 });

// Índice para auditoria: transações recentes por usuário
walletSchema.index({ 'transactionHistory.createdAt': -1 });

// ============================================================
// MÉTODOS DE INSTÂNCIA
// ============================================================

/**
 * Verifica se o VIP está ativo e não expirou.
 * Se expirou, rebaixa automaticamente para 'none'.
 */
walletSchema.methods.isVipActive = function () {
  if (this.vipStatus === 'none') return false;
  if (!this.vipExpiresAt) return false;
  if (new Date() > this.vipExpiresAt) {
    // Expirou — rebaixar (não salvamos aqui, apenas retornamos false)
    return false;
  }
  return true;
};

/**
 * Retorna o limite diário de sopros efetivo (considerando VIP).
 */
walletSchema.methods.getEffectiveDailyLimit = function () {
  if (this.isVipActive()) {
    return this.dailySoproLimit;
  }
  return 2; // Padrão para não VIP
};

/**
 * Retorna o multiplicador de oxigênio efetivo.
 */
walletSchema.methods.getEffectiveMultiplier = function () {
  if (this.isVipActive()) {
    return this.oxygenMultiplier;
  }
  return 1.0;
};

/**
 * Adiciona uma transação ao histórico com atomicidade.
 * Este método NÃO salva — apenas monta o objeto.
 */
walletSchema.methods.addTransaction = function ({
  type, amount, description, referenceId, referenceModel, metadata,
}) {
  const balanceBefore = this.balance;
  const balanceAfter = balanceBefore + amount;

  this.transactionHistory.push({
    type,
    amount,
    balanceBefore: Math.max(0, balanceBefore),
    balanceAfter: Math.max(0, balanceAfter),
    description: description || '',
    referenceId: referenceId || null,
    referenceModel: referenceModel || null,
    metadata: metadata || {},
    createdAt: new Date(),
  });

  return { balanceBefore, balanceAfter };
};

// ============================================================
// MÉTODOS ESTÁTICOS (Operações Atômicas)
// ============================================================

/**
 * Débito atômico de sopro da wallet.
 * Só executa se balance >= cost. Retorna null se saldo insuficiente.
 *
 * @param {ObjectId} userId - ID do usuário
 * @param {number} cost - Quantidade a debitar (padrão: 1)
 * @param {Object} transactionMeta - Metadados da transação
 * @returns {Object|null} Wallet atualizada ou null
 */
walletSchema.statics.atomicDebit = async function (userId, cost = 1, transactionMeta = {}) {
  // REFATORADO: Operação verdadeiramente atômica usando $set com campos calculados
  // Em vez de uma segunda query para corrigir balanceBefore/balanceAfter,
  // usamos o pipeline de agregação do MongoDB (findOneAndUpdate com pipeline)
  // que permite calcular valores com $addFields antes de persistir.
  const now = new Date();
  const description = transactionMeta.description || 'Consumo de sopro';
  const balanceBefore = '$balance';
  const balanceAfter = { $subtract: [balanceBefore, cost] };

  const wallet = await this.findOneAndUpdate(
    {
      user: userId,
      balance: { $gte: cost },
    },
    [{
      $set: {
        balance: balanceAfter,
        lifetimeConsumed: {
          $add: [{ $ifNull: ['$lifetimeConsumed', 0] }, cost],
        },
        transactionHistory: {
          $concatArrays: [
            { $ifNull: ['$transactionHistory', []] },
            [{
              $mergeObjects: [
                {
                  $literal: {
                    type: 'consumption',
                    amount: -cost,
                    description,
                    referenceId: transactionMeta.referenceId || null,
                    referenceModel: transactionMeta.referenceModel || null,
                    metadata: transactionMeta.metadata || {},
                    createdAt: now,
                  },
                },
                {
                  balanceBefore,
                  balanceAfter,
                },
              ],
            }],
          ],
        },
      },
    }],
    {
      returnDocument: 'after',
      select: 'balance lifetimeConsumed transactionHistory',
      updatePipeline: true,
    }
  );

  return wallet; // Retorna null se saldo insuficiente
};

/**
 * Estorna um débito compensatório sem contabilizá-lo como nova compra.
 */
walletSchema.statics.atomicRefund = async function (userId, cost = 1, transactionMeta = {}) {
  if (cost <= 0) {
    throw new Error('Valor do estorno deve ser positivo');
  }

  const now = new Date();
  const compensationId = new mongoose.Types.ObjectId();
  const description = transactionMeta.description || 'Estorno de sopro';
  const metadata = {
    ...(transactionMeta.metadata || {}),
    compensationId,
  };

  return this.findOneAndUpdate(
    {
      user: userId,
      lifetimeConsumed: { $gte: cost },
    },
    [
      {
        $set: {
          balance: { $add: [{ $ifNull: ['$balance', 0] }, cost] },
          lifetimeConsumed: { $subtract: ['$lifetimeConsumed', cost] },
          transactionHistory: {
            $concatArrays: [
              { $ifNull: ['$transactionHistory', []] },
              [{
                $literal: {
                  type: 'refund',
                  amount: cost,
                  balanceBefore: null,
                  balanceAfter: null,
                  description,
                  referenceId: transactionMeta.referenceId || null,
                  referenceModel: transactionMeta.referenceModel || null,
                  metadata,
                  createdAt: now,
                },
              }],
            ],
          },
        },
      },
      {
        $set: {
          transactionHistory: {
            $map: {
              input: '$transactionHistory',
              as: 'transaction',
              in: {
                $mergeObjects: [
                  '$$transaction',
                  {
                    $cond: {
                      if: { $eq: ['$$transaction.metadata.compensationId', compensationId] },
                      then: {
                        balanceBefore: { $subtract: ['$balance', cost] },
                        balanceAfter: '$balance',
                      },
                      else: {},
                    },
                  },
                ],
              },
            },
          },
        },
      },
    ],
    {
      returnDocument: 'after',
      select: 'balance lifetimeConsumed transactionHistory',
      updatePipeline: true,
    }
  );
};

/**
 * Crédito atômico na wallet (compra, bônus, admin).
 *
 * @param {ObjectId} userId - ID do usuário
 * @param {number} amount - Quantidade a creditar
 * @param {Object} transactionMeta - Metadados da transação
 * @returns {Object} Wallet atualizada
 */
walletSchema.statics.atomicCredit = async function (userId, amount, transactionMeta = {}) {
  if (amount <= 0) {
    throw new Error('Valor do credito deve ser positivo');
  }

  const now = new Date();
  const idempotencyKey = transactionMeta.idempotencyKey;
  const balanceBefore = { $ifNull: ['$balance', 0] };
  const filter = { user: userId };
  if (idempotencyKey) {
    filter.$nor = [{
      transactionHistory: {
        $elemMatch: { 'metadata.idempotencyKey': idempotencyKey },
      },
    }];
  }

  let wallet;
  try {
    wallet = await this.findOneAndUpdate(
      filter,
      [
        {
          $set: {
            balance: { $add: [balanceBefore, amount] },
            lifetimePurchased: {
              $add: [{ $ifNull: ['$lifetimePurchased', 0] }, amount],
            },
            lifetimeConsumed: { $ifNull: ['$lifetimeConsumed', 0] },
            vipStatus: { $ifNull: ['$vipStatus', 'none'] },
            vipExpiresAt: { $ifNull: ['$vipExpiresAt', null] },
            vipActivatedAt: { $ifNull: ['$vipActivatedAt', null] },
            oxygenMultiplier: { $ifNull: ['$oxygenMultiplier', 1] },
            dailySoproLimit: { $ifNull: ['$dailySoproLimit', 2] },
            createdAt: { $ifNull: ['$createdAt', now] },
            updatedAt: now,
            transactionHistory: {
              $concatArrays: [
                { $ifNull: ['$transactionHistory', []] },
                [{
                  $mergeObjects: [
                    {
                      $literal: {
                        type: transactionMeta.type || 'purchase',
                        amount,
                        description: transactionMeta.description || 'Credito na carteira',
                        referenceId: transactionMeta.referenceId || null,
                        referenceModel: transactionMeta.referenceModel || null,
                        metadata: {
                          ...(transactionMeta.metadata || {}),
                          ...(idempotencyKey ? { idempotencyKey } : {}),
                        },
                        createdAt: now,
                      },
                    },
                    {
                      balanceBefore,
                      balanceAfter: { $add: [balanceBefore, amount] },
                    },
                  ],
                }],
              ],
            },
          },
        },
      ],
      {
        returnDocument: 'after',
        upsert: true,
        select: 'balance lifetimePurchased transactionHistory',
        updatePipeline: true,
      }
    );
  } catch (error) {
    if (!idempotencyKey || error.code !== 11000) throw error;
    const alreadyCredited = await this.exists({
      user: userId,
      transactionHistory: {
        $elemMatch: { 'metadata.idempotencyKey': idempotencyKey },
      },
    });
    if (alreadyCredited) return null;
    throw error;
  }

  if (!wallet && idempotencyKey) {
    const alreadyCredited = await this.exists({
      user: userId,
      transactionHistory: {
        $elemMatch: { 'metadata.idempotencyKey': idempotencyKey },
      },
    });
    if (alreadyCredited) return null;
  }

  return wallet;
};

/**
 * Aplica ou atualiza o status VIP de um usuário.
 */
walletSchema.statics.applyVipStatus = async function (userId, vipLevel, durationDays = 30) {
  const vipConfig = {
    bronze: { multiplier: 1.2, dailyLimit: 5 },
    silver: { multiplier: 1.5, dailyLimit: 10 },
    gold: { multiplier: 2.0, dailyLimit: 999 },
  };

  const config = vipConfig[vipLevel];
  if (!config) {
    throw new Error(`Nivel VIP invalido: ${vipLevel}`);
  }

  const expiresAt = new Date(Date.now() + durationDays * 24 * 60 * 60 * 1000);

  const wallet = await this.findOneAndUpdate(
    { user: userId },
    {
      $set: {
        vipStatus: vipLevel,
        vipExpiresAt: expiresAt,
        vipActivatedAt: new Date(),
        oxygenMultiplier: config.multiplier,
        dailySoproLimit: config.dailyLimit,
      },
      $push: {
        transactionHistory: {
          type: 'bonus',
          amount: 0,
          balanceBefore: null,
          balanceAfter: null,
          description: `VIP ${vipLevel.toUpperCase()} ativado por ${durationDays} dias`,
          referenceModel: 'User',
          referenceId: userId,
          metadata: { vipLevel, durationDays, expiresAt },
          createdAt: new Date(),
        },
      },
    },
    { returnDocument: 'after', upsert: true }
  );

  return wallet;
};

// ============================================================
// EXPORT
// ============================================================
const Wallet = mongoose.model('Wallet', walletSchema);
module.exports = Wallet;
