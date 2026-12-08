const OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i;

const normalizeBubbleRoomId = (bubbleId) => {
  if (typeof bubbleId !== 'string' || !OBJECT_ID_PATTERN.test(bubbleId)) return null;
  return bubbleId.toLowerCase();
};

const joinBubbleRoom = (socket, bubbleId) => {
  const roomId = normalizeBubbleRoomId(bubbleId);
  if (!roomId) return false;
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
