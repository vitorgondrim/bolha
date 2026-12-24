const DirectMessage = require('../models/DirectMessage');
const { deleteMessageMedia } = require('../services/directMessageMediaStorage');

const DAY_MS = 24 * 60 * 60 * 1000;

const expireDirectMessages = async (now = new Date()) => {
  const legacyCutoff = new Date(now.getTime() - DAY_MS);
  const expired = await DirectMessage.find({
    $or: [
      { expiresAt: { $lte: now } },
      { expiresAt: { $exists: false }, createdAt: { $lte: legacyCutoff } },
    ],
  }).select('_id mediaFileId').limit(1000).lean();
  if (!expired.length) return 0;
  let removed = 0;
  for (const message of expired) {
    try {
      if (message.mediaFileId) await deleteMessageMedia(message.mediaFileId);
      const result = await DirectMessage.deleteOne({ _id: message._id });
      removed += result.deletedCount || 0;
    } catch {
      // Mantém a referência para a próxima rodada e não expõe conteúdo/IDs em logs.
    }
  }
  return removed;
};

module.exports = { expireDirectMessages };
