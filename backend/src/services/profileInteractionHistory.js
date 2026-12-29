const Bubble = require('../models/Bubble');
const History = require('../models/ProfileInteractionHistory');
const logger = require('../utils/logger');

// This expression is part of the same atomic bubble update as the action.
// A like is counted once per person and bubble, even after undo/re-like.
const receiptExpression = (kind, key) => ({
  $cond: [
    { $and: [{ $ne: ['$author', { $literal: key.actor }] }, { $ne: ['$isAnonymous', true] }] },
    { $let: {
      vars: { receipts: { $ifNull: ['$profileReceipts', []] }, receipt: { $literal: { kind, key: String(key.id) } } },
      in: { $cond: [{ $in: ['$$receipt', '$$receipts'] }, '$$receipts', { $concatArrays: ['$$receipts', ['$$receipt']] }] },
    } },
    { $ifNull: ['$profileReceipts', []] },
  ],
});

async function archiveBubbleReceipts(id) {
  const bubble = await Bubble.findById(id).select('author +profileReceipts +profileReceiptsArchivedCount').lean();
  const receipts = bubble?.profileReceipts || [];
  if (!receipts.length) return 0;
  const pending = receipts.slice(bubble.profileReceiptsArchivedCount || 0);
  if (!pending.length) return receipts.length;
  const additions = {};
  for (const kind of ['likes', 'sopros', 'comments']) {
    const keys = pending.filter(item => item.kind === kind).map(item => item.key);
    if (keys.length) additions[kind] = { $each: keys };
  }
  const update = {
    $setOnInsert: { recipient: bubble.author }, $addToSet: additions,
  };
  try { await History.updateOne({ _id: bubble._id }, update, { upsert: true }); }
  catch (error) {
    if (error.code !== 11000) throw error;
    await History.updateOne({ _id: bubble._id }, update);
  }
  await Bubble.updateOne({ _id: bubble._id }, { $max: { profileReceiptsArchivedCount: receipts.length } }, { timestamps: false });
  return receipts.length;
}

async function tryArchiveBubbleReceipts(id) {
  try { return await archiveBubbleReceipts(id); }
  catch { logger.warn('Falha ao arquivar interações do perfil.', { category: 'profile_history_archive' }); return null; }
}

// Retained bubble receipts allow retry after an interrupted archive. The TTL
// keeps expired bubbles for seven days; explicit deletion must archive first.
async function retryProfileHistory(recipient) {
  const query = {
    'profileReceipts.0': { $exists: true },
    $expr: { $gt: [{ $size: { $ifNull: ['$profileReceipts', []] } }, { $ifNull: ['$profileReceiptsArchivedCount', 0] }] },
    ...(recipient ? { author: recipient } : {}),
  };
  const cursor = Bubble.find(query).select('_id').lean().cursor();
  for await (const bubble of cursor) await archiveBubbleReceipts(bubble._id);
}

async function receivedProfileCounts(recipient) {
  await retryProfileHistory(recipient);
  const rows = await History.aggregate([
    { $match: { recipient } },
    { $group: { _id: null, likes: { $sum: { $size: '$likes' } }, sopros: { $sum: { $size: '$sopros' } }, comments: { $sum: { $size: '$comments' } } } },
  ]);
  return { likes: rows[0]?.likes || 0, sopros: rows[0]?.sopros || 0, comments: rows[0]?.comments || 0, coverage: 'since_activation' };
}

async function safeReceivedProfileCounts(recipient) {
  try { return await receivedProfileCounts(recipient); }
  catch { logger.warn('Contagens históricas indisponíveis.', { category: 'profile_history_read' }); return null; }
}

module.exports = { receiptExpression, archiveBubbleReceipts, tryArchiveBubbleReceipts, retryProfileHistory, safeReceivedProfileCounts };
