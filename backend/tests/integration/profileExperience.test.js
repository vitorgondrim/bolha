const request = require('supertest');
const { startMemoryServer, stopMemoryServer, clearDatabase, createApp, createTestUser } = require('../setup');
const User = require('../../src/models/User');
const Bubble = require('../../src/models/Bubble');
const userRoutes = require('../../src/routes/userRoutes');
const { createTestBubbleRouter } = require('../helpers/testRouter');
const { archiveBubbleReceipts } = require('../../src/services/profileInteractionHistory');

describe('Perfil e histórico de interações', () => {
  let app;
  beforeAll(async () => {
    await startMemoryServer();
    app = createApp();
    app.use('/api/users', userRoutes);
    app.use('/api/bubbles', createTestBubbleRouter());
  });
  afterEach(clearDatabase);
  afterAll(stopMemoryServer);
  const auth = token => ({ Authorization: `Bearer ${token}` });

  it('valida e persiste nome e ordem de conquistas reais', async () => {
    const owner = await createTestUser({ totalBubblesCreated: 25, totalSoprosGiven: 15, timesLeaked: 5, maxBubbleLifeMinutes: 1440 });
    const patch = data => request(app).patch('/api/users/update').set(auth(owner.token)).send(data);
    await patch({ displayName: 'x'.repeat(41) }).expect(400);
    await patch({ featuredBadges: ['inventada'] }).expect(400);
    await patch({ featuredBadges: ['fura_bolha', 'fura_bolha'] }).expect(400);
    await patch({ displayName: '  Nome de Teste  ', featuredBadges: ['sobrevivente', 'fura_bolha', 'o_estouro'] }).expect(200);
    const response = await request(app).get('/api/users/me').set(auth(owner.token)).expect(200);
    expect(response.body.user.displayName).toBe('Nome de Teste');
    expect(response.body.user.username).toBe(owner.user.username);
    expect(response.body.user.featuredBadges).toEqual(['sobrevivente', 'fura_bolha', 'o_estouro']);
    expect(response.body.badges).toHaveLength(4);
    await patch({ featuredBadges: [] }).expect(200);
    expect((await User.findById(owner.user._id).lean()).featuredBadges).toEqual([]);
  });

  it('deduplica curtidas, mantém sopros e comentários após expiração e exclusão', async () => {
    const owner = await createTestUser();
    const actor = await createTestUser();
    const bubble = await Bubble.create({ title: 'Teste', content: 'Texto', author: owner.user._id, expiresAt: new Date(Date.now() + 3600000) });
    const base = `/api/bubbles/${bubble._id}`;
    await request(app).patch(base + '/like').set(auth(actor.token)).expect(200);
    await request(app).patch(base + '/like').set(auth(actor.token)).expect(200);
    await request(app).patch(base + '/like').set(auth(actor.token)).expect(200);
    await request(app).post(base + '/sopro').set(auth(actor.token)).expect(200);
    await request(app).post(base + '/comment').set(auth(actor.token)).send({ text: 'Ideia' }).expect(201);
    const detail = await request(app).get(base).set(auth(actor.token)).expect(200);
    expect(JSON.stringify(detail.body)).not.toContain('profileReceipts');
    await archiveBubbleReceipts(bubble._id);
    await archiveBubbleReceipts(bubble._id);
    await Bubble.updateOne({ _id: bubble._id }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    const get = () => request(app).get('/api/users/me').set(auth(owner.token)).expect(200);
    expect((await get()).body.user.receivedInteractions).toEqual({ likes: 1, sopros: 1, comments: 1, coverage: 'since_activation' });
    await Bubble.deleteOne({ _id: bubble._id }); // Simulates physical TTL in the isolated database.
    expect((await get()).body.user.receivedInteractions).toEqual({ likes: 1, sopros: 1, comments: 1, coverage: 'since_activation' });
  });

  it('não atribui autoações, bolhas anônimas ou histórico anterior sem evidência', async () => {
    const owner = await createTestUser();
    const actor = await createTestUser();
    const legacy = await Bubble.create({ title: 'Legado', content: 'Texto', author: owner.user._id,
      likes: [actor.user._id], expiresAt: new Date(Date.now() + 3600000) });
    const anonymous = await Bubble.create({ title: 'Anônima', content: 'Texto', author: owner.user._id,
      isAnonymous: true, expiresAt: new Date(Date.now() + 3600000) });
    await request(app).patch(`/api/bubbles/${anonymous._id}/like`).set(auth(actor.token)).expect(200);
    await request(app).post(`/api/bubbles/${legacy._id}/comment`).set(auth(owner.token)).send({ text: 'Minha ideia' }).expect(201);
    const profile = await request(app).get('/api/users/me').set(auth(owner.token)).expect(200);
    expect(profile.body.user.receivedInteractions).toEqual({ likes: 0, sopros: 0, comments: 0, coverage: 'since_activation' });
  });
});
