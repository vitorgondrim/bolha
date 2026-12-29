// ============================================================
// BOLHA - REDE SOCIAL EFÊMERA
// Arquivo: models/Bubble.js
// Propósito: Definição de Estrutura e Índices de Alta Concorrência (Sênior)
//            Atualizado: Campos do sistema Mente Coletiva (Oxygen Level,
//            Hierarquia, Herança e Agrupamento Visual)
// ============================================================

const mongoose = require('mongoose');

// ============================================================
// SUB-SCHEMA: COMENTÁRIO (Injetado)
// ============================================================
const commentSchema = new mongoose.Schema({
  // Ausente nos comentários antigos, que continuam sendo comentários de raiz.
  parentCommentId: { type: mongoose.Schema.Types.ObjectId, default: null },
  author: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'User', 
    required: true 
  },
  text: { 
    type: String, 
    required: true, 
    trim: true,
    maxlength: 280
  },
  isHiddenByModeration: {
    type: Boolean,
    default: false,
  },
  hiddenAt: {
    type: Date,
    default: null,
  },
  hiddenBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null,
  },
  createdAt: { 
    type: Date, 
    default: Date.now 
  }
});

// ============================================================
// SUB-SCHEMA: REGISTRO DE HERANÇA (Promoção)
// ============================================================
const inheritanceRecordSchema = new mongoose.Schema({
  originalParent: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Bubble',
    required: true,
  },
  promotedAt: {
    type: Date,
    default: Date.now,
  },
  inheritedOxygenAtPromotion: {
    type: Number,
    required: true,
  },
}, { _id: false });

// ============================================================
// SUB-SCHEMA: INJEÇÃO DE OXIGÊNIO
// ============================================================
const oxygenInjectionSchema = new mongoose.Schema({
  source: {
    type: String,
    enum: ['like', 'comment', 'sopro', 'promotion'],
    required: true,
  },
  amount: {
    type: Number,
    required: true,
  },
  byUser: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null,
  },
  at: {
    type: Date,
    default: Date.now,
  },
  metadata: {
    type: mongoose.Schema.Types.Mixed,
    default: {},
  },
}, { _id: false });

// ============================================================
// SUB-SCHEMA: VETOR DE SIMILARIDADE TEMÁTICA
// ============================================================
const subjectVectorSchema = new mongoose.Schema({
  keyword: { type: String },
  weight: { type: Number },
}, { _id: false });

// ============================================================
// SCHEMA PRINCIPAL: BOLHA
// ============================================================
const bubbleSchema = new mongoose.Schema({
  // --- CAMPOS ORIGINAIS (preservados) ---
  title: {
    type: String,
    required: [true, 'O título é obrigatório'],
    trim: true,
    maxlength: 60,
  },
  subject: {
    type: String,
    trim: true,
    maxlength: 80,
    default: 'Geral',
  },
  content: {
    type: String,
    required: [true, 'O conteúdo é obrigatório'],
    trim: true,
    maxlength: 500,
  },
  mediaUrl: {
    type: String,
    trim: true,
    default: null,
  },
  mediaBinding: { type: mongoose.Schema.Types.Mixed, select: false },
  mediaType: {
    type: String,
    enum: ['image', 'gif', null],
    default: null,
  },
  author: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  expiresAt: {
    type: Date,
    default: () => new Date(Date.now() + 24 * 60 * 60 * 1000),
  },
  cycleStartedAt: {
    type: Date,
    default: null,
  },
  cycleExpiresAt: {
    type: Date,
    default: null,
  },
  likes: [{ 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'User' 
  }],
  poppedBy: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
  }],
  popCount: {
    type: Number,
    default: 0,
  },
  dislikes: [{ 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'User' 
  }],
  sopros: [{ 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'User' 
  }],
  comments: [commentSchema],
  // Durable receipts are written with the interaction, then copied to profile history.
  profileReceipts: {
    type: [{ _id: false, kind: { type: String, enum: ['likes', 'sopros', 'comments'] }, key: String }],
    default: undefined,
    select: false,
  },
  profileReceiptsArchivedCount: { type: Number, default: 0, select: false },
  // Coordena a retenção com denúncias e tentativas repetidas de limpeza.
  retentionHolds: { type: [mongoose.Schema.Types.ObjectId], default: undefined, select: false },
  purgeStartedAt: { type: Date, default: null, select: false },
  commentsCount: {
    type: Number,
    default: 0,
    min: 0,
  },
  hiddenCommentsCount: {
    type: Number,
    default: 0,
    min: 0,
  },
  lastCommentAtByAuthor: {
    type: Map,
    of: Date,
    default: undefined,
    select: false,
  },
  isAnonymous: { 
    type: Boolean, 
    default: false 
  },
  parentBubble: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'Bubble', 
    default: null 
  },
  topicGroupId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Bubble',
    default: null,
  },
  hasLeaked: { 
    type: Boolean, 
    default: false 
  },
  leakAudienceWavesSent: {
    type: Number,
    default: 0,
    min: 0,
    max: 5,
  },
  lastLeakAudienceWaveAt: {
    type: Date,
    default: null,
  },
  diedAt: {
    type: Date,
    default: null,
  },
  isHiddenByModeration: {
    type: Boolean,
    default: false,
  },
  hiddenAt: {
    type: Date,
    default: null,
  },
  hiddenBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null,
  },

  // ============================================================
  // NOVOS CAMPOS: HIERARQUIA (Mente Coletiva)
  // ============================================================
  parentBubbleAuthor: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null,
  },
  depthLevel: {
    type: Number,
    default: 0,
    min: 0,
    max: 5,
  },
  inheritanceChain: {
    type: [inheritanceRecordSchema],
    default: [],
  },
  isOrphan: {
    type: Boolean,
    default: false,
  },
  promotedFromChild: {
    type: Boolean,
    default: false,
  },

  // ============================================================
  // NOVOS CAMPOS: VITALIDADE (Oxygen Level)
  // ============================================================
  oxygenLevel: {
    type: Number,
    default: 50,
    min: 0,
    max: 1000,
  },
  maxOxygen: {
    type: Number,
    default: 100,
    min: 1,
    max: 1000,
  },
  oxygenDecayRate: {
    type: Number,
    default: 2.0833333333,
    min: 0.5,
    max: 50,
  },
  lastOxygenDecayCheck: {
    type: Date,
    default: Date.now,
  },
  oxygenInjections: {
    type: [oxygenInjectionSchema],
    default: [],
  },

  // ============================================================
  // NOVOS CAMPOS: AGRUPAMENTO VISUAL
  // ============================================================
  gravityCenter: {
    x: { type: Number, default: 0 },
    y: { type: Number, default: 0 },
  },
  subjectVector: {
    type: [subjectVectorSchema],
    default: [],
  },

}, { 
  timestamps: true,
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

// ============================================================
// PROPRIEDADES VIRTUAIS
// ============================================================
bubbleSchema.virtual('likeCount').get(function() { return this.likes?.length || 0; });
bubbleSchema.virtual('dislikeCount').get(function() { return this.dislikes?.length || 0; });
bubbleSchema.virtual('soproCount').get(function() { return this.sopros?.length || 0; });
bubbleSchema.virtual('commentCount').get(function() {
  return this.commentsCount ?? this.comments?.length ?? 0;
});
bubbleSchema.virtual('oxygenPercentage').get(function() {
  if (!this.maxOxygen || this.maxOxygen <= 0) return 0;
  return Math.round((this.oxygenLevel / this.maxOxygen) * 100);
});
bubbleSchema.virtual('isCritical').get(function() {
  return this.oxygenPercentage <= 15;
});
bubbleSchema.virtual('isDead').get(function() {
  return Boolean(this.diedAt) || this.oxygenLevel <= 0;
});

// ============================================================
// ÍNDICES DE PERFORMANCE
// ============================================================
// Índice composto para feed principal (raízes ativas não órfãs)
bubbleSchema.index({ parentBubble: 1, hasLeaked: 1, oxygenLevel: -1, createdAt: -1 });

// Índice para buscar filhas de uma bolha específica
bubbleSchema.index({ parentBubble: 1, oxygenLevel: -1 });

// Índice para orphan detection
bubbleSchema.index({ isOrphan: 1, oxygenLevel: 1 });

// Índice para busca de bolhas por autor específico
bubbleSchema.index({ author: 1, expiresAt: 1 });

// Índice composto para filtragem por Categoria/Assunto no Feed
bubbleSchema.index({ subject: 1, expiresAt: 1 });
bubbleSchema.index({ cycleExpiresAt: 1, topicGroupId: 1 });

// Índice de similaridade temática
bubbleSchema.index({ 'subjectVector.keyword': 1, parentBubble: 1, expiresAt: 1 });
bubbleSchema.index({ topicGroupId: 1, commentsCount: -1 });

// A limpeza controlada arquiva estatísticas e libera a mídia antes de apagar.
// Índices TTL legados existentes precisam ser revisados na implantação.
bubbleSchema.index({ diedAt: 1, expiresAt: 1 });

const Bubble = mongoose.model('Bubble', bubbleSchema);
module.exports = Bubble;
