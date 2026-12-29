const request = require('supertest');
const { startMemoryServer, stopMemoryServer, clearDatabase, createApp, createTestUser } = require('../setup');
const Bubble = require('../../src/models/Bubble');
const Archive = require('../../src/models/BubbleArchive');
const MediaAsset = require('../../src/models/MediaAsset');
const Notification = require('../../src/models/Notification');
const { ContentReport } = require('../../src/models/ContentReport');
const provider = require('../../src/services/mediaProvider');
const { uploadOwnedMedia, claimMedia } = require('../../src/services/ownedMedia');
const { expireBubbleContent, RETENTION_MS } = require('../../src/jobs/expireBubbleContent');
const bubbleRoutes = require('../../src/routes/bubbleRoutes');
const notificationRoutes = require('../../src/routes/notificationRoutes');
const moderationRoutes = require('../../src/routes/moderationRoutes');
const { handleBubbleDeath } = require('../../src/services/bubbleService');
const { formatNotificationsForSocket } = require('../../src/utils/notificationPrivacy');

let app, destroy, originalCloud;
beforeAll(async () => {
  await startMemoryServer();
  originalCloud = provider.cloudinary.config().cloud_name;
  provider.cloudinary.config({ cloud_name: 'fixture' });
  destroy = vi.spyOn(provider, 'destroy').mockResolvedValue(undefined);
  vi.spyOn(provider, 'upload').mockImplementation(async (_buffer, publicId) => ({
    public_id: publicId, asset_id: 'asset-' + publicId, resource_type: 'image', type: 'upload', format: 'png',
    secure_url: `https://res.cloudinary.com/fixture/image/upload/${publicId}.png`,
  }));
  app = createApp();
  app.use('/api/bubbles', bubbleRoutes);
  app.use('/api/notifications', notificationRoutes);
  app.use('/api/moderation', moderationRoutes);
});
afterEach(async () => { await clearDatabase(); vi.clearAllMocks(); });
afterAll(async () => { vi.restoreAllMocks(); provider.cloudinary.config({ cloud_name: originalCloud }); await stopMemoryServer(); });

const now = new Date();
const old = new Date(now.getTime() - RETENTION_MS - 1000);
const recent = new Date(now.getTime() - 1000);
const auth = token => ({ Authorization: 'Bearer ' + token });
const makeBubble = (author, extra = {}) => Bubble.create({ author, title: 'Título privado após morte',
  content: 'Conteúdo de teste', subject: 'Cinema', expiresAt: old, diedAt: old, oxygenLevel: 0, ...extra });

it('bloqueia leitura expirada e limpa conteúdo após o prazo, preservando estatísticas', async () => {
  const owner = await createTestUser();
  const reader = await createTestUser();
  const expired = await makeBubble(owner.user._id, { likes: [reader.user._id], commentsCount: 2,
    profileReceipts: [{ kind: 'likes', key: String(reader.user._id) }] });
  const fresh = await makeBubble(owner.user._id, { diedAt: recent, expiresAt: recent });
  const live = await makeBubble(owner.user._id, { diedAt: null, expiresAt: new Date(now.getTime() + 3600000), oxygenLevel: 50 });
  await Notification.create({ recipient: reader.user._id, sender: owner.user._id, bubbleId: expired._id,
    type: 'leak', content: 'Assunto antigo confidencial' });
  await request(app).get('/api/bubbles/' + expired._id).set(auth(reader.token)).expect(404);
  const mine = await request(app).get('/api/bubbles/my').set(auth(owner.token)).expect(200);
  expect(mine.body.bubbles.map(b => b._id)).toEqual([String(live._id)]);
  const notifications = await request(app).get('/api/notifications').set(auth(reader.token)).expect(200);
  expect(JSON.stringify(notifications.body)).not.toContain('Assunto antigo confidencial');
  expect(notifications.body.notifications[0].bubbleId).toBeNull();
  expect(await expireBubbleContent({ now })).toMatchObject({ removed: 1 });
  expect(await Bubble.findById(expired._id)).toBeNull();
  expect(await Bubble.findById(fresh._id)).not.toBeNull();
  const archive = await Archive.findById(expired._id).lean();
  expect(archive).toMatchObject({ likesCount: 1, commentsCount: 2 });
  expect(archive).not.toHaveProperty('content');
  expect(archive).not.toHaveProperty('title');
  const profile = await request(app).get('/api/bubbles/user/' + owner.user._id).set(auth(reader.token)).expect(200);
  expect(profile.body.expiredCount).toBe(2);
  expect(await expireBubbleContent({ now })).toMatchObject({ removed: 0 });
});

it('preserva denúncias em análise e não impede a limpeza das outras bolhas', async () => {
  const owner = await createTestUser(); const reader = await createTestUser();
  const held = await makeBubble(owner.user._id);
  const other = await makeBubble(owner.user._id);
  const report = await ContentReport.create({ reporter: reader.user._id, targetType: 'bubble', targetId: held._id,
    bubble: held._id, targetAuthor: owner.user._id, targetContent: 'Prova', reason: 'other' });
  expect(await expireBubbleContent({ now, limit: 1 })).toMatchObject({ removed: 1 });
  expect(await Bubble.findById(held._id)).not.toBeNull();
  expect(await Bubble.findById(other._id)).toBeNull();
  await ContentReport.updateOne({ _id: report._id }, { status: 'resolved' });
  expect(await expireBubbleContent({ now })).toMatchObject({ removed: 1 });
});

it('libera somente mídia registrada sem outros vínculos e preserva mídia legada', async () => {
  const owner = await createTestUser();
  const media = await uploadOwnedMedia(Buffer.from('fixture'), owner.user._id, 'media');
  const firstId = new (require('mongoose').Types.ObjectId)();
  const binding = await claimMedia({ owner: owner.user._id, asset: media, targetType: 'bubble', targetId: firstId, field: 'media' });
  await makeBubble(owner.user._id, { _id: firstId, mediaUrl: media.url, mediaBinding: binding });
  const shared = await claimMedia({ owner: owner.user._id, asset: media, targetType: 'user', targetId: owner.user._id, field: 'cover' });
  await require('../../src/models/User').updateOne({ _id: owner.user._id }, { coverUrl: media.url, coverMediaBinding: shared });
  await makeBubble(owner.user._id, { mediaUrl: 'https://res.cloudinary.com/fixture/image/upload/legacy.png' });
  expect(await expireBubbleContent({ now })).toMatchObject({ removed: 2 });
  expect(destroy).not.toHaveBeenCalled();
  expect((await MediaAsset.findById(media._id)).references).toHaveLength(1);
  expect(await Archive.findById(firstId).select('+pendingMediaBinding').lean()).not.toHaveProperty('pendingMediaBinding');
});

it('mantém a bolha quando o arquivamento falha e repete sem duplicar', async () => {
  const owner = await createTestUser();
  const bubble = await makeBubble(owner.user._id);
  const failure = vi.spyOn(Archive, 'updateOne').mockRejectedValueOnce(new Error('fixture failure'));
  expect(await expireBubbleContent({ now })).toMatchObject({ removed: 0 });
  expect(await Bubble.findById(bubble._id)).not.toBeNull();
  failure.mockRestore();
  expect(await expireBubbleContent({ now })).toMatchObject({ removed: 1 });
  expect(await Archive.countDocuments({ _id: bubble._id })).toBe(1);
});

it('exclui mídia exclusiva e repete a exclusão se o provedor falhar', async () => {
  const owner = await createTestUser();
  const media = await uploadOwnedMedia(Buffer.from('fixture'), owner.user._id, 'media');
  const id = new (require('mongoose').Types.ObjectId)();
  const binding = await claimMedia({ owner: owner.user._id, asset: media, targetType: 'bubble', targetId: id, field: 'media' });
  await makeBubble(owner.user._id, { _id: id, mediaUrl: media.url, mediaBinding: binding });
  destroy.mockRejectedValueOnce(new Error('fixture provider failure'));
  expect(await expireBubbleContent({ now })).toMatchObject({ removed: 1 });
  expect((await MediaAsset.findById(media._id)).state).toBe('deleting');
  await expireBubbleContent({ now });
  expect((await MediaAsset.findById(media._id)).state).toBe('deleted');
  expect(destroy).toHaveBeenCalledTimes(2);
});

it('bloqueia leitura e ações antes da varredura, inclusive bolha marcada morta', async () => {
  const owner = await createTestUser(); const reader = await createTestUser();
  const expired = await makeBubble(owner.user._id, { diedAt: null, expiresAt: recent, oxygenLevel: 50 });
  const dead = await makeBubble(owner.user._id, { diedAt: recent, expiresAt: new Date(Date.now() + 60000) });
  for (const bubble of [expired, dead]) {
    const path = '/api/bubbles/' + bubble._id;
    await request(app).get(path).set(auth(reader.token)).expect(404);
    await request(app).get(path + '/comments').set(auth(reader.token)).expect(404);
    for (const [method, suffix, body] of [
      ['patch', '/like', {}], ['post', '/sopro', {}],
      ['post', '/comment', { text: 'Teste' }], ['post', '/pop', {}],
    ]) await request(app)[method](path + suffix).set(auth(reader.token)).send(body).expect(410);
  }
  const map = await request(app).get('/api/bubbles').expect(200);
  expect(JSON.stringify(map.body)).not.toContain(String(expired._id));
  expect(JSON.stringify(map.body)).not.toContain(String(dead._id));
});

it('conta os sete dias desde expiresAt mesmo sem execução do monitor de morte', async () => {
  const owner = await createTestUser();
  const boundary = await makeBubble(owner.user._id, { diedAt: null, expiresAt: new Date(now.getTime() - RETENTION_MS) });
  const notYet = await makeBubble(owner.user._id, { diedAt: null, expiresAt: new Date(now.getTime() - RETENTION_MS + 1) });
  expect(await expireBubbleContent({ now })).toMatchObject({ removed: 1 });
  expect(await Bubble.findById(boundary._id)).toBeNull();
  expect(await Bubble.findById(notYet._id)).not.toBeNull();
  expect((await Archive.findById(boundary._id)).expiredAt.getTime()).toBe(boundary.expiresAt.getTime());
});

it('mantém evidência em análise e apaga o texto da denúncia resolvida após retenção', async () => {
  const owner = await createTestUser(); const reader = await createTestUser();
  const admin = await createTestUser({ role: 'admin' });
  const bubble = await makeBubble(owner.user._id, { diedAt: null, expiresAt: new Date(Date.now() + 60000), oxygenLevel: 50 });
  const response = await request(app).post('/api/bubbles/' + bubble._id + '/reports').set(auth(reader.token))
    .send({ reason: 'other', details: 'Detalhe de teste' }).expect(201);
  await Bubble.updateOne({ _id: bubble._id }, { expiresAt: old, diedAt: old });
  expect(await expireBubbleContent({ now })).toMatchObject({ removed: 0 });
  const reportId = response.body.reportId;
  const reports = await request(app).get('/api/moderation/reports').set(auth(admin.token)).expect(200);
  expect(reports.body.reports[0].targetContent).toContain('Conteúdo de teste');
  await request(app).get('/api/moderation/reports/' + reportId + '/evidence').set(auth(reader.token)).expect(403);
  const evidence = await request(app).get('/api/moderation/reports/' + reportId + '/evidence').set(auth(admin.token)).expect(200);
  expect(evidence.headers['cache-control']).toBe('no-store');
  expect(evidence.body.content).toContain('Conteúdo de teste');
  await request(app).patch('/api/moderation/reports/' + reportId).set(auth(admin.token))
    .send({ status: 'resolved', action: 'none', reviewNote: 'Nota de teste' }).expect(200);
  expect(await expireBubbleContent({ now })).toMatchObject({ removed: 1 });
  const report = await ContentReport.findById(reportId).lean();
  for (const field of ['targetContent', 'targetTitle', 'details', 'reviewNote']) expect(report).not.toHaveProperty(field);
  await request(app).patch('/api/moderation/reports/' + reportId).set(auth(admin.token))
    .send({ status: 'pending', action: 'none' }).expect(404);
});

it('não promove filha já expirada nem altera a data de expiração original', async () => {
  const owner = await createTestUser();
  const root = await makeBubble(owner.user._id, { diedAt: null, expiresAt: old });
  const child = await makeBubble(owner.user._id, { parentBubble: root._id, diedAt: null, expiresAt: recent, oxygenLevel: 90 });
  await handleBubbleDeath(root._id);
  const saved = await Bubble.findById(root._id);
  expect(saved.diedAt.getTime()).toBe(old.getTime());
  expect(saved.expiresAt.getTime()).toBe(old.getTime());
  const savedChild = await Bubble.findById(child._id);
  expect(savedChild.expiresAt.getTime()).toBe(recent.getTime());
  expect(String(savedChild.parentBubble)).toBe(String(root._id));
});

it('não envia conteúdo expirado pelo socket e repete limpeza sem duplicar', async () => {
  const owner = await createTestUser(); const reader = await createTestUser();
  const bubble = await makeBubble(owner.user._id);
  const notification = await Notification.create({ recipient: reader.user._id, sender: owner.user._id,
    bubbleId: bubble._id, type: 'comment', content: 'Texto confidencial' });
  const [payload] = await formatNotificationsForSocket([notification]);
  expect(payload.bubbleId).toBeNull();
  expect(JSON.stringify(payload)).not.toContain('Texto confidencial');
  await expireBubbleContent({ now });
  await expireBubbleContent({ now });
  expect(await Archive.countDocuments({ _id: bubble._id })).toBe(1);
});

it('não permite que o autor exclua evidência de denúncia aberta', async () => {
  const owner = await createTestUser(); const reader = await createTestUser();
  const bubble = await makeBubble(owner.user._id, { diedAt: null, expiresAt: new Date(Date.now() + 60000), oxygenLevel: 50 });
  await request(app).post('/api/bubbles/' + bubble._id + '/reports').set(auth(reader.token))
    .send({ reason: 'other' }).expect(201);
  await request(app).delete('/api/bubbles/' + bubble._id).set(auth(owner.token)).expect(409);
  expect(await Bubble.exists({ _id: bubble._id })).not.toBeNull();
  expect(await ContentReport.exists({ bubble: bubble._id, status: 'pending' })).not.toBeNull();
});

it('recusa curtida se a bolha expira entre a leitura e a escrita atômica', async () => {
  const owner = await createTestUser(); const reader = await createTestUser();
  const bubble = await makeBubble(owner.user._id, { diedAt: null, expiresAt: new Date(Date.now() + 60000), oxygenLevel: 50 });
  const original = Bubble.findOneAndUpdate.bind(Bubble);
  const race = vi.spyOn(Bubble, 'findOneAndUpdate').mockImplementationOnce((...args) => ({
    select: fields => ({ exec: async () => {
      await Bubble.updateOne({ _id: bubble._id }, { expiresAt: new Date(Date.now() - 1000) });
      return original(...args).select(fields).exec();
    } }),
  }));
  try {
    await request(app).patch('/api/bubbles/' + bubble._id + '/like').set(auth(reader.token)).expect(410);
    const saved = await Bubble.findById(bubble._id).lean();
    expect(saved.likes).toHaveLength(0);
    expect(saved.expiresAt.getTime()).toBeLessThan(Date.now());
  } finally { race.mockRestore(); }
});
