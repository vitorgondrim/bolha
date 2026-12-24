const request = require('supertest');
const mongoose = require('mongoose');
const { startMemoryServer, stopMemoryServer, clearDatabase, createApp, createTestUser } = require('../setup');
const Bubble = require('../../src/models/Bubble');
const bubbleRoutes = require('../../src/routes/bubbleRoutes');

describe('Contextos de comentários', () => {
  let app;
  beforeAll(async () => {
    await startMemoryServer();
    app = createApp();
    app.use('/api/bubbles', bubbleRoutes);
  });
  afterEach(clearDatabase);
  afterAll(stopMemoryServer);

  it('mantém respostas na mesma bolha e permite navegar por vários níveis', async () => {
    const a = await createTestUser();
    const b = await createTestUser();
    const c = await createTestUser();
    const bubble = await Bubble.create({
      title: 'Assunto de teste', content: 'Ideia original', author: a.user._id,
      expiresAt: new Date(Date.now() + 3600000),
      comments: [{ author: a.user._id, text: 'Comentário raiz' }],
    });
    const rootId = String(bubble.comments[0]._id);
    const base = '/api/bubbles/' + bubble._id;
    const auth = token => ({ Authorization: 'Bearer ' + token });
    const before = bubble.expiresAt.getTime();
    const reply = await request(app).post(base + '/comment').set(auth(b.token))
      .send({ text: 'Resposta', parentCommentId: rootId }).expect(201);
    const replyId = reply.body.comments.find(c => c.text === 'Resposta')._id;
    await request(app).post(base + '/comment').set(auth(c.token))
      .send({ text: 'Resposta da resposta', parentCommentId: replyId }).expect(201);
    const saved = await Bubble.findById(bubble._id).lean();
    const deep = saved.comments.find(c => c.text === 'Resposta da resposta');
    expect(String(deep.parentCommentId)).toBe(String(replyId));
    expect(saved.expiresAt.getTime()).toBe(before + 120000);
    const roots = await request(app).get(base + '/comments?parentCommentId=root').set(auth(a.token)).expect(200);
    expect(roots.body.comments.map(c => c.text)).toEqual(['Comentário raiz']);
    const children = await request(app).get(base + '/comments?parentCommentId=' + rootId).set(auth(a.token)).expect(200);
    expect(children.body.comments.map(c => c.text)).toEqual(['Resposta']);
    const context = await request(app).get(base + '/comments/' + deep._id).set(auth(a.token)).expect(200);
    expect(context.body.ancestors.map(c => c.text)).toEqual(['Comentário raiz', 'Resposta']);
    expect(context.body.comment.text).toBe('Resposta da resposta');
    await request(app).get(base + '/comments/' + deep._id).expect(401);
  });

  it('rejeita pai de outra bolha, inválido ou oculto sem aumentar a vida', async () => {
    const a = await createTestUser();
    const b = await createTestUser();
    const first = await Bubble.create({ title: 'Primeira', content: 'Texto', author: a.user._id,
      expiresAt: new Date(Date.now() + 3600000),
      comments: [{ author: a.user._id, text: 'Oculto', isHiddenByModeration: true }] });
    const second = await Bubble.create({ title: 'Segunda', content: 'Texto', author: a.user._id,
      expiresAt: new Date(Date.now() + 3600000) });
    const base = '/api/bubbles/' + second._id;
    const auth = { Authorization: 'Bearer ' + b.token };
    await request(app).post(base + '/comment').set(auth).send({ text: 'Teste', parentCommentId: 'inválido' }).expect(400);
    await request(app).post(base + '/comment').set(auth)
      .send({ text: 'Teste', parentCommentId: String(first.comments[0]._id) }).expect(404);
    await request(app).post('/api/bubbles/' + first._id + '/comment').set(auth)
      .send({ text: 'Teste', parentCommentId: String(first.comments[0]._id) }).expect(404);
    await request(app).get('/api/bubbles/' + first._id + '/comments/' + first.comments[0]._id).set(auth).expect(404);
    expect(await Bubble.findById(second._id).then(b => b.comments.length)).toBe(0);
    expect(mongoose.connection.name).toBe('bolha_test');
  });

  it('mantém comentários antigos na raiz e bloqueia bolhas expiradas', async () => {
    const a = await createTestUser();
    const live = await Bubble.create({ title: 'Sem respostas', content: 'Texto', author: a.user._id,
      expiresAt: new Date(Date.now() + 3600000) });
    const auth = { Authorization: 'Bearer ' + a.token };
    const base = '/api/bubbles/' + live._id;
    const empty = await request(app).get(base + '/comments?parentCommentId=root').set(auth).expect(200);
    expect(empty.body.comments).toEqual([]);
    await Bubble.updateOne({ _id: live._id }, { $push: { comments: {
      _id: new mongoose.Types.ObjectId(), author: a.user._id, text: 'Comentário legado', createdAt: new Date(),
    } } });
    const roots = await request(app).get(base + '/comments?parentCommentId=root').set(auth).expect(200);
    expect(roots.body.comments.map(c => c.text)).toEqual(['Comentário legado']);
    await Bubble.updateOne({ _id: live._id }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    await request(app).get(base + '/comments?parentCommentId=root').set(auth).expect(404);
    await request(app).get(base + '/comments/' + roots.body.comments[0]._id).set(auth).expect(404);
    await request(app).post(base + '/comment').set(auth).send({ text: 'Tarde demais' }).expect(410);
  });
});
