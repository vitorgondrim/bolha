const request = require('supertest');
const { startMemoryServer, stopMemoryServer, clearDatabase, createApp, createTestUser } = require('../setup');
const authRoutes = require('../../src/routes/authRoutes');
const User = require('../../src/models/User');

describe('registration theme choices', () => {
  let app;

  beforeAll(async () => {
    await startMemoryServer();
    app = createApp();
    app.use('/api/auth', authRoutes);
  });

  afterAll(async () => {
    await stopMemoryServer();
  });

  afterEach(async () => {
    await clearDatabase();
  });

  it('creates an account without asking for themes', async () => {
    const response = await request(app).post('/api/auth/register').send({
      username: 'theme_signup',
      email: 'theme-signup@example.test',
      password: 'BolhaLocal123',
    });

    expect(response.status).toBe(201);
    expect(response.body.user.commonThemes).toEqual([]);
    const savedUser = await User.findOne({ username: 'theme_signup' }).lean();
    expect(savedUser.commonThemes).toEqual(response.body.user.commonThemes);
    expect(response.headers['set-cookie']).toBeDefined();
  });

  it('does not block registration because an old client sent a partial theme selection', async () => {
    const response = await request(app).post('/api/auth/register').send({
      username: 'theme_skip',
      email: 'theme-skip@example.test',
      password: 'BolhaLocal123',
      commonThemes: ['Esportes'],
    });

    expect(response.status).toBe(201);
    expect(response.body.user.commonThemes).toEqual([]);
    const savedUser = await User.findOne({ username: 'theme_skip' }).lean();
    expect(savedUser.commonThemes).toEqual([]);
  });

  it.each(['identifier_login', '@identifier_login'])('logs in with username identifier %s', async (identifier) => {
    await createTestUser({ username: 'identifier_login', email: 'identifier@example.test' });
    const response = await request(app).post('/api/auth/login').send({
      email: identifier,
      password: 'password123',
    });

    expect(response.status).toBe(200);
    expect(response.body.user.username).toBe('identifier_login');
    expect(response.headers['set-cookie']).toEqual(expect.arrayContaining([
      expect.stringMatching(/^token=/),
      expect.stringMatching(/^refreshToken=/),
    ]));
  });

  it('logs in with email using the same identifier field', async () => {
    await createTestUser({ username: 'email_identifier', email: 'email-identifier@example.test' });
    const response = await request(app).post('/api/auth/login').send({
      email: 'EMAIL-IDENTIFIER@example.test',
      password: 'password123',
    });

    expect(response.status).toBe(200);
    expect(response.body.user.username).toBe('email_identifier');
  });

});
