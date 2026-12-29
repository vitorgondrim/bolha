const OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i;

const normalizeBubbleRoomId = (bubbleId) => {
  if (typeof bubbleId !== 'string' || !OBJECT_ID_PATTERN.test(bubbleId)) return null;
  return bubbleId.toLowerCase();
};

const joinBubbleRoom = async (socket, bubbleId) => {
  const roomId = normalizeBubbleRoomId(bubbleId);
  if (!roomId || !socket.userId) return false;
  const Bubble = require('../models/Bubble');
  const bubble = await Bubble.findOne({
    _id: roomId, diedAt: null, $expr: { $gt: ['$expiresAt', '$$NOW'] },
    ...(socket.user?.role === 'admin' ? {} : {
      $or: [{ isHiddenByModeration: { $ne: true } }, { author: socket.userId }],
    }),
  }).select('_id').lean();
  if (!bubble || !socket.connected) return false;
  socket.join(roomId);
  return true;
};

const leaveBubbleRoom = (socket, bubbleId) => {
  const roomId = normalizeBubbleRoomId(bubbleId);
  if (!roomId) return false;
  socket.leave(roomId);
  return true;
};

module.exports = { normalizeBubbleRoomId, joinBubbleRoom, leaveBubbleRoom };
