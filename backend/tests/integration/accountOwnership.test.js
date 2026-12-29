const request = require('supertest');
const jwt = require('jsonwebtoken');
const { startMemoryServer, stopMemoryServer, clearDatabase, createApp, createTestUser } = require('../setup');
const User = require('../../src/models/User');
const Verification = require('../../src/models/EmailVerification');
const RefreshSession = require('../../src/models/RefreshSession');
const mail = require('../../src/services/verificationEmail');
const routes = require('../../src/routes/authRoutes');
const { protect } = require('../../src/middlewares/authMiddleware');
const { socketAuthMiddleware } = require('../../src/middlewares/socketAuthMiddleware');
const { consumeChallenge } = require('../../src/services/emailChallenges');

describe('titularidade de contas', () => {
  let app, code, delivery;
  beforeAll(async () => {
    await startMemoryServer();
    app = createApp();
    app.use('/api/auth', routes);
    app.get('/private', protect, (_req, res) => res.sendStatus(200));
    delivery = vi.spyOn(mail, 'sendVerificationEmail').mockImplementation(async (_email, value) => { code = value; });
  });
  afterEach(async () => { await clearDatabase(); delivery.mockClear(); });
  afterAll(async () => { vi.restoreAllMocks(); await stopMemoryServer(); });
  const post = (path, data) => request(app).post('/api/auth/' + path).send({ ...data, inviteCode: process.env.BOLHA_INVITE_CODE });
  const register = email => post('register', { username: 'test_' + email.split('@')[0], email, password: 'ignored123' });
  const confirm = (email, value = code) => post('confirm-email', { email, code: value, password: 'FreshPassword123' });

  it('bloqueia cadastro e confirmação sem convite válido', async () => {
    const missing = await request(app).post('/api/auth/register').send({ username: 'outside', email: 'outside@example.test' });
    expect(missing.status).toBe(403);
    expect((await request(app).post('/api/auth/confirm-email').send({ inviteCode: 'incorreto' })).status).toBe(403);
    expect((await request(app).post('/api/auth/google-invite').send({ inviteCode: 'incorreto' })).status).toBe(403);
    expect(await User.countDocuments()).toBe(0);
  });

  it('não cria conta, sessão nem guarda senha antes da prova; código é único', async () => {
    const response = await register('alice@example.test');
    expect(response.status).toBe(202);
    expect(response.headers['set-cookie']).toBeUndefined();
    expect(JSON.stringify(response.body)).not.toContain(code);
    expect(await User.countDocuments()).toBe(0);
    const pending = await Verification.findOne().lean();
    expect(pending.password).toBeUndefined();
    expect(pending.codeHash).not.toBe(code);
    expect((await confirm('alice@example.test', '999999' === code ? '111111' : '999999')).status).toBe(400);
    const confirmed = await confirm('alice@example.test');
    expect(confirmed.status).toBe(201);
    expect(confirmed.headers['set-cookie']).toBeDefined();
    expect((await confirm('alice@example.test')).status).toBe(400);
    expect((await post('login', { email: 'alice@example.test', password: 'FreshPassword123' })).status).toBe(200);
  });

  it('limita tentativas, expira e limita reenvio', async () => {
    await register('bob@example.test');
    expect((await post('resend-code', { email: 'bob@example.test' })).status).toBe(429);
    const wrong = code === '999999' ? '111111' : '999999';
    for (let i = 0; i < 5; i++) expect(await consumeChallenge('bob@example.test', 'register', wrong)).toBeNull();
    expect((await confirm('bob@example.test')).status).toBe(400);
    await Verification.updateOne({ email: 'bob@example.test' }, { $set: { expiresAt: new Date(Date.now() - 1000), resendAfter: new Date(0) } });
    expect((await confirm('bob@example.test')).status).toBe(400);
    expect((await post('resend-code', { email: 'bob@example.test' })).status).toBe(202);
    expect((await confirm('bob@example.test')).status).toBe(201);
  });

  it('isola códigos por conta e falha fechado se entrega falhar', async () => {
    await register('one@example.test');
    const first = code;
    await register('two@example.test');
    if (code !== first) expect((await confirm('two@example.test', first)).status).toBe(400);
    delivery.mockRejectedValueOnce(new Error('delivery unavailable'));
    expect((await register('three@example.test')).status).toBe(503);
    expect(await Verification.exists({ email: 'three@example.test' })).toBeNull();
    expect(await User.countDocuments()).toBe(0);
  });

  it('recupera conta local legada com nova senha e revoga sessões, inclusive socket', async () => {
    const { user, token } = await createTestUser({ email: 'legacy@example.test' });
    const login = await post('login', { email: user.email, password: 'password123' });
    const cookies = login.headers['set-cookie'];
    await User.updateOne({ _id: user._id }, { $set: { emailVerifiedAt: null, googleId: 'unsafe-sub' } });
    expect((await post('login', { email: user.email, password: 'password123' })).status).toBe(403);
    expect((await post('request-recovery', { email: user.email })).status).toBe(202);
    expect((await post('confirm-recovery', { email: user.email, code, password: 'NewPassword123' })).status).toBe(200);
    expect((await request(app).get('/private').set('Authorization', 'Bearer ' + token)).status).toBe(401);
    expect((await request(app).post('/api/auth/refresh-token').set('Cookie', cookies)).status).toBe(401);
    let socketError;
    await socketAuthMiddleware({ id: 'test', handshake: { auth: { token }, headers: {} } }, error => { socketError = error; });
    expect(socketError).toBeTruthy();
    expect((await post('login', { email: user.email, password: 'password123' })).status).toBe(401);
    expect((await post('login', { email: user.email, password: 'NewPassword123' })).status).toBe(200);
    expect((await User.findById(user._id).lean()).googleId).toBeUndefined();
    expect(await RefreshSession.countDocuments({ user: user._id, revokedAt: null })).toBeGreaterThanOrEqual(1);
  });

  it('não permite recuperação automática de conta da equipe', async () => {
    const { user } = await createTestUser({ role: 'admin', email: 'admin@example.test', emailVerifiedAt: null });
    expect((await post('request-recovery', { email: user.email })).status).toBe(400);
    expect(delivery).not.toHaveBeenCalled();
  });

  it('logout revoga access e refresh; tokens antigos sem versão são recusados', async () => {
    const { user } = await createTestUser();
    const login = await post('login', { email: user.email, password: 'password123' });
    const cookies = login.headers['set-cookie'];
    const access = cookies.find(c => c.startsWith('token=')).split(';')[0];
    await request(app).post('/api/auth/logout').set('Cookie', cookies).expect(200);
    await request(app).get('/private').set('Cookie', access).expect(401);
    await request(app).post('/api/auth/refresh-token').set('Cookie', cookies).expect(401);
    const old = jwt.sign({ id: user._id }, process.env.JWT_SECRET);
    await request(app).get('/private').set('Authorization', 'Bearer ' + old).expect(401);
  });

  it('desconecta o socket já aberto ao sair', async () => {
    const http = require('http');
    const express = require('express');
    const { Server } = require('socket.io');
    const { io: connect } = require('socket.io-client');
    const serverApp = express();
    const server = http.createServer(serverApp);
    const io = new Server(server);
    io.use(socketAuthMiddleware);
    io.on('connection', socket => socket.join(`session_${socket.authSessionId}`));
    serverApp.use(require('cookie-parser')(), (req, _res, next) => { req.io = io; next(); });
    serverApp.post('/logout', require('../../src/controllers/authController').logout);
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    let socket;
    try {
      const { user } = await createTestUser();
      const login = await post('login', { email: user.email, password: 'password123' });
      const cookies = login.headers['set-cookie'];
      const token = cookies.find(c => c.startsWith('token=')).split(';')[0].slice(6);
      socket = connect(`http://127.0.0.1:${server.address().port}`, { auth: { token }, transports: ['websocket'], reconnection: false });
      await new Promise((resolve, reject) => { socket.once('connect', resolve); socket.once('connect_error', reject); });
      const disconnected = new Promise((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('Socket não desconectou.')), 5000);
        socket.once('disconnect', () => { clearTimeout(timeout); resolve(); });
      });
      await request(serverApp).post('/logout').set('Cookie', cookies).expect(200);
      await disconnected;
    } finally {
      socket?.close();
      await new Promise(resolve => io.close(resolve));
    }
  });

  it('Google não vincula por e-mail e autentica apenas o sub verificado', async () => {
    const { user } = await createTestUser({ email: 'collision@example.test' });
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const google = async (sub, email, invited = true) => {
      fetchSpy.mockImplementation(async url => ({ ok: true, json: async () => String(url).includes('/tokeninfo')
        ? { sub, email, email_verified: true, aud: process.env.GOOGLE_CLIENT_ID }
        : { id_token: 'fixture-id-token' } }));
      const agent = request.agent(app);
      if (invited) await agent.post('/api/auth/google-invite').send({ inviteCode: process.env.BOLHA_INVITE_CODE });
      const start = await agent.get('/api/auth/google');
      const state = new URL(start.headers.location).searchParams.get('state');
      return agent.get('/api/auth/google/callback').query({ code: 'fixture', state });
    };
    try {
      const collision = await google('new-sub', user.email);
      expect(collision.headers.location).toContain('google_account_collision');
      expect((await User.findById(user._id).lean()).googleId).toBeUndefined();
      expect((await google('uninvited-sub', 'uninvited@example.test', false)).headers.location).toContain('mode=google-register');
      expect(await User.exists({ googleId: 'uninvited-sub' })).toBeNull();
      const fresh = await google('fresh-sub', 'google@example.test');
      expect(fresh.headers.location).toContain('/auth/google/success');
      const again = await google('fresh-sub', 'google@example.test', false);
      expect(again.headers.location).toContain('/auth/google/success');
      await User.updateOne({ _id: user._id }, { $set: { googleId: 'unsafe-sub' } });
      expect((await google('unsafe-sub', user.email)).headers.location).toContain('google_account_collision');
    } finally { fetchSpy.mockRestore(); }
  });

  it('Google pede só convite no primeiro acesso e nunca envia código de e-mail', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async url => ({
      ok: true, json: async () => String(url).includes('/tokeninfo')
        ? { sub: 'new-google-sub', email: 'new-google@example.test', email_verified: true, aud: process.env.GOOGLE_CLIENT_ID }
        : { id_token: 'fixture-id-token' },
    }));
    const agent = request.agent(app);
    try {
      const start = await agent.get('/api/auth/google');
      const state = new URL(start.headers.location).searchParams.get('state');
      const callback = await agent.get('/api/auth/google/callback').query({ code: 'fixture', state });
      expect(callback.headers.location).toContain('mode=google-register');
      expect((await agent.get('/api/auth/google-registration-status')).body.ready).toBe(true);
      expect((await request(app).get('/api/auth/google-registration-status')).body.ready).toBe(false);
      expect(await User.countDocuments()).toBe(0);
      expect((await agent.post('/api/auth/google-register').send({ inviteCode: 'wrong' })).status).toBe(403);
      const completed = await agent.post('/api/auth/google-register').send({ inviteCode: process.env.BOLHA_INVITE_CODE });
      expect(completed.status).toBe(200);
      expect(completed.headers['set-cookie']).toBeDefined();
      const user = await User.findOne({ googleId: 'new-google-sub' });
      expect(user.authProvider).toBe('google');
      expect(user.emailVerifiedAt).toBeTruthy();
      expect(user.password).toBeFalsy();
      expect((await agent.post('/api/auth/google-register').send({ inviteCode: process.env.BOLHA_INVITE_CODE })).status).toBe(400);
      expect((await agent.get('/api/auth/google-registration-status')).body.ready).toBe(false);
      expect(delivery).not.toHaveBeenCalled();
    } finally { fetchSpy.mockRestore(); }
  });

  it('permite cadastro local sem convite, mantendo código de e-mail e titularidade Google', async () => {
    vi.stubEnv('BOLHA_LOCAL_E2E', '1');
    vi.stubEnv('BOLHA_INVITE_REQUIRED', 'false');
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    try {
      expect((await request(app).get('/api/auth/registration-policy')).body.inviteRequired).toBe(false);
      const registered = await request(app).post('/api/auth/register')
        .send({ username: 'sem_convite', email: 'open@example.test' });
      expect(registered.status).toBe(202);
      expect(registered.headers['set-cookie']).toBeUndefined();
      const confirmed = await request(app).post('/api/auth/confirm-email')
        .send({ email: 'open@example.test', code, password: 'FreshPassword123' });
      expect(confirmed.status).toBe(201);
      delivery.mockClear();
      const google = async (sub, email) => {
        fetchSpy.mockImplementation(async url => ({ ok: true, json: async () => String(url).includes('/tokeninfo')
          ? { sub, email, email_verified: true, aud: process.env.GOOGLE_CLIENT_ID }
          : { id_token: 'fixture-id-token' } }));
        const agent = request.agent(app);
        const start = await agent.get('/api/auth/google');
        const state = new URL(start.headers.location).searchParams.get('state');
        return agent.get('/api/auth/google/callback').query({ code: 'fixture', state });
      };
      expect((await google('open-sub', 'google-open@example.test')).headers.location).toContain('/auth/google/success');
      expect((await google('open-sub', 'google-open@example.test')).headers.location).toContain('/auth/google/success');
      expect((await google('other-sub', 'open@example.test')).headers.location).toContain('google_account_collision');
      expect(delivery).not.toHaveBeenCalled();
      vi.stubEnv('BOLHA_INVITE_REQUIRED', 'true');
      expect((await request(app).get('/api/auth/registration-policy')).body.inviteRequired).toBe(true);
      expect((await request(app).post('/api/auth/register').send({})).status).toBe(403);
      vi.stubEnv('BOLHA_INVITE_REQUIRED', 'false');
      vi.stubEnv('NODE_ENV', 'production');
      expect((await request(app).get('/api/auth/registration-policy')).body.inviteRequired).toBe(true);
    } finally {
      fetchSpy.mockRestore();
      vi.unstubAllEnvs();
    }
  });
});
