const request = require('supertest');
const { startMemoryServer, stopMemoryServer, clearDatabase, createApp, createTestUser } = require('../setup');
const { createTestBubbleRouter } = require('../helpers/testRouter');
const uploadRoutes = require('../../src/routes/uploadRoutes');
const MediaAsset = require('../../src/models/MediaAsset');
const Bubble = require('../../src/models/Bubble');
const provider = require('../../src/services/mediaProvider');
const { retryPendingMediaCleanup } = require('../../src/services/ownedMedia');

describe('propriedade de mídia', () => {
  let app, upload, destroy, previousCloud;
  beforeAll(async () => {
    await startMemoryServer();
    previousCloud = provider.cloudinary.config().cloud_name;
    provider.cloudinary.config({ cloud_name: 'fixture' });
    upload = vi.spyOn(provider, 'upload').mockImplementation(async (_buffer, publicId) => ({
      public_id: publicId, asset_id: 'asset-' + publicId, resource_type: 'image', type: 'upload', format: 'png',
      secure_url: `https://res.cloudinary.com/fixture/image/upload/${publicId}.png`,
    }));
    destroy = vi.spyOn(provider, 'destroy').mockResolvedValue(undefined);
    app = createApp();
    app.use('/api/upload', uploadRoutes);
    app.use('/api/bubbles', createTestBubbleRouter());
  });
  afterEach(async () => { await clearDatabase(); upload.mockClear(); destroy.mockClear(); });
  afterAll(async () => { vi.restoreAllMocks(); provider.cloudinary.config({ cloud_name: previousCloud }); await stopMemoryServer(); });
  const auth = token => ({ Authorization: `Bearer ${token}` });
  const picture = (token, field = 'media') => {
    const path = field === 'media' ? '/api/bubbles' : '/api/upload/' + field;
    const req = field === 'media' ? request(app).post(path) : request(app).patch(path);
    if (field === 'media') req.field('title', 'Imagem de teste').field('content', 'Texto de teste').field('subject', 'Geral');
    return req.set(auth(token)).attach(field, Buffer.from('fixture'), { filename: 'fixture.png', contentType: 'image/png' });
  };
  const fromUrl = (token, url) => request(app).post('/api/bubbles').set(auth(token))
    .send({ title: 'Outra bolha', content: 'Texto de teste', subject: 'Geral', mediaUrl: url });

  it('impede associar ou destruir mídia de outra conta por URL ou ID', async () => {
    const a = await createTestUser(); const b = await createTestUser();
    const created = await picture(b.token).expect(201);
    const url = created.body.bubble.mediaUrl;
    const asset = await MediaAsset.findOne({ url });
    await fromUrl(a.token, url).expect(403);
    await request(app).patch('/api/upload/cover-url').set(auth(a.token)).send({ coverUrl: url }).expect(403);
    await request(app).patch('/api/upload/cover-url').set(auth(a.token))
      .send({ coverUrl: `https://res.cloudinary.com/fixture/image/upload/${asset.publicId}.png?fake=1` }).expect(403);
    await request(app).patch('/api/upload/cover-url').set(auth(a.token))
      .send({ coverUrl: asset.assetId, assetId: asset._id, publicId: asset.publicId }).expect(403);
    const dottedHost = await fromUrl(a.token, url.replace('res.cloudinary.com', 'res.cloudinary.com.'));
    expect([403, 422]).toContain(dottedHost.status);
    await request(app).delete('/api/bubbles/' + created.body.bubble._id).set(auth(a.token)).expect(403);
    expect(destroy).not.toHaveBeenCalled();
    expect((await MediaAsset.findById(asset._id)).references).toHaveLength(1);
  });

  it('mantém a mídia compartilhada até remover a última referência própria', async () => {
    const a = await createTestUser();
    const first = (await picture(a.token).expect(201)).body.bubble;
    const second = (await fromUrl(a.token, first.mediaUrl).expect(201)).body.bubble;
    await request(app).patch('/api/upload/cover-url').set(auth(a.token)).send({ coverUrl: first.mediaUrl }).expect(200);
    await request(app).delete('/api/bubbles/' + first._id).set(auth(a.token)).expect(200);
    await request(app).delete('/api/bubbles/' + second._id).set(auth(a.token)).expect(200);
    expect(destroy).not.toHaveBeenCalled();
    await request(app).patch('/api/upload/cover-url').set(auth(a.token)).send({ coverUrl: 'https://images.example.test/cover.png' }).expect(200);
    expect(destroy).toHaveBeenCalledTimes(1);
    expect((await MediaAsset.findOne({ url: first.mediaUrl })).state).toBe('deleted');
  });

  it('substitui avatar e capa próprios e preserva mídia legada ou externa sem registro', async () => {
    const a = await createTestUser();
    const avatar = await picture(a.token, 'avatar').expect(200);
    await picture(a.token, 'avatar').expect(200);
    expect(destroy).toHaveBeenCalledTimes(1);
    const cover = await picture(a.token, 'cover').expect(200);
    await request(app).patch('/api/upload/cover-url').set(auth(a.token)).send({ coverUrl: 'https://images.example.test/other.png' }).expect(200);
    expect(destroy).toHaveBeenCalledTimes(2);
    const legacy = await Bubble.create({ author: a.user._id, title: 'Legado', content: 'Texto',
      mediaUrl: 'https://res.cloudinary.com/fixture/image/upload/legacy.png', expiresAt: new Date(Date.now() + 3600000) });
    await request(app).delete('/api/bubbles/' + legacy._id).set(auth(a.token)).expect(200);
    expect(destroy).toHaveBeenCalledTimes(2);
    expect(avatar.body.avatarUrl).toBeTruthy(); expect(cover.body.coverUrl).toBeTruthy();
  });

  it('retém o ativo se ainda existir referência legada sem vínculo', async () => {
    const a = await createTestUser(); const b = await createTestUser();
    const bubble = (await picture(a.token).expect(201)).body.bubble;
    await Bubble.create({ author: b.user._id, title: 'Legado', content: 'Texto',
      mediaUrl: bubble.mediaUrl, expiresAt: new Date(Date.now() + 3600000) });
    await request(app).delete('/api/bubbles/' + bubble._id).set(auth(a.token)).expect(200);
    expect(destroy).not.toHaveBeenCalled();
    expect((await MediaAsset.findOne({ url: bubble.mediaUrl })).state).toBe('retained');
  });

  it('faz rollback de upload sem vínculo e repete exclusão confirmada após falha', async () => {
    const a = await createTestUser();
    await request(app).post('/api/bubbles').set(auth(a.token)).field('title', '')
      .field('content', 'Texto').attach('media', Buffer.from('fixture'), { filename: 'fixture.png', contentType: 'image/png' }).expect(422);
    await vi.waitFor(async () => expect(await MediaAsset.countDocuments({ state: 'deleted' })).toBe(1));
    const bubble = (await picture(a.token).expect(201)).body.bubble;
    destroy.mockRejectedValueOnce(new Error('provider unavailable'));
    await request(app).delete('/api/bubbles/' + bubble._id).set(auth(a.token)).expect(200);
    expect((await MediaAsset.findOne({ url: bubble.mediaUrl })).state).toBe('deleting');
    await retryPendingMediaCleanup();
    expect((await MediaAsset.findOne({ url: bubble.mediaUrl })).state).toBe('deleted');
    const calls = destroy.mock.calls.length;
    await retryPendingMediaCleanup();
    expect(destroy).toHaveBeenCalledTimes(calls);
  });

  it('falha fechado no upload e nunca destrói uma identidade inválida', async () => {
    const a = await createTestUser();
    upload.mockRejectedValueOnce(new Error('upload failed'));
    await picture(a.token).expect(502);
    upload.mockResolvedValueOnce({ public_id: 'wrong', asset_id: 'wrong', resource_type: 'image', type: 'upload',
      format: 'png', secure_url: 'https://res.cloudinary.com/fixture/image/upload/wrong.png' });
    await picture(a.token).expect(502);
    expect(await MediaAsset.countDocuments()).toBe(0);
    expect(destroy).not.toHaveBeenCalled();
  });
});
