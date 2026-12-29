const request = require('supertest');
const { startMemoryServer, stopMemoryServer, clearDatabase, createApp, createTestUser } = require('../setup');
const Bubble = require('../../src/models/Bubble');
const Follow = require('../../src/models/Follow');
const Notification = require('../../src/models/Notification');
const bubbleRoutes = require('../../src/routes/bubbleRoutes');
const notificationRoutes = require('../../src/routes/notificationRoutes');
const { formatNotificationForViewer } = require('../../src/utils/notificationPrivacy');

let app;
beforeAll(async () => {
  await startMemoryServer();
  app = createApp();
  app.use('/api/bubbles', bubbleRoutes);
  app.use('/api/notifications', notificationRoutes);
});
afterEach(clearDatabase);
afterAll(stopMemoryServer);

const auth = token => ({ Authorization: 'Bearer ' + token });
async function fixture() {
  const owner = await createTestUser({ username: 'autor_secreto' });
  const viewer = await createTestUser({ username: 'leitor_publico' });
  const other = await createTestUser({ username: 'outro_leitor' });
  const base = { author: owner.user._id, content: 'Uma ideia sobre cinema', subject: 'Cinema',
    expiresAt: new Date(Date.now() + 3600000) };
  const secret = await Bubble.create({ ...base, title: 'Ideia anônima', isAnonymous: true,
    parentBubbleAuthor: owner.user._id, likes: [owner.user._id, viewer.user._id],
    oxygenInjections: [{ source: 'like', amount: 1, byUser: owner.user._id }],
    comments: [{ author: owner.user._id, text: 'Resposta do autor' }, { author: other.user._id, text: 'Resposta pública' }] });
  const named = await Bubble.create({ ...base, title: 'Ideia pública', isAnonymous: false });
  await Follow.create({ follower: viewer.user._id, following: owner.user._id });
  return { owner, viewer, other, secret, named };
}

it('não associa busca por @ ou feed de seguidos a bolhas anônimas', async () => {
  const { viewer, secret, named } = await fixture();
  for (const path of ['/api/bubbles?q=%40autor_secreto', '/api/bubbles/following']) {
    const response = await request(app).get(path).set(auth(viewer.token)).expect(200);
    expect(response.body.bubbles.map(b => b._id)).toContain(String(named._id));
    expect(response.body.bubbles.map(b => b._id)).not.toContain(String(secret._id));
  }
  const explore = await request(app).get('/api/bubbles/explore-search').query({ q: '@autor_secreto' }).set(auth(viewer.token)).expect(200);
  expect(explore.body.people[0].username).toBe('autor_secreto');
  expect(explore.body.bubbles.map(b => b._id)).toEqual([String(named._id)]);
  const text = await request(app).get('/api/bubbles').query({ q: 'Ideia' }).set(auth(viewer.token)).expect(200);
  expect(text.body.bubbles.map(b => b._id)).toContain(String(secret._id));
});

it('oculta a identidade em detalhes, comentários, contexto e IDs internos', async () => {
  const { owner, viewer, secret } = await fixture();
  const id = String(secret._id);
  const detail = await request(app).get('/api/bubbles/' + id).set(auth(viewer.token)).expect(200);
  expect(detail.body.bubble.author).toEqual({ username: 'Anônimo' });
  expect(detail.body.bubble).not.toHaveProperty('parentBubbleAuthor');
  expect(detail.body.bubble).not.toHaveProperty('oxygenInjections');
  expect(JSON.stringify(detail.body)).not.toContain(String(owner.user._id));
  expect(JSON.stringify(detail.body)).not.toContain('autor_secreto');
  expect(detail.body.bubble.likes).toContain(String(viewer.user._id));
  const comment = secret.comments[0];
  const comments = await request(app).get(`/api/bubbles/${id}/comments`).set(auth(viewer.token)).expect(200);
  const context = await request(app).get(`/api/bubbles/${id}/comments/${comment._id}`).set(auth(viewer.token)).expect(200);
  expect(JSON.stringify(comments.body)).not.toContain(String(owner.user._id));
  expect(context.body.comment.author).toEqual({ username: 'Anônimo' });
  expect(comments.body.comments.find(c => c.text === 'Resposta pública').author.username).toBe('outro_leitor');
});

it('protege notificações antigas e novas, inclusive o texto do salvamento', async () => {
  const { owner, viewer, secret } = await fixture();
  const legacy = await Notification.create({ recipient: viewer.user._id, sender: owner.user._id,
    bubbleId: secret._id, type: 'saved_from_expiry', content: 'autor_secreto salvou a bolha' });
  const response = await request(app).get('/api/notifications').set(auth(viewer.token)).expect(200);
  const item = response.body.notifications.find(n => n._id === String(legacy._id));
  expect(item.sender).toEqual({ username: 'Anônimo' });
  expect(item.content).not.toContain('autor_secreto');
  const realtime = formatNotificationForViewer({ type: 'saved_from_expiry', isAnonymousBubble: true,
    sender: owner.user._id, bubbleId: secret._id, content: 'autor_secreto salvou a bolha' });
  expect(realtime.sender).toEqual({ username: 'Anônimo' });
  expect(realtime.content).not.toContain('autor_secreto');
});
