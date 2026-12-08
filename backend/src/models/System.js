// ============================================================
// BOLHA - REDE SOCIAL EFÊMERA
// Arquivo: models/System.js
// Propósito: Controle de locks distribuídos entre instâncias.
//            Usado para garantir que apenas UMA instância execute
//            ciclos de vitalidade (checkVitality.js) por vez,
//            evitando processamento duplicado e notificações duplicadas.
// ============================================================

const mongoose = require('mongoose');

/**
 * Coleção de locks distribuídos (sistema).
 * Escopo atual: lock vitalidade (vitality-watcher).
 * Escala: basta adicionar documentos com _id diferentes.
 */
const systemLockSchema = new mongoose.Schema({
  _id: {
    type: String,
    required: true,
    default: 'vitality-watcher',
  },
  ownerInstanceId: {
    type: String,
    required: true,
    index: true,
  },
  acquiredAt: {
    type: Date,
    required: true,
  },
  expiresAt: {
    type: Date,
    required: true,
    index: true,
  },
  /**
   * Descrição opcional do estado/dequeu
   * (ex: 'running: checkExpiredVitality')
   */
  purpose: {
    type: String,
    default: null,
  },
}, { timestamps: true });

// Índice de segurança: garante que um lock do mesmo _id não se sobrepõe
systemLockSchema.index({ _id: 1, ownerInstanceId: 1 }, { unique: true });

const SystemLock = mongoose.model('SystemLock', systemLockSchema);

module.exports = SystemLock;
