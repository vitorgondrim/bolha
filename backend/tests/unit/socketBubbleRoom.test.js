const { joinBubbleRoom, leaveBubbleRoom } = require('../../src/utils/socketBubbleRoom');

describe('socket bubble rooms', () => {
  it('allows joining and leaving only a MongoDB ObjectId room', () => {
    const joined = [];
    const left = [];
    const socket = {
      join: (room) => joined.push(room),
      leave: (room) => left.push(room),
    };

    expect(joinBubbleRoom(socket, '507f1f77bcf86cd799439011')).toBe(true);
    expect(leaveBubbleRoom(socket, '507F1F77BCF86CD799439011')).toBe(true);
    expect(joined).toEqual(['507f1f77bcf86cd799439011']);
    expect(left).toEqual(['507f1f77bcf86cd799439011']);
  });

  it('rejects private user rooms and malformed identifiers', () => {
    const joined = [];
    const left = [];
    const socket = {
      join: (room) => joined.push(room),
      leave: (room) => left.push(room),
    };

    expect(joinBubbleRoom(socket, 'user_507f1f77bcf86cd799439011')).toBe(false);
    expect(joinBubbleRoom(socket, 'not-a-bubble-id')).toBe(false);
    expect(leaveBubbleRoom(socket, 'user_507f1f77bcf86cd799439011')).toBe(false);
    expect(joined).toEqual([]);
    expect(left).toEqual([]);
  });
});
