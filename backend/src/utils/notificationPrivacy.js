const pick = (source, keys) => Object.fromEntries(keys
  .filter(key => source[key] !== undefined).map(key => [key, source[key]]));
const formatNotificationForViewer = notification => {
  const data = typeof notification?.toObject === 'function' ? notification.toObject() : notification;
  if (!data) return data;
  const result = pick(data, ['_id', 'type', 'content', 'read', 'createdAt', 'updatedAt', 'badgeName', 'isAnonymousBubble']);
  const bubble = data.bubbleId;
  const sender = data.sender;
  if (bubble !== undefined) result.bubbleId = bubble && typeof bubble === 'object' && bubble.title !== undefined
    ? pick(bubble, ['_id', 'title', 'subject', 'expiresAt', 'diedAt', 'isAnonymous']) : bubble || null;
  result.sender = sender && typeof sender === 'object' && typeof sender.toHexString !== 'function'
    ? pick(sender, ['_id', 'username', 'avatarUrl']) : sender || { username: 'Usuário Inativo' };
  const bubbleNotification = ['leak', 'trending', 'comment', 'sopro', 'saved_from_expiry', 'expired',
    'ten_minutes_warning', 'critical_oxygen_warning', 'promoted_from_child'].includes(data.type);
  if (bubbleNotification && (!bubble || bubble.diedAt || (bubble.expiresAt && new Date(bubble.expiresAt) <= new Date()))) {
    return { ...result, bubbleId: null, sender: null, content: 'Esta conversa expirou.', isAnonymousBubble: true };
  }
  if (data.isAnonymousBubble || bubble?.isAnonymous || (bubbleNotification && !bubble)) {
    return { ...result, sender: { username: 'Anônimo' },
      ...(data.type === 'saved_from_expiry' ? { content: 'Sua bolha foi salva no último minuto!' } : {}) };
  }
  return result;
};

// Resolve visibility again before emitting a socket event.
async function formatNotificationsForSocket(notifications) {
  const Bubble = require('../models/Bubble');
  const rows = notifications.map(item => typeof item.toObject === 'function' ? item.toObject() : item);
  const ids = rows.map(item => item.bubbleId).filter(Boolean);
  const bubbles = await Bubble.find({ _id: { $in: ids } }).select('title subject expiresAt diedAt isAnonymous').lean();
  const byId = new Map(bubbles.map(item => [String(item._id), item]));
  return rows.map(item => {
    const result = formatNotificationForViewer({
      ...item, ...(item.bubbleId ? { bubbleId: byId.get(String(item.bubbleId)) || null } : {}),
    });
    return { ...result, bubbleId: result.bubbleId ? item.bubbleId : null };
  });
}

module.exports = { formatNotificationForViewer, formatNotificationsForSocket };
