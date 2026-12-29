const controller = require('../../src/controllers/directMessageController');
const Conversation = require('../../src/models/DirectMessageConversation');
const DirectMessage = require('../../src/models/DirectMessage');
const AccessLog = require('../../src/models/DirectMessageAccessLog');
const { DirectMessageReport } = require('../../src/models/DirectMessageReport');

const CONVERSATION_ID = '507f1f77bcf86cd799439011';
const ADMIN_ID = '507f1f77bcf86cd799439012';
const message = {
  _id: '507f1f77bcf86cd799439013',
  conversation: CONVERSATION_ID,
  sender: { _id: ADMIN_ID, username: 'dm_admin' },
  content: 'Conteúdo fictício da conversa',
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
};
const conversation = {
  _id: CONVERSATION_ID,
  participants: [{ _id: ADMIN_ID, username: 'dm_admin' }],
  lastMessageAt: message.createdAt,
};

const response = () => ({
  statusCode: 200,
  body: null,
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
});

const adminPageQuery = () => ({
  populate: vi.fn().mockReturnThis(),
  lean: vi.fn().mockResolvedValue(conversation),
});

const messageQuery = () => ({
  populate: vi.fn().mockReturnThis(),
  sort: vi.fn().mockReturnThis(),
  limit: vi.fn().mockReturnThis(),
  lean: vi.fn().mockResolvedValue([message]),
});

afterEach(() => vi.restoreAllMocks());

describe('direct message privacy controller', () => {
  it('logs an admin read before loading reported message content', async () => {
    const steps = [];
    vi.spyOn(DirectMessageReport, 'find').mockReturnValue({
      select: vi.fn().mockReturnThis(), lean: vi.fn().mockResolvedValue([{ message: message._id }]),
    });
    vi.spyOn(Conversation, 'findById').mockReturnValue(adminPageQuery());
    vi.spyOn(AccessLog, 'create').mockImplementation(async (entry) => { steps.push(`audit:${entry.action}`); return entry; });
    vi.spyOn(DirectMessage, 'find').mockImplementation(() => { steps.push('read'); return messageQuery(); });
    const res = response();

    await controller.getAdminMessages({
      user: { _id: ADMIN_ID, role: 'admin' },
      params: { id: CONVERSATION_ID }, body: { reason: 'Motivo de teste local' },
    }, res, vi.fn());

    expect(res.statusCode).toBe(200);
    expect(res.body.messages[0].content).toBe(message.content);
    expect(steps).toEqual(['audit:read', 'read']);
    expect(AccessLog.create).toHaveBeenCalledWith(expect.objectContaining({
      administrator: ADMIN_ID, conversation: CONVERSATION_ID, reason: 'Motivo de teste local', action: 'read',
    }));
  });

  it('fails closed when audit persistence fails, without reading any messages', async () => {
    vi.spyOn(DirectMessageReport, 'find').mockReturnValue({
      select: vi.fn().mockReturnThis(), lean: vi.fn().mockResolvedValue([{ message: message._id }]),
    });
    vi.spyOn(Conversation, 'findById').mockReturnValue(adminPageQuery());
    vi.spyOn(AccessLog, 'create').mockRejectedValue(new Error('fake audit failure'));
    const read = vi.spyOn(DirectMessage, 'find');
    const res = response();

    await controller.getAdminMessages({
      user: { _id: ADMIN_ID, role: 'admin' },
      params: { id: CONVERSATION_ID }, body: { reason: 'Motivo fictício' },
    }, res, vi.fn());

    expect(res.statusCode).toBe(503);
    expect(res.body.messages).toBeUndefined();
    expect(read).not.toHaveBeenCalled();
  });

  it('rejects common users from the administrative query even when they have a conversation ID', async () => {
    const find = vi.spyOn(Conversation, 'findById');
    const audit = vi.spyOn(AccessLog, 'create');
    const res = response();

    await controller.getAdminMessages({
      user: { _id: ADMIN_ID, role: 'user' },
      params: { id: CONVERSATION_ID }, body: { reason: 'Motivo fictício' },
    }, res, vi.fn());

    expect(res.statusCode).toBe(403);
    expect(find).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
  });

  it('rejects a participant who is not in the requested conversation', async () => {
    const query = { populate: vi.fn().mockReturnThis(), lean: vi.fn().mockResolvedValue(null) };
    vi.spyOn(Conversation, 'findOne').mockReturnValue(query);
    const read = vi.spyOn(DirectMessage, 'find');
    const res = response();

    await controller.getMessages({
      user: { _id: ADMIN_ID, role: 'user' }, params: { id: CONVERSATION_ID }, query: {},
    }, res, vi.fn());

    expect(res.statusCode).toBe(404);
    expect(read).not.toHaveBeenCalled();
  });

  it('requires privacy notice acceptance before first message persistence', async () => {
    const lookup = vi.spyOn(Conversation, 'findOne');
    const create = vi.spyOn(DirectMessage, 'create');
    const res = response();

    await controller.sendMessage({
      user: { _id: ADMIN_ID, role: 'user', directMessageNoticeAcceptedAt: null },
      params: { id: CONVERSATION_ID }, body: { content: 'Mensagem de teste' },
    }, res, vi.fn());

    expect(res.statusCode).toBe(428);
    expect(lookup).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });
});
