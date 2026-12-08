const User = require('../models/User');
const DAILY_FREE_SOPROS = 2;
const DAILY_VERIFIED_SOPROS = 4;
// ============================================================
// BOLHA - REDE SOCIAL EFÊMERA
// Arquivo: utils/soproUtils.js
// Propósito: Controle de Recarga de Créditos Diários de Sopros (Sênior)
// ============================================================

/**
 * Garante que o contador de sopros seja resetado de forma justa às 00:00 UTC.
 * Corrigido: usa dailySoprosUsed (consistente com o User model)
 */
const resetDailySoprosIfNeeded = async (user) => {
  if (!user || !user._id) return;

  const now = new Date();
  const lastReset = user.lastSoproReset ? new Date(user.lastSoproReset) : new Date(0);
  const isNewDay = !Number.isFinite(lastReset.getTime()) ||
    now.getUTCFullYear() !== lastReset.getUTCFullYear() ||
    now.getUTCMonth() !== lastReset.getUTCMonth() ||
    now.getUTCDate() !== lastReset.getUTCDate();

  if (!isNewDay) return;

  const expectedResetValues = [{ lastSoproReset: { $exists: false } }, { lastSoproReset: null }];
  if (Number.isFinite(lastReset.getTime())) {
    expectedResetValues.push({ lastSoproReset: user.lastSoproReset || lastReset });
  }

  // Compare-and-set prevents a stale profile save from erasing new-day usage.
  const result = await User.updateOne(
    { _id: user._id, $or: expectedResetValues },
    { $set: { dailySoprosUsed: 0, lastSoproReset: now } }
  );

  if (result.modifiedCount > 0) {
    user.dailySoprosUsed = 0;
    user.lastSoproReset = now;
    return;
  }

  // Another request already reset the counter. Refresh memory without saving it.
  const latest = await User.findById(user._id).select("dailySoprosUsed lastSoproReset").lean();
  if (latest) {
    user.dailySoprosUsed = latest.dailySoprosUsed;
    user.lastSoproReset = latest.lastSoproReset;
  }
};

/**
 * Retorna quantos sopros restam hoje
 */
const getRemainingDailySopros = (user) => {
  if (!user) return 0;
  const maxDailySopros = DAILY_FREE_SOPROS;
  const used = user.dailySoprosUsed || 0;
  return Math.max(0, maxDailySopros - used);
};

/**
 * Retorna total disponível (diários restantes + saldo canônico da wallet)
 */
const getTotalAvailableSopros = (user, wallet) => {
  if (!user) return 0;
  const dailyRemaining = getRemainingDailySopros(user);
  const purchased = wallet?.balance || 0;
  return dailyRemaining + purchased;
};

module.exports = { 
  resetDailySoprosIfNeeded,
  getRemainingDailySopros,
  getTotalAvailableSopros,
  DAILY_FREE_SOPROS,
  DAILY_VERIFIED_SOPROS,
};
