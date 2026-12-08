const { formatNotificationForViewer } = require('../../src/utils/notificationPrivacy');

describe('formatNotificationForViewer', () => {
  it('hides the sender when the persisted notification came from an anonymous bubble', () => {
    const notification = {
      sender: 'sender-id',
      isAnonymousBubble: true,
    };

    expect(formatNotificationForViewer(notification)).toEqual({
      ...notification,
      sender: { username: 'Anônimo' },
    });
  });

  it('also honors anonymity from a populated bubble for older notifications', () => {
    expect(formatNotificationForViewer({
      sender: { _id: 'sender-id', username: 'private_user' },
      bubbleId: { isAnonymous: true },
    }).sender).toEqual({ username: 'Anônimo' });
  });

  it('uses a safe fallback when the sender account no longer exists', () => {
    expect(formatNotificationForViewer({ sender: null }).sender).toEqual({
      username: 'Usuário Inativo',
    });
  });
});
