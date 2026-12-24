process.env.BOLHA_EXPERIENCE_MODE = 'full';
const mongoose = require('mongoose');
const {
  startMemoryServer, stopMemoryServer, clearDatabase, createApp, createTestUser,
} = require('../setup');
const Conversation = require('../../src/models/DirectMessageConversation');
const DirectMessage = require('../../src/models/DirectMessage');
const AccessLog = require('../../src/models/DirectMessageAccessLog');
const UserBlock = require('../../src/models/UserBlock');
const Follow = require('../../src/models/Follow');
const { expireDirectMessages } = require('../../src/jobs/expireDirectMessages');
const { storeMessageMedia } = require('../../src/services/directMessageMediaStorage');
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

  const followEachOther = async (first, second) => Follow.insertMany([
    { follower: first.user._id, following: second.user._id },
    { follower: second.user._id, following: first.user._id },
  ]);
  const expiresSoon = () => new Date(Date.now() + 60 * 60 * 1000);
  const pngBytes = (text) => Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from(text),
  ]);

  it('runs against an isolated database whose name ends in _test', () => {
    expect(mongoose.connection.name).toMatch(/_test$/);
  });

  it('requires the privacy notice before a participant can send the first message', async () => {
    const alice = await createTestUser({ username: 'dm_alice' });
    const bob = await createTestUser({ username: 'dm_bob' });
    await followEachOther(alice, bob);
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

  it('starts parallel papos only for mutual follows, enforces expiry choices and pauses sending after unfollow', async () => {
    const alice = await createTestUser({ username: 'dm_flow_a', directMessageNoticeAcceptedAt: new Date() });
    const bob = await createTestUser({ username: 'dm_flow_b', directMessageNoticeAcceptedAt: new Date() });
    const outside = await createTestUser({ username: 'dm_flow_out' });
    await followEachOther(alice, bob);

    const eligible = await request(app).get('/api/messages/people?q=flow_b')
      .set('Authorization', `Bearer ${alice.token}`);
    expect(eligible.status).toBe(200);
    expect(eligible.body.people.map((person) => person.username)).toEqual(['dm_flow_b']);

    const started = await request(app).post('/api/messages/conversations')
      .set('Authorization', `Bearer ${alice.token}`).send({ username: bob.user.username });
    const secondStarted = await request(app).post('/api/messages/conversations')
      .set('Authorization', `Bearer ${alice.token}`).send({ username: bob.user.username });
    expect(started.status).toBe(200);
    expect(secondStarted.status).toBe(200);
    expect(secondStarted.body.conversation.id).not.toBe(started.body.conversation.id);
    const emptyPapos = await request(app).get('/api/messages/conversations').set('Authorization', `Bearer ${alice.token}`);
    expect(emptyPapos.body.conversations).toHaveLength(2);
    expect(emptyPapos.body.conversations.every((item) => item.lastMessage === null)).toBe(true);

    const conversationId = started.body.conversation.id;
    const send24 = await request(app).post(`/api/messages/conversations/${conversationId}/messages`)
      .set('Authorization', `Bearer ${alice.token}`).send({ content: 'Prazo de 24 horas', duration: '24h' });
    const bobUnread = await request(app).get('/api/messages/unread-count').set('Authorization', `Bearer ${bob.token}`);
    const bobInbox = await request(app).get('/api/messages/conversations').set('Authorization', `Bearer ${bob.token}`);
    expect(bobUnread.body.count).toBe(1);
    expect(bobInbox.body.conversations.find((item) => item.id === conversationId).lastMessage.unread).toBe(true);
    await request(app).get(`/api/messages/conversations/${conversationId}/messages`).set('Authorization', `Bearer ${bob.token}`);
    expect((await request(app).get('/api/messages/unread-count').set('Authorization', `Bearer ${bob.token}`)).body.count).toBe(0);
    const send1 = await request(app).post(`/api/messages/conversations/${conversationId}/messages`)
      .set('Authorization', `Bearer ${bob.token}`).send({ content: 'Prazo de 1 hora', duration: '1h' });
    const sendOnce = await request(app).post(`/api/messages/conversations/${conversationId}/messages`)
      .set('Authorization', `Bearer ${alice.token}`).send({ content: 'Mensagem de uma vez', duration: 'once' });
    expect(send24.status).toBe(201);
    expect(send1.body.message.expiresAt).toBeTruthy();
    expect(send1.body.message.duration).toBe('1h');
    expect(new Date(send1.body.message.expiresAt).getTime() - new Date(send1.body.message.createdAt).getTime()).toBe(60 * 60 * 1000);
    expect(new Date(send24.body.message.expiresAt).getTime() - new Date(send24.body.message.createdAt).getTime()).toBe(24 * 60 * 60 * 1000);
    expect(sendOnce.body.message.content).toBeNull();

    const bobReads = await request(app).get(`/api/messages/conversations/${conversationId}/messages`)
      .set('Authorization', `Bearer ${bob.token}`);
    const once = bobReads.body.messages.find((message) => message.id === sendOnce.body.message.id);
    expect(once.content).toBeNull();
    expect(once.canOpenOnce).toBe(true);
    expect(once.oneTimeState).toBe('closed');

    const outsiderRead = await request(app).get(`/api/messages/conversations/${conversationId}/messages`)
      .set('Authorization', `Bearer ${outside.token}`);
    expect(outsiderRead.status).toBe(404);

    const concurrentOpen = await Promise.all([
      request(app).post(`/api/messages/conversations/${conversationId}/messages/${once.id}/open-once`).set('Authorization', `Bearer ${bob.token}`),
      request(app).post(`/api/messages/conversations/${conversationId}/messages/${once.id}/open-once`).set('Authorization', `Bearer ${bob.token}`),
    ]);
    expect(concurrentOpen.map((response) => response.status).sort()).toEqual([200, 410]);
    expect(concurrentOpen.find((response) => response.status === 200).body.message.content).toBe('Mensagem de uma vez');
    expect((await request(app).get('/api/messages/unread-count').set('Authorization', `Bearer ${bob.token}`)).body.count).toBe(0);
    const consumed = await request(app).get(`/api/messages/conversations/${conversationId}/messages`).set('Authorization', `Bearer ${bob.token}`);
    expect(consumed.body.messages.find((message) => message.id === once.id).content).toBeNull();
    expect(consumed.body.messages.find((message) => message.id === once.id).canOpenOnce).toBe(false);

    await Follow.deleteOne({ follower: alice.user._id, following: bob.user._id });
    const paused = await request(app).get(`/api/messages/conversations/${conversationId}/messages`).set('Authorization', `Bearer ${bob.token}`);
    expect(paused.body.canSend).toBe(false);
    expect(paused.body.messages.some((message) => message.id === send24.body.message.id)).toBe(true);
    const blockedSend = await request(app).post(`/api/messages/conversations/${conversationId}/messages`)
      .set('Authorization', `Bearer ${alice.token}`).send({ content: 'Não deve sair' });
    expect(blockedSend.status).toBe(403);
    await Follow.create({ follower: alice.user._id, following: bob.user._id });
    const resumed = await request(app).get(`/api/messages/conversations/${conversationId}/messages`).set('Authorization', `Bearer ${alice.token}`);
    expect(resumed.body.canSend).toBe(true);
    expect(resumed.body.messages.some((message) => message.id === send24.body.message.id)).toBe(true);
  });

  it('restricts private media to participants and removes only the expired message file', async () => {
    const alice = await createTestUser({ username: 'dm_media_a', directMessageNoticeAcceptedAt: new Date() });
    const bob = await createTestUser({ username: 'dm_media_b', directMessageNoticeAcceptedAt: new Date() });
    const outsider = await createTestUser({ username: 'dm_media_out' });
    await followEachOther(alice, bob);
    const started = await request(app).post('/api/messages/conversations').set('Authorization', `Bearer ${alice.token}`).send({ username: bob.user.username });
    const conversationId = started.body.conversation.id;
    const uploaded = await request(app).post(`/api/messages/conversations/${conversationId}/messages`)
      .set('Authorization', `Bearer ${alice.token}`).field('duration', '24h')
      .attach('media', pngBytes('second image bytes'), { filename: 'message.png', contentType: 'image/png' });
    expect(uploaded.status).toBe(201);
    expect(uploaded.body.message.hasMedia).toBe(true);
    const secondFile = (await DirectMessage.findById(uploaded.body.message.id).select('mediaFileId').lean()).mediaFileId;
    const firstFile = await storeMessageMedia({ buffer: pngBytes('first image bytes'), mimeType: 'image/png' });
    const onceFile = await storeMessageMedia({ buffer: pngBytes('once image bytes'), mimeType: 'image/png' });
    const expired = await DirectMessage.create({ conversation: conversationId, sender: alice.user._id, content: '', mediaFileId: firstFile, mediaMimeType: 'image/png', expiresAt: new Date(Date.now() - 1000) });
    const active = await DirectMessage.create({ conversation: conversationId, sender: alice.user._id, content: '', mediaFileId: secondFile, mediaMimeType: 'image/png', expiresAt: expiresSoon() });
    const once = await DirectMessage.create({ conversation: conversationId, sender: alice.user._id, content: 'view once', duration: 'once', mediaFileId: onceFile, mediaMimeType: 'image/png', expiresAt: expiresSoon() });

    const denied = await request(app).get(`/api/messages/conversations/${conversationId}/messages/${active._id}/media`).set('Authorization', `Bearer ${outsider.token}`);
    expect(denied.status).toBe(404);
    const expiredDenied = await request(app).get(`/api/messages/conversations/${conversationId}/messages/${expired._id}/media`).set('Authorization', `Bearer ${bob.token}`);
    expect(expiredDenied.status).toBe(404);
    const activeHistory = await request(app).get(`/api/messages/conversations/${conversationId}/messages`).set('Authorization', `Bearer ${bob.token}`);
    expect(activeHistory.body.messages.some((message) => message.id === String(expired._id))).toBe(false);
    const allowed = await request(app).get(`/api/messages/conversations/${conversationId}/messages/${active._id}/media`).set('Authorization', `Bearer ${bob.token}`);
    expect(allowed.status).toBe(200);
    expect(allowed.headers['content-type']).toContain('image/png');
    expect(allowed.body.toString()).toBe(pngBytes('second image bytes').toString());

    const openOnce = await request(app).post(`/api/messages/conversations/${conversationId}/messages/${once._id}/open-once`)
      .set('Authorization', `Bearer ${bob.token}`);
    expect(openOnce.status).toBe(200);
    const mediaReads = await Promise.all([
      request(app).get(`/api${openOnce.body.message.mediaUrl}`).set('Authorization', `Bearer ${bob.token}`),
      request(app).get(`/api${openOnce.body.message.mediaUrl}`).set('Authorization', `Bearer ${bob.token}`),
    ]);
    expect(mediaReads.map((response) => response.status).sort()).toEqual([200, 410]);
    expect(mediaReads.find((response) => response.status === 200).body.toString()).toBe(pngBytes('once image bytes').toString());

    await DirectMessage.updateOne({ _id: once._id }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await expireDirectMessages()).toBe(2);
    expect(await DirectMessage.findById(expired._id)).toBeNull();
    expect(await mongoose.connection.db.collection('direct_message_media.files').findOne({ _id: firstFile })).toBeNull();
    expect(await mongoose.connection.db.collection('direct_message_media.files').findOne({ _id: onceFile })).toBeNull();
    expect(await mongoose.connection.db.collection('direct_message_media.files').findOne({ _id: secondFile })).toBeTruthy();
  });

  it('allows an admin to inspect an unreported conversation and records search and read without message content', async () => {
    const alice = await createTestUser({ username: 'dm_owner' });
    const bob = await createTestUser({ username: 'dm_peer' });
    const admin = await createTestUser({ username: 'dm_admin', role: 'admin' });
    const ids = [String(alice.user._id), String(bob.user._id)].sort();
    const conversation = await Conversation.create({ participants: ids, participantKey: ids.join(':') });
    await DirectMessage.insertMany(Array.from({ length: 31 }, (_, index) => ({
      conversation: conversation._id,
      sender: index % 2 === 0 ? alice.user._id : bob.user._id,
      content: `private test content ${index}`,
      expiresAt: expiresSoon(),
    })));

    const search = await request(app).post('/api/moderation/direct-messages/search')
      .set('Authorization', `Bearer ${admin.token}`).send({ query: '@dm_owner', reason: 'Verificação de segurança' });
    expect(search.status).toBe(200);
    expect(search.body.conversations).toHaveLength(1);
    expect(search.body.conversations[0].id).toBe(String(conversation._id));

    const read = await request(app).post(`/api/moderation/direct-messages/${conversation._id}/messages`)
      .set('Authorization', `Bearer ${admin.token}`).send({ reason: 'Verificação de segurança' });
    expect(read.status).toBe(200);
    expect(read.body.messages).toHaveLength(30);
    expect(read.body.nextCursor).toBeTruthy();
    expect((await request(app).post(`/api/moderation/direct-messages/${conversation._id}/messages`)
      .set('Authorization', `Bearer ${admin.token}`).send({ before: read.body.nextCursor })).status).toBe(422);
    const olderPage = await request(app).post(`/api/moderation/direct-messages/${conversation._id}/messages`)
      .set('Authorization', `Bearer ${admin.token}`).send({ reason: 'Verificação de segurança', before: read.body.nextCursor });
    expect(olderPage.status).toBe(200);
    expect(olderPage.body.messages).toHaveLength(1);
    expect(await mongoose.model('DirectMessageReport').countDocuments()).toBe(0);

    const audits = await AccessLog.find({ conversation: conversation._id }).sort({ createdAt: 1 }).lean();
    expect(audits).toHaveLength(3);
    expect(audits.map(({ action }) => action)).toEqual(['search', 'read', 'paginate']);
    expect(audits.every((entry) => String(entry.administrator) === String(admin.user._id))).toBe(true);
    expect(audits.every((entry) => entry.reason === 'Verificação de segurança')).toBe(true);
    expect(audits.some((entry) => Object.values(entry).some((value) =>
      typeof value === 'string' && value.startsWith('private test content')))).toBe(false);
  });

  it('keeps normal message reads limited to participants and denies admin APIs to regular accounts', async () => {
    const alice = await createTestUser({ username: 'dm_private_a' });
    const bob = await createTestUser({ username: 'dm_private_b' });
    const outsider = await createTestUser({ username: 'dm_outsider' });
    const ids = [String(alice.user._id), String(bob.user._id)].sort();
    const conversation = await Conversation.create({ participants: ids, participantKey: ids.join(':') });
    await DirectMessage.insertMany(Array.from({ length: 31 }, (_, index) => ({
      conversation: conversation._id, sender: alice.user._id, content: `not for outsider ${index}`,
      expiresAt: expiresSoon(),
    })));

    const participantRead = await request(app).get(`/api/messages/conversations/${conversation._id}/messages`)
      .set('Authorization', `Bearer ${alice.token}`);
    expect(participantRead.status).toBe(200);
    expect(participantRead.body.nextCursor).toBeTruthy();

    const deniedRead = await request(app).get(`/api/messages/conversations/${conversation._id}/messages`)
      .set('Authorization', `Bearer ${outsider.token}`);
    expect(deniedRead.status).toBe(404);
    expect(deniedRead.body.messages).toBeUndefined();
    const deniedOlderPage = await request(app).get(`/api/messages/conversations/${conversation._id}/messages?before=${participantRead.body.nextCursor}`)
      .set('Authorization', `Bearer ${outsider.token}`);
    expect(deniedOlderPage.status).toBe(404);
    expect(deniedOlderPage.body.messages).toBeUndefined();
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
    await DirectMessage.create({ conversation: conversation._id, sender: alice.user._id, content: 'must remain hidden', expiresAt: expiresSoon() });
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
    await followEachOther(alice, bob);
    await UserBlock.create({ blocker: bob.user._id, blocked: alice.user._id });
    const blockedStart = await request(app).post('/api/messages/conversations')
      .set('Authorization', `Bearer ${alice.token}`).send({ username: bob.user.username });
    expect(blockedStart.status).toBe(403);
    const ids = [String(alice.user._id), String(bob.user._id)].sort();
    const conversation = await Conversation.create({ participants: ids, participantKey: ids.join(':') });
    const response = await request(app).post(`/api/messages/conversations/${conversation._id}/messages`)
      .set('Authorization', `Bearer ${alice.token}`).send({ content: 'blocked test' });
    expect(response.status).toBe(403);
    expect(await DirectMessage.countDocuments()).toBe(0);
  });

  it('allows a participant to report a message and records it for moderation', async () => {
    const alice = await createTestUser({ username: 'dm_report_a' });
    const bob = await createTestUser({ username: 'dm_report_b' });
    const ids = [String(alice.user._id), String(bob.user._id)].sort();
    const conversation = await Conversation.create({ participants: ids, participantKey: ids.join(':') });
    const message = await DirectMessage.create({
      conversation: conversation._id, sender: bob.user._id, content: 'reported test message',
      expiresAt: expiresSoon(),
    });

    const response = await request(app)
      .post(`/api/messages/conversations/${conversation._id}/messages/${message._id}/reports`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ reason: 'harassment', details: 'Teste local de denúncia.' });

    expect(response.status).toBe(201);
    const report = await mongoose.model('DirectMessageReport').findById(response.body.reportId).lean();
    expect(String(report.reporter)).toBe(String(alice.user._id));
    expect(String(report.conversation)).toBe(String(conversation._id));
    expect(String(report.message)).toBe(String(message._id));
    expect(report.status).toBe('pending');
  });
});
