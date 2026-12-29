const request = require('supertest');
const { startMemoryServer, stopMemoryServer, clearDatabase, createApp, createTestUser } = require('../setup');
const User = require('../../src/models/User');
const Bubble = require('../../src/models/Bubble');
const Conversation = require('../../src/models/DirectMessageConversation');
const DirectMessage = require('../../src/models/DirectMessage');
const { DirectMessageReport } = require('../../src/models/DirectMessageReport');
const userRoutes = require('../../src/routes/userRoutes');
const bubbleRoutes = require('../../src/routes/bubbleRoutes');
const moderationRoutes = require('../../src/routes/moderationRoutes');
const notificationRoutes = require('../../src/routes/notificationRoutes');
const Notification = require('../../src/models/Notification');
const { ContentReport } = require('../../src/models/ContentReport');

let app;
const auth = token => ({ Authorization: `Bearer ${token}` });
beforeAll(async () => {
  await startMemoryServer();
  app = createApp();
  app.use('/api/users', userRoutes);
  app.use('/api/bubbles', bubbleRoutes);
  app.use('/api/moderation', moderationRoutes);
  app.use('/api/notifications', notificationRoutes);
});

it('isola notificações e limita evidências administrativas de autoria antiga', async () => {
  const a = await createTestUser({ username: 'privacy_a' });
  const b = await createTestUser({ username: 'privacy_b' });
  const admin = await createTestUser({ username: 'privacy_admin', role: 'admin' });
  const bubble = await Bubble.create({ author: a.user._id, title: 'Legado', content: 'Texto',
    isAnonymous: true, expiresAt: new Date(Date.now() + 3600000) });
  const notification = await Notification.create({ recipient: a.user._id, sender: a.user._id,
    type: 'comment', bubbleId: bubble._id, isAnonymousBubble: true, content: 'Comentário recebido.' });
  await request(app).patch(`/api/notifications/${notification._id}/read`).set(auth(b.token)).expect(404);
  const own = await request(app).get('/api/notifications').set(auth(a.token)).expect(200);
  expect(own.body.notifications[0].sender).toEqual({ username: 'Anônimo' });
  const report = await ContentReport.create({ reporter: b.user._id, targetAuthor: a.user._id,
    targetType: 'bubble', targetId: bubble._id, bubble: bubble._id, targetTitle: 'Legado',
    targetContent: 'Texto', reason: 'other' });
  const open = await request(app).get('/api/moderation/reports').set(auth(admin.token)).expect(200);
  expect(open.body.reports[0].targetAuthor).toEqual({ username: 'Anônimo' });
  await ContentReport.updateOne({ _id: report._id }, { status: 'resolved' });
  const closed = await request(app).get('/api/moderation/reports?status=resolved').set(auth(admin.token)).expect(200);
  expect(closed.body.reports[0]).not.toHaveProperty('targetContent');
  expect(closed.body.reports[0]).not.toHaveProperty('targetAuthor');
  await request(app).get(`/api/moderation/reports/${report._id}/evidence`).set(auth(admin.token)).expect(404);
});
afterEach(clearDatabase);
afterAll(stopMemoryServer);

it('limita o perfil público e impede alteração de papel pelo corpo', async () => {
  const a = await createTestUser({ username: 'privacy_a', googleId: 'fixture-google-a',
    dailySoprosUsed: 2, role: 'moderator' });
  const b = await createTestUser({ username: 'privacy_b' });
  const response = await request(app).get(`/api/users/profile-by-id/${a.user._id}`).set(auth(b.token)).expect(200);
  for (const field of ['email', 'password', 'googleId', 'authProvider', 'authVersion', 'role',
    'dailySoprosUsed', 'lastSoproReset', 'soprosPurchased', 'directMessageNoticeAcceptedAt', 'verificationHistory']) {
    expect(response.body.user).not.toHaveProperty(field);
  }
  await request(app).patch('/api/users/update').set(auth(b.token))
    .send({ bio: 'Bio de teste', role: 'admin', _id: a.user._id });
  expect((await User.findById(b.user._id)).role).toBe('user');
  expect((await User.findById(a.user._id)).bio).not.toBe('Bio de teste');
  await request(app).get('/api/moderation/reports').set(auth(b.token)).expect(403);
  await request(app).get('/api/moderation/reports').expect(401);
});

it('não expõe metadados internos nem IDs de reações alheias', async () => {
  const a = await createTestUser({ username: 'privacy_a' });
  const b = await createTestUser({ username: 'privacy_b' });
  const c = await createTestUser({ username: 'privacy_c' });
  const bubble = await Bubble.create({ author: a.user._id, title: 'Teste', content: 'Conteúdo',
    expiresAt: new Date(Date.now() + 3600000), likes: [b.user._id, c.user._id],
    hiddenBy: c.user._id, parentBubbleAuthor: c.user._id,
    oxygenInjections: [{ source: 'like', amount: 1, byUser: c.user._id }] });
  const { body } = await request(app).get(`/api/bubbles/${bubble._id}`).set(auth(b.token)).expect(200);
  expect(body.bubble.likes).toHaveLength(2);
  expect(JSON.stringify(body.bubble)).not.toContain(String(c.user._id));
  for (const field of ['hiddenBy', 'parentBubbleAuthor', 'oxygenInjections', 'inheritanceChain', 'subjectVector']) {
    expect(body.bubble).not.toHaveProperty(field);
  }
});

it('administração lê somente mensagens denunciadas e ainda válidas', async () => {
  const a = await createTestUser({ username: 'privacy_a' });
  const b = await createTestUser({ username: 'privacy_b' });
  const admin = await createTestUser({ username: 'privacy_admin', role: 'admin' });
  const ids = [String(a.user._id), String(b.user._id)].sort();
  const conversation = await Conversation.create({ participants: ids, participantKey: ids.join(':') });
  const messages = await DirectMessage.create(['denunciada', 'privada'].map(content => ({
    conversation: conversation._id, sender: a.user._id, content, expiresAt: new Date(Date.now() + 3600000),
  })));
  const path = `/api/moderation/direct-messages/${conversation._id}/messages`;
  await request(app).post(path).set(auth(admin.token)).send({ reason: 'Teste' }).expect(404);
  await DirectMessageReport.create({ reporter: b.user._id, conversation: conversation._id,
    message: messages[0]._id, reason: 'other' });
  await request(app).post(path).set(auth(b.token)).send({ reason: 'Teste' }).expect(403);
  const { body } = await request(app).post(path).set(auth(admin.token)).send({ reason: 'Teste' }).expect(200);
  expect(body.messages.map(message => message.content)).toEqual(['denunciada']);
  await DirectMessage.updateOne({ _id: messages[0]._id }, { expiresAt: new Date(Date.now() - 1000) });
  const expired = await request(app).post(path).set(auth(admin.token)).send({ reason: 'Teste' }).expect(200);
  expect(expired.body.messages).toEqual([]);
});
