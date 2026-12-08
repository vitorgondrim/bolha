const formatNotificationForViewer = (notification) => {
  const data = notification && typeof notification.toObject === 'function'
    ? notification.toObject()
    : notification;

  if (!data) return data;
  const { leakGroupKey, ...publicData } = data;
  if (data.isAnonymousBubble || data.bubbleId?.isAnonymous) {
    return { ...publicData, sender: { username: 'Anônimo' } };
  }
  if (!data.sender) {
    return { ...publicData, sender: { username: 'Usuário Inativo' } };
  }
  return publicData;
};

module.exports = { formatNotificationForViewer };
