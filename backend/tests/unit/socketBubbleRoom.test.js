const { joinBubbleRoom, leaveBubbleRoom } = require('../../src/utils/socketBubbleRoom');
const Bubble = require('../../src/models/Bubble');

describe('socket bubble rooms', () => {
  it('allows joining a live MongoDB ObjectId room and leaving it', async () => {
    const joined = [];
    const left = [];
    const socket = {
      userId: '507f1f77bcf86cd799439012', connected: true,
      join: (room) => joined.push(room),
      leave: (room) => left.push(room),
    };

    const lookup = vi.spyOn(Bubble, 'findOne').mockReturnValue({
      select: () => ({ lean: async () => ({ _id: '507f1f77bcf86cd799439011' }) }),
    });
    expect(await joinBubbleRoom(socket, '507f1f77bcf86cd799439011')).toBe(true);
    lookup.mockRestore();
    expect(leaveBubbleRoom(socket, '507F1F77BCF86CD799439011')).toBe(true);
    expect(joined).toEqual(['507f1f77bcf86cd799439011']);
    expect(left).toEqual(['507f1f77bcf86cd799439011']);
  });

  it('rejects private user rooms and malformed identifiers', async () => {
    const joined = [];
    const left = [];
    const socket = {
      join: (room) => joined.push(room),
      leave: (room) => left.push(room),
    };

    expect(await joinBubbleRoom(socket, 'user_507f1f77bcf86cd799439011')).toBe(false);
    expect(await joinBubbleRoom(socket, 'not-a-bubble-id')).toBe(false);
    expect(leaveBubbleRoom(socket, 'user_507f1f77bcf86cd799439011')).toBe(false);
    expect(joined).toEqual([]);
    expect(left).toEqual([]);
  });
});
