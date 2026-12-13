const mongoose = require('mongoose');
const {
  startMemoryServer, stopMemoryServer, clearDatabase, createApp, createTestUser,
} = require('../setup');
const Conversation = require('../../src/models/DirectMessageConversation');
const DirectMessage = require('../../src/models/DirectMessage');
const AccessLog = require('../../src/models/DirectMessageAccessLog');
const UserBlock = require('../../src/models/UserBlock');
const messageRoutes = require('../../src/routes/directMessageRoutes');
const moderationRoutes = require('../../src/routes/moderationRoutes');

describe('direct messages privacy and administration', () => {
  let app;
  let request;

  beforeAll(async () => {
    await startMemoryServer();
    app = createApp();
    app.use('/api/messages', messageRoutes);
    app.use('/api/moderation', moderationRoutes);
    request = require('supertest');
  });

  afterAll(async () => stopMemoryServer());
  afterEach(async () => clearDatabase());

  it('requires the privacy notice before a participant can send the first message', async () => {
    const alice = await createTestUser({ username: 'dm_alice' });
    const bob = await createTestUser({ username: 'dm_bob' });
    const opened = await request(app).post('/api/messages/conversations')
      .set('Authorization', `Bearer ${alice.token}`).send({ username: bob.user.username });
    expect(opened.status).toBe(200);
    const conversationId = opened.body.conversation.id;

    const notice = await request(app).get('/api/messages/notice').set('Authorization', `Bearer ${alice.token}`);
    expect(notice.body.accepted).toBe(false);
    expect(notice.body.notice).toBe('As mensagens diretas não são públicas. Administradores do Bolha podem consultar qualquer conversa para fins de segurança e moderação, mesmo sem denúncia. Evite compartilhar senhas, dados bancários ou outras informações sensíveis.');

    const rejected = await request(app).post(`/api/messages/conversations/${conversationId}/messages`)
      .set('Authorization', `Bearer ${alice.token}`).send({ content: 'Uma mensagem de teste.' });
    expect(rejected.status).toBe(428);
    expect(await DirectMessage.countDocuments()).toBe(0);

    expect((await request(app).post('/api/messages/notice/accept').set('Authorization', `Bearer ${alice.token}`)).status).toBe(200);
    const sent = await request(app).post(`/api/messages/conversations/${conversationId}/messages`)
      .set('Authorization', `Bearer ${alice.token}`).send({ content: 'Uma mensagem de teste.' });
    expect(sent.status).toBe(201);
    expect((await request(app).get('/api/messages/notice').set('Authorization', `Bearer ${alice.token}`)).body.accepted).toBe(true);
  });

  it('allows an admin to inspect an unreported conversation and records search and read without message content', async () => {
    const alice = await createTestUser({ username: 'dm_owner' });
    const bob = await createTestUser({ username: 'dm_peer' });
    const admin = await createTestUser({ username: 'dm_admin', role: 'admin' });
    const ids = [String(alice.user._id), String(bob.user._id)].sort();
    const conversation = await Conversation.create({ participants: ids, participantKey: ids.join(':') });
    const message = await DirectMessage.create({ conversation: conversation._id, sender: alice.user._id, content: 'private test content' });

    const search = await request(app).post('/api/moderation/direct-messages/search')
      .set('Authorization', `Bearer ${admin.token}`).send({ query: '@dm_owner', reason: 'Verificação de segurança' });
    expect(search.status).toBe(200);
    expect(search.body.conversations).toHaveLength(1);
    expect(search.body.conversations[0].id).toBe(String(conversation._id));

    const read = await request(app).post(`/api/moderation/direct-messages/${conversation._id}/messages`)
      .set('Authorization', `Bearer ${admin.token}`).send({ reason: 'Verificação de segurança' });
    expect(read.status).toBe(200);
    expect(read.body.messages).toHaveLength(1);
    expect(read.body.messages[0].content).toBe(message.content);
    expect(await mongoose.model('DirectMessageReport').countDocuments()).toBe(0);

    const audits = await AccessLog.find({ conversation: conversation._id }).sort({ createdAt: 1 }).lean();
    expect(audits).toHaveLength(2);
    expect(audits.map(({ action }) => action)).toEqual(['search', 'read']);
    expect(audits.every((entry) => String(entry.administrator) === String(admin.user._id))).toBe(true);
    expect(audits.every((entry) => entry.reason === 'Verificação de segurança')).toBe(true);
    expect(audits.some((entry) => Object.values(entry).includes(message.content))).toBe(false);
  });

  it('keeps normal message reads limited to participants and denies admin APIs to regular accounts', async () => {
    const alice = await createTestUser({ username: 'dm_private_a' });
    const bob = await createTestUser({ username: 'dm_private_b' });
    const outsider = await createTestUser({ username: 'dm_outsider' });
    const ids = [String(alice.user._id), String(bob.user._id)].sort();
    const conversation = await Conversation.create({ participants: ids, participantKey: ids.join(':') });
    await DirectMessage.create({ conversation: conversation._id, sender: alice.user._id, content: 'not for outsider' });

    const deniedRead = await request(app).get(`/api/messages/conversations/${conversation._id}/messages`)
      .set('Authorization', `Bearer ${outsider.token}`);
    expect(deniedRead.status).toBe(404);
    expect(deniedRead.body.messages).toBeUndefined();
    const deniedAdminLookup = await request(app).post('/api/moderation/direct-messages/search')
      .set('Authorization', `Bearer ${outsider.token}`).send({ query: '@dm_private_a', reason: 'test' });
    expect(deniedAdminLookup.status).toBe(403);
    expect(await AccessLog.countDocuments()).toBe(0);
  });

  it('fails closed if the administrative access audit cannot be written', async () => {
    const alice = await createTestUser({ username: 'dm_audit_a' });
    const bob = await createTestUser({ username: 'dm_audit_b' });
    const admin = await createTestUser({ username: 'dm_audit_admin', role: 'admin' });
    const ids = [String(alice.user._id), String(bob.user._id)].sort();
    const conversation = await Conversation.create({ participants: ids, participantKey: ids.join(':') });
    await DirectMessage.create({ conversation: conversation._id, sender: alice.user._id, content: 'must remain hidden' });
    const createAudit = vi.spyOn(AccessLog, 'create').mockRejectedValueOnce(new Error('audit unavailable'));

    const response = await request(app).post(`/api/moderation/direct-messages/${conversation._id}/messages`)
      .set('Authorization', `Bearer ${admin.token}`).send({ reason: 'Teste de falha de auditoria' });
    expect(response.status).toBe(503);
    expect(response.body.messages).toBeUndefined();
    createAudit.mockRestore();
  });

  it('prevents sending when either participant has blocked the other', async () => {
    const alice = await createTestUser({ username: 'dm_block_a', directMessageNoticeAcceptedAt: new Date() });
    const bob = await createTestUser({ username: 'dm_block_b' });
    const ids = [String(alice.user._id), String(bob.user._id)].sort();
    const conversation = await Conversation.create({ participants: ids, participantKey: ids.join(':') });
    await UserBlock.create({ blocker: bob.user._id, blocked: alice.user._id });
    const response = await request(app).post(`/api/messages/conversations/${conversation._id}/messages`)
      .set('Authorization', `Bearer ${alice.token}`).send({ content: 'blocked test' });
    expect(response.status).toBe(403);
    expect(await DirectMessage.countDocuments()).toBe(0);
  });
});
