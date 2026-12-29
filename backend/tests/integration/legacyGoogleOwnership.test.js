const request = require('supertest');
const { startMemoryServer, stopMemoryServer, clearDatabase, createApp, createTestSession } = require('../setup');
const User = require('../../src/models/User');
const RefreshSession = require('../../src/models/RefreshSession');
const routes = require('../../src/routes/authRoutes');
const { protect } = require('../../src/middlewares/authMiddleware');

describe('Google legado com titularidade comprovada', () => {
  let app, fetchSpy;
  beforeAll(async () => {
    await startMemoryServer();
    app = createApp();
    app.use('/api/auth', routes);
    app.get('/private', protect, (req, res) => res.json({ role: req.user.role }));
  });
  beforeEach(() => {
    fetchSpy = vi.spyOn(globalThis, 'fetch');
  });
  afterEach(async () => {
    fetchSpy.mockRestore();
    vi.restoreAllMocks();
    await clearDatabase();
  });
  afterAll(async () => { await stopMemoryServer(); });

  async function google(sub, email) {
    fetchSpy.mockImplementation(async url => ({
      ok: true,
      json: async () => String(url).includes('/tokeninfo')
        ? { sub, email, email_verified: true, aud: process.env.GOOGLE_CLIENT_ID }
        : { id_token: 'fixture-id-token' },
    }));
    const agent = request.agent(app);
    const start = await agent.get('/api/auth/google');
    const state = new URL(start.headers.location).searchParams.get('state');
    return agent.get('/api/auth/google/callback').query({ code: 'fixture', state });
  }

  it.each(['user', 'moderator', 'admin'])('atualiza conta Google legada %s sem alterar a permissão', async role => {
    const user = await User.create({
      username: 'legacy_google', email: 'legacy@example.test', googleId: 'legacy-sub',
      authProvider: 'google', emailVerifiedAt: null, role,
    });
    const oldToken = await createTestSession(user);
    const result = await google('legacy-sub', 'legacy@example.test');
    expect(result.headers.location).toContain('/auth/google/success');
    const updated = await User.findById(user._id).lean();
    expect(updated.role).toBe(role);
    expect(updated.emailVerifiedAt).toBeTruthy();
    expect(updated.authVersion).toBe(1);
    expect(await RefreshSession.countDocuments({ user: user._id, revokedAt: { $ne: null } })).toBe(1);
    await request(app).get('/private').set('Authorization', 'Bearer ' + oldToken).expect(401);
    const cookies = result.headers['set-cookie'];
    const profile = await request(app).get('/private').set('Cookie', cookies).expect(200);
    expect(profile.body.role).toBe(role);
    const again = await google('legacy-sub', 'legacy@example.test');
    expect(again.headers.location).toContain('/auth/google/success');
    expect((await User.findById(user._id).lean()).authVersion).toBe(1);
  });

  it('não vincula por e-mail, nem libera conta privilegiada com identidade inconsistente', async () => {
    const user = await User.create({
      username: 'legacy_admin', email: 'admin@example.test', googleId: 'admin-sub',
      authProvider: 'google', role: 'admin', emailVerifiedAt: null,
    });
    expect((await google('different-sub', 'admin@example.test')).headers.location).toContain('google_account_collision');
    expect((await google('admin-sub', 'other@example.test')).headers.location).toContain('account_review_required');
    const stored = await User.findById(user._id).lean();
    expect(stored.emailVerifiedAt).toBeNull();
    expect(stored.role).toBe('admin');
    expect(stored.googleId).toBe('admin-sub');
  });

  it('recusa vínculo legado com senha local, inclusive para administrador', async () => {
    const user = await User.create({
      username: 'unsafe_admin', email: 'unsafe@example.test', googleId: 'unsafe-sub',
      authProvider: 'google', password: 'fixture-password', role: 'admin', emailVerifiedAt: null,
    });
    expect((await google('unsafe-sub', 'unsafe@example.test')).headers.location).toContain('google_account_collision');
    expect((await User.findById(user._id).lean()).emailVerifiedAt).toBeNull();
  });

  it('pede nova tentativa se a atualização condicional falhar', async () => {
    const user = await User.create({
      username: 'racing_google', email: 'racing@example.test', googleId: 'race-sub',
      authProvider: 'google', emailVerifiedAt: null,
    });
    vi.spyOn(User, 'findOneAndUpdate').mockResolvedValueOnce(null);
    const result = await google('race-sub', 'racing@example.test');
    expect(result.headers.location).toContain('google_auth_retry');
    expect(result.headers['set-cookie']?.some(cookie => cookie.startsWith('token='))).toBeFalsy();
    expect((await User.findById(user._id).lean()).emailVerifiedAt).toBeNull();
  });
});
