const request = require('supertest');
const http = require('node:http');
const { Server } = require('socket.io');
const { io: connect } = require('socket.io-client');
const { startMemoryServer, stopMemoryServer, clearDatabase, createApp, createTestUser } = require('../setup');
const Bubble = require('../../src/models/Bubble');
const Archive = require('../../src/models/BubbleArchive');
const User = require('../../src/models/User');
const Follow = require('../../src/models/Follow');
const Notification = require('../../src/models/Notification');
const bubbleRoutes = require('../../src/routes/bubbleRoutes');
const userRoutes = require('../../src/routes/userRoutes');
const notificationRoutes = require('../../src/routes/notificationRoutes');
const moderationRoutes = require('../../src/routes/moderationRoutes');
const { createNotification } = require('../../src/services/notificationService');
const { checkTenMinuteWarning, checkExpiredBubbles } = require('../../src/jobs/checkExpiringBubbles');
const { socketAuthMiddleware } = require('../../src/middlewares/socketAuthMiddleware');
const { joinBubbleRoom } = require('../../src/utils/socketBubbleRoom');

let app, server, io, url;
const auth = token => ({ Authorization: `Bearer ${token}` });
const privateIdentity = owner => [String(owner.user._id), owner.user.username, owner.user.email, owner.user.avatarUrl];
function expectMasked(value, owner) {
  const json = JSON.stringify(value);
  for (const item of privateIdentity(owner).filter(Boolean)) expect(json).not.toContain(item);
}
function socketEvent(socket, event) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error(`Timeout: ${event}`)), 8000);
    socket.once(event, data => { clearTimeout(timeout); resolve(data); });
  });
}
async function fixture() {
  const owner = await createTestUser({ username: 'autor_privado', avatarUrl: 'https://example.test/avatar-privado.png' });
  const reader = await createTestUser({ username: 'leitor_teste' });
  const third = await createTestUser({ username: 'terceiro_teste' });
  const base = { author: owner.user._id, subject: 'Cinema', content: 'Uma ideia sobre cinema',
    expiresAt: new Date(Date.now() + 3600000) };
  const anon = await Bubble.create({ ...base, title: 'Sessão secreta', isAnonymous: true, hasLeaked: true,
    parentBubbleAuthor: owner.user._id, oxygenInjections: [{ source: 'like', amount: 1, byUser: owner.user._id }],
    likes: [owner.user._id], comments: [
      { author: owner.user._id, text: 'Comentário do autor' },
      { author: third.user._id, text: 'Comentário público' },
    ] });
  const named = await Bubble.create({ ...base, title: 'Sessão pública' });
  await Follow.create({ follower: reader.user._id, following: owner.user._id });
  return { owner, reader, third, anon, named };
}
beforeAll(async () => {
  await startMemoryServer();
  app = createApp();
  server = http.createServer(app);
  io = new Server(server);
  io.use(socketAuthMiddleware);
  io.on('connection', socket => {
    socket.join(`user_${socket.userId}`);
    socket.on('join_bubble', id => joinBubbleRoom(socket, id));
  });
  app.use((req, _res, next) => { req.io = io; next(); });
  app.use('/api/bubbles', bubbleRoutes);
  app.use('/api/users', userRoutes);
  app.use('/api/notifications', notificationRoutes);
  app.use('/api/moderation', moderationRoutes);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  url = `http://127.0.0.1:${server.address().port}`;
});
afterEach(clearDatabase);
afterAll(async () => {
  if (io) await new Promise(resolve => io.close(resolve));
  await stopMemoryServer();
});

it('separa mapa público, busca textual, busca por identidade e listas de perfil', async () => {
  const { owner, reader, anon, named } = await fixture();
  const guest = await request(app).get('/api/bubbles').expect(200);
  expect(guest.body.bubbles.map(b => b._id)).toContain(String(anon._id));
  expect(guest.body.bubbles.find(b => b._id === String(anon._id))).not.toHaveProperty('author');
  expect(guest.body.bubbles.find(b => b._id === String(named._id)).author.username).toBe(owner.user.username);
  const feed = await request(app).get('/api/bubbles').set(auth(reader.token)).expect(200);
  expectMasked(feed.body.bubbles.find(b => b._id === String(anon._id)), owner);
  expect(feed.body.bubbles.find(b => b._id === String(named._id)).author.username).toBe(owner.user.username);
  for (const path of ['/api/bubbles?q=%40autor_privado', '/api/bubbles/following', `/api/bubbles/user/${owner.user._id}`]) {
    const { body } = await request(app).get(path).set(auth(reader.token)).expect(200);
    expect(body.bubbles.map(b => b._id)).toContain(String(named._id));
    expect(body.bubbles.map(b => b._id)).not.toContain(String(anon._id));
  }
  for (const q of ['@autor_privado', 'autor_privado', String(owner.user._id)]) {
    const { body } = await request(app).get('/api/bubbles/explore-search').query({ q }).set(auth(reader.token)).expect(200);
    expect(body.bubbles.map(b => b._id)).not.toContain(String(anon._id));
  }
  const byHandle = await request(app).get('/api/bubbles/explore-search').query({ q: '@autor_privado' }).set(auth(reader.token)).expect(200);
  expect(byHandle.body.bubbles.map(b => b._id)).toContain(String(named._id));
  const byTopic = await request(app).get('/api/bubbles/explore-search').query({ q: 'Cinema' }).set(auth(reader.token)).expect(200);
  expect(byTopic.body.bubbles.map(b => b._id)).toContain(String(anon._id));
  expectMasked(byTopic.body.bubbles.find(b => b._id === String(anon._id)), owner);
  await request(app).get('/api/bubbles/explore-search').query({ q: 'Cinema' }).expect(401);
});

it('cria somente com identidade da sessão e bloqueia visitante e pedidos anônimos', async () => {
  const author = await createTestUser({ username: 'autor_publico', displayName: 'Nome Público',
    avatarUrl: 'https://example.test/avatar-publico.png' });
  const other = await createTestUser({ username: 'outro_usuario' });
  const data = { title: 'Publicação identificada', content: 'Texto público', author: other.user._id };
  await request(app).post('/api/bubbles').send(data).expect(401);
  for (const isAnonymous of [true, 'true', null]) {
    await request(app).post('/api/bubbles').set(auth(author.token)).send({ ...data, isAnonymous }).expect(422);
  }
  const created = await request(app).post('/api/bubbles').set(auth(author.token)).send(data).expect(201);
  const bubble = created.body.bubble;
  expect(bubble.isAnonymous).toBe(false);
  expect(bubble.author.username).toBe('autor_publico');
  expect(bubble.author._id).toBe(String(author.user._id));
  const guest = await request(app).get('/api/bubbles').expect(200);
  expect(guest.body.bubbles.find(b => b._id === bubble._id).author).toEqual({
    username: 'autor_publico', displayName: 'Nome Público', avatarUrl: author.user.avatarUrl,
  });
  expect(JSON.stringify(guest.body)).not.toContain(author.user.email);
  const detail = await request(app).get(`/api/bubbles/${bubble._id}`).set(auth(other.token)).expect(200);
  expect(detail.body.bubble.author.username).toBe('autor_publico');
  expect(detail.body.bubble.author).not.toHaveProperty('email');
});

it('não revela o autor no detalhe, contexto de respostas ou lista de vazadas', async () => {
  const { owner, reader, third, anon } = await fixture();
  const id = String(anon._id);
  for (const path of [`/api/bubbles/${id}`, `/api/bubbles/${id}/comments`,
    `/api/bubbles/${id}/comments/${anon.comments[0]._id}`, '/api/bubbles/leaked']) {
    const { body } = await request(app).get(path).set(auth(reader.token)).expect(200);
    expectMasked(body, owner);
  }
  const detail = await request(app).get(`/api/bubbles/${id}`).set(auth(reader.token)).expect(200);
  expect(detail.body.bubble.author).toEqual({ username: 'Anônimo' });
  expect(detail.body.bubble.comments[1].author.username).toBe(third.user.username);
  const own = await request(app).get('/api/bubbles/my').set(auth(owner.token)).expect(200);
  expect(own.body.bubbles.some(b => b._id === id)).toBe(true);
  await request(app).get(`/api/bubbles/${id}`).expect(401);
});

it('não atribui contagens públicas de publicações anônimas ao perfil', async () => {
  const { owner, reader, anon, named } = await fixture();
  await User.updateOne({ _id: owner.user._id }, { $set: { totalBubblesCreated: 2, timesLeaked: 1 } });
  await Archive.create({ _id: named._id, author: owner.user._id, expiredAt: new Date() });
  await Archive.create({ _id: new (require('mongoose').Types.ObjectId)(), author: owner.user._id, isAnonymous: true, expiredAt: new Date() });
  for (const path of [`/api/users/${owner.user.username}`, `/api/users/profile-by-id/${owner.user._id}`]) {
    const { body } = await request(app).get(path).set(auth(reader.token)).expect(200);
    expect(body.user.bubblesCreated).toBe(1);
    expect(body.activeBubbles.map(b => b._id)).not.toContain(String(anon._id));
    expect(body.user).not.toHaveProperty('timesLeaked');
    expect(body.badges.every(b => !Object.hasOwn(b, 'currentValue'))).toBe(true);
  }
  const own = await request(app).get('/api/users/me').set(auth(owner.token)).expect(200);
  expect(own.body.user.bubblesCreated).toBe(2);
});

it('mascara notificações legadas mesmo sem a marca de anonimato gravada', async () => {
  const { owner, reader, anon } = await fixture();
  await Notification.create({ recipient: reader.user._id, sender: owner.user._id, bubbleId: anon._id,
    type: 'saved_from_expiry', content: `${owner.user.username} salvou a conversa` });
  const { body } = await request(app).get('/api/notifications').set(auth(reader.token)).expect(200);
  expectMasked(body, owner);
  expect(body.notifications[0].sender).toEqual({ username: 'Anônimo' });
});

it('mantém o autor oculto nas respostas de curtida, sopro e comentário', async () => {
  const { owner, reader, anon } = await fixture();
  const path = `/api/bubbles/${anon._id}`;
  const actions = [
    () => request(app).patch(path + '/like').set(auth(reader.token)).expect(200),
    () => request(app).post(path + '/sopro').set(auth(reader.token)).send({}).expect(200),
    () => request(app).post(path + '/comment').set(auth(reader.token))
      .send({ text: 'Uma resposta de teste', parentCommentId: String(anon.comments[0]._id) }).expect(201),
  ];
  for (const action of actions) expectMasked((await action()).body, owner);
  const comments = await request(app).get(path + '/comments').set(auth(reader.token)).expect(200);
  expectMasked(comments.body, owner);
  expect(comments.body.comments.some(c => c.text === 'Uma resposta de teste')).toBe(true);
});

it('emite criação e atualização reais sem identidade anônima pelo Socket.IO', async () => {
  const owner = await createTestUser({ username: 'autor_privado', avatarUrl: 'https://example.test/avatar-privado.png' });
  const reader = await createTestUser({ username: 'leitor_teste' });
  const socket = connect(url, { auth: { token: reader.token }, transports: ['websocket'], forceNew: true });
  try {
    await socketEvent(socket, 'connect');
    await request(app).post('/api/bubbles').set(auth(owner.token))
      .send({ title: 'Tentativa anônima', content: 'Texto de teste', isAnonymous: true }).expect(422);
    const createdEvent = socketEvent(socket, 'new_bubble');
    const created = await request(app).post('/api/bubbles').set(auth(owner.token))
      .send({ title: 'Criação identificada', content: 'Uma ideia sobre cinema', subject: 'Cinema', author: reader.user._id }).expect(201);
    const payload = await createdEvent;
    expect(payload.author.username).toBe(owner.user.username);
    expect(payload.author.avatarUrl).toBe(owner.user.avatarUrl);
    expect(payload.author).not.toHaveProperty('email');
    expect(payload.isAnonymous).toBe(false);
    socket.emit('join_bubble', created.body.bubble._id);
    const updatedEvent = socketEvent(socket, 'bubble_updated');
    await request(app).patch(`/api/bubbles/${created.body.bubble._id}/like`).set(auth(reader.token)).expect(200);
    expect(await updatedEvent).not.toHaveProperty('author');
  } finally { socket.close(); }
});

it('restringe a identificação administrativa à moderação autorizada', async () => {
  const { owner, reader, anon } = await fixture();
  const admin = await createTestUser({ username: 'moderador_teste', role: 'admin' });
  await request(app).post(`/api/bubbles/${anon._id}/reports`).set(auth(reader.token))
    .send({ reason: 'other' }).expect(201);
  await request(app).get('/api/moderation/reports').set(auth(reader.token)).expect(403);
  const { body } = await request(app).get('/api/moderation/reports').set(auth(admin.token)).expect(200);
  expect(body.reports[0].targetAuthor.username).toBe('Anônimo');
  expectMasked(body.reports[0], owner);
  const detail = await request(app).get(`/api/bubbles/${anon._id}`).set(auth(admin.token)).expect(200);
  expectMasked(detail.body, owner);
});

it('não transmite remetente em notificação anônima em tempo real', async () => {
  const { owner, reader, anon } = await fixture();
  const socket = connect(url, { auth: { token: reader.token }, transports: ['websocket'], forceNew: true });
  try {
    await socketEvent(socket, 'connect');
    const event = socketEvent(socket, 'new_notification');
    await createNotification(io, { recipient: reader.user._id, sender: owner.user._id,
      bubbleId: anon._id, isAnonymousBubble: true, type: 'saved_from_expiry',
      content: `${owner.user.username} salvou a conversa` });
    const payload = await event;
    expectMasked(payload, owner);
    expect(payload.sender).toEqual({ username: 'Anônimo' });
  } finally { socket.close(); }
});

it('alertas de tempo preservam a marca de anonimato no socket e na API', async () => {
  const owner = await createTestUser({ username: 'autor_privado', avatarUrl: 'https://example.test/avatar-privado.png' });
  await Bubble.create({ author: owner.user._id, title: 'Aviso', content: 'Texto de teste',
    isAnonymous: true, expiresAt: new Date(Date.now() + 300000) });
  const socket = connect(url, { auth: { token: owner.token }, transports: ['websocket'], forceNew: true });
  try {
    await socketEvent(socket, 'connect');
    const event = socketEvent(socket, 'new_notification');
    await checkTenMinuteWarning(io);
    const payload = await event;
    expect(payload.isAnonymousBubble).toBe(true);
    expect(payload.sender).toEqual({ username: 'Anônimo' });
    const list = await request(app).get('/api/notifications').set(auth(owner.token)).expect(200);
    expect(list.body.notifications[0].isAnonymousBubble).toBe(true);
    await Bubble.create({ author: owner.user._id, title: 'Expirada', content: 'Texto expirado', isAnonymous: true,
      expiresAt: new Date(Date.now() - 1000) });
    const expired = socketEvent(socket, 'new_notification');
    await checkExpiredBubbles(io);
    expect((await expired).isAnonymousBubble).toBe(true);
  } finally { socket.close(); }
});

it('o vazamento confirmado não identifica o autor no evento global', async () => {
  const owner = await createTestUser({ username: 'autor_privado', avatarUrl: 'https://example.test/avatar-privado.png' });
  const reader = await createTestUser({ username: 'leitor_teste' });
  const bubble = await Bubble.create({ author: owner.user._id, title: 'Conversa', content: 'Texto de teste',
    subject: 'Cinema', isAnonymous: true, commentsCount: 3,
    comments: Array.from({ length: 3 }, () => ({ author: reader.user._id, text: 'Resposta de teste' })) });
  const socket = connect(url, { auth: { token: reader.token }, transports: ['websocket'], forceNew: true });
  try {
    await socketEvent(socket, 'connect');
    const leaked = socketEvent(socket, 'bubble_leaked');
    const response = await request(app).post(`/api/bubbles/${bubble._id}/comment`).set(auth(reader.token))
      .send({ text: 'Mais uma resposta' }).expect(201);
    expectMasked(response.body, owner);
    const event = await leaked;
    expect(String(event.bubbleId)).toBe(String(bubble._id));
    expectMasked(event, owner);
  } finally { socket.close(); }
});
