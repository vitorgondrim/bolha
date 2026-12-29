const Bubble = require('../models/Bubble');
const Archive = require('../models/BubbleArchive');
const Notification = require('../models/Notification');
const MediaAsset = require('../models/MediaAsset');
const { ContentReport } = require('../models/ContentReport');
const { archiveBubbleReceipts } = require('../services/profileInteractionHistory');
const { releaseMedia, cleanupAsset } = require('../services/ownedMedia');
const logger = require('../utils/logger');

// Sete dias a partir de expiresAt, independentemente do horário do worker.
const RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

async function releaseArchivedMedia(id) {
  const archive = await Archive.findById(id).select('+pendingMediaBinding').lean();
  if (!archive?.pendingMediaBinding || await Bubble.exists({ _id: id })) return;
  const assetId = archive.pendingMediaBinding.asset;
  const previous = await MediaAsset.findById(assetId).select('state').lean();
  if (previous?.state === 'deleting') await cleanupAsset(assetId);
  await releaseMedia({ owner: archive.author, binding: archive.pendingMediaBinding,
    targetType: 'bubble', targetId: id, field: 'media' });
  const asset = await MediaAsset.findById(assetId).select('state').lean();
  if (asset?.state === 'deleting') return;
  await Archive.updateOne({ _id: id }, { $unset: { pendingMediaBinding: '' } });
}

async function scrubArchivedReports(id) {
  const archive = await Archive.findById(id).select('+pendingReportScrub').lean();
  if (!archive?.pendingReportScrub || await Bubble.exists({ _id: id })) return;
  // Uma denúncia aberta nunca perde sua evidência.
  if (await ContentReport.exists({ bubble: id, status: { $in: ['pending', 'in_review'] } })) return;
  await ContentReport.updateMany({ bubble: id, status: { $in: ['resolved', 'dismissed'] } }, {
    $unset: { targetTitle: '', targetContent: '', details: '', reviewNote: '' },
  });
  await Archive.updateOne({ _id: id }, { $unset: { pendingReportScrub: '' } });
}

async function expireBubbleContent({ now = new Date(), limit = 100 } = {}) {
  const cutoff = new Date(now.getTime() - RETENTION_MS);
  const eligible = await Bubble.aggregate([
    { $match: { expiresAt: { $lte: cutoff } } },
    { $sort: { expiresAt: 1 } },
    { $lookup: { from: ContentReport.collection.name, localField: '_id', foreignField: 'bubble',
      pipeline: [{ $match: { status: { $in: ['pending', 'in_review'] } } }, { $limit: 1 }], as: 'holds' } },
    { $match: { 'holds.0': { $exists: false } } }, { $limit: limit }, { $project: { _id: 1 } },
  ]);
  const candidates = await Bubble.find({ _id: { $in: eligible.map(row => row._id) } })
    .select('author isAnonymous isHiddenByModeration createdAt expiresAt diedAt likes sopros commentsCount +mediaBinding +profileReceipts +profileReceiptsArchivedCount')
    .sort({ expiresAt: 1 }).limit(limit).lean();
  let removed = 0;
  const processed = new Set();
  for (const bubble of candidates) {
    processed.add(String(bubble._id));
    try {
      // Uma denúncia em análise ainda pode precisar do conteúdo original.
      if (await ContentReport.exists({ bubble: bubble._id, status: { $in: ['pending', 'in_review'] } })) continue;
      // A reserva impede novas denúncias/reaberturas durante a limpeza.
      const claim = await Bubble.updateOne({
        _id: bubble._id, expiresAt: { $lte: cutoff }, 'retentionHolds.0': { $exists: false },
      }, { $set: { purgeStartedAt: new Date() } }, { timestamps: false });
      if (!claim.matchedCount) continue;
      if (await ContentReport.exists({ bubble: bubble._id, status: { $in: ['pending', 'in_review'] } })) continue;
      const receiptCount = await archiveBubbleReceipts(bubble._id);
      await Archive.updateOne({ _id: bubble._id }, { $setOnInsert: {
        author: bubble.author, isAnonymous: bubble.isAnonymous === true,
        isHiddenByModeration: bubble.isHiddenByModeration === true, createdAt: bubble.createdAt,
        expiredAt: bubble.expiresAt, pendingReportScrub: true, likesCount: bubble.likes?.length || 0,
        soprosCount: bubble.sopros?.length || 0, commentsCount: bubble.commentsCount || 0,
        ...(bubble.mediaBinding ? { pendingMediaBinding: bubble.mediaBinding } : {}),
      } }, { upsert: true });
      // Notificações antigas também podem conter o assunto da publicação.
      await Notification.updateMany({ bubbleId: bubble._id }, { $set: {
        content: 'Esta conversa expirou.', sender: null, bubbleId: null, isAnonymousBubble: true,
      }, $unset: { leakGroupKey: '' } });
      if (await ContentReport.exists({ bubble: bubble._id, status: { $in: ['pending', 'in_review'] } })) continue;
      const result = await Bubble.deleteOne({ _id: bubble._id, purgeStartedAt: { $ne: null }, expiresAt: { $lte: cutoff },
        $expr: { $eq: [{ $size: { $ifNull: ['$profileReceipts', []] } }, receiptCount] } });
      removed += result.deletedCount;
      await releaseArchivedMedia(bubble._id);
      await scrubArchivedReports(bubble._id);
    } catch {
      logger.warn('Limpeza de conteúdo expirado pendente.', { category: 'bubble_retention' });
    }
  }
  // Recupera interrupções entre a exclusão da bolha e a liberação da mídia.
  const pending = await Archive.find({ pendingMediaBinding: { $exists: true } }).select('_id').limit(limit).lean();
  for (const row of pending) {
    if (processed.has(String(row._id))) continue;
    try { await releaseArchivedMedia(row._id); }
    catch { logger.warn('Limpeza de mídia expirada pendente.', { category: 'bubble_retention_media' }); }
  }
  const reports = await Archive.find({ pendingReportScrub: true }).select('_id').limit(limit).lean();
  for (const row of reports) {
    try { await scrubArchivedReports(row._id); }
    catch { logger.warn('Limpeza de evidências resolvidas pendente.', { category: 'bubble_retention' }); }
  }
  return { scanned: candidates.length, removed };
}

module.exports = { RETENTION_MS, expireBubbleContent };
