// Credenciais fictícias para o fluxo OAuth simulado nos testes.
process.env.GOOGLE_CLIENT_ID = 'test-client-id';
process.env.GOOGLE_CLIENT_SECRET = 'test-client-secret';
process.env.GOOGLE_CALLBACK_URL = 'http://localhost:5000/api/auth/google/callback';
process.env.FRONTEND_URL = 'http://localhost:5173';

// ============================================================
// BOLHA - TESTES DE SEGURANÇA: OAuth Google com parâmetro state
// Valida a correção da falha: "OAuth do Google não usa state".
// Cobertura: geração de state, vinculação à sessão, validação,
// consumo (não reutilização) e rejeição de state ausente/inválido.
// ============================================================

const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

const http = require('http');
const express = require('express');
const cookieParser = require('cookie-parser');
const session = require('express-session');
const { googleAuth, googleCallback } = require('../../src/controllers/authController');

const {
  startMemoryServer,
  stopMemoryServer,
  clearDatabase,
} = require('../setup');

const originalFetch = global.fetch;
global.fetch = async (url) => {
  const s = String(url);
  if (s.includes('/token')) {
    return { ok: true, json: async () => ({ id_token: 'fake.id.token' }) };
  }
  if (s.includes('tokeninfo')) {
    return {
      ok: true,
      json: async () => ({
        aud: process.env.GOOGLE_CLIENT_ID,
        email_verified: 'true',
        email: 'oauthstate@example.com',
        sub: 'google_sub_oauth_state',
        given_name: 'OAuth State',
      }),
    };
  }
  return originalFetch(url);
};

let app, server, agent;

const createTestApp = () => {
  const a = express();
  a.use(cookieParser());
  a.use(
    session({
      name: 'bolha.sid',
      secret: process.env.SESSION_SECRET || process.env.JWT_SECRET,
      resave: false,
      saveUninitialized: false,
      cookie: { httpOnly: true, secure: false, sameSite: 'lax', maxAge: 15 * 60 * 1000 },
    })
  );
  a.get('/auth/google', googleAuth);
  a.get('/auth/google/callback', googleCallback);
  return a;
};

const getStateFromRedirect = (res) => {
  expect(res.status).toBe(302);
  expect(res.headers.location).toContain('accounts.google.com/o/oauth2/v2/auth');
  return new URL(res.headers.location).searchParams.get('state');
};

// ============================================================
describe('OAuth Google — parâmetro state (anti-CSRF login)', () => {
  beforeAll(async () => {
    await startMemoryServer();
    app = createTestApp();
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, resolve));
    agent = require('supertest').agent(app);
  });

  afterAll(async () => {
    global.fetch = originalFetch;
    if (server?.listening) {
      await new Promise((resolve) => server.close(resolve));
    }
    await stopMemoryServer();
  });

  afterEach(async () => {
    await clearDatabase();
  });

  it('GET /auth/google gera state imprevisível na URL de autorização', async () => {
    const state = getStateFromRedirect(await agent.get('/auth/google'));
    expect(state).toBeDefined();
    expect(state.length).toBeGreaterThan(16);
  });

  it('callback com state válido passa pela validação de state (não é invalid_oauth_state)', async () => {
    const state = getStateFromRedirect(await agent.get('/auth/google'));
    const res = await agent.get('/auth/google/callback').query({ code: 'fake_code', state });
    // O state válido faz o fluxo prosseguir além da validação de state.
    // (O desfecho final depende do token Google; aqui o que importa é que
    //  NÃO é rejeitado por estado inválido/ausente.)
    expect(res.headers.location).not.toContain('error=invalid_oauth_state');
  });

  it('callback sem state é rejeitado com invalid_oauth_state', async () => {
    const res = await agent.get('/auth/google/callback').query({ code: 'fake_code' });
    expect(res.status).toBe(302);
    expect(res.headers.location).toContain('error=invalid_oauth_state');
  });

  it('callback com state inválido é rejeitado com invalid_oauth_state', async () => {
    await agent.get('/auth/google');
    const res = await agent
      .get('/auth/google/callback')
      .query({ code: 'fake_code', state: 'estado_falso_invalido' });
    expect(res.status).toBe(302);
    expect(res.headers.location).toContain('error=invalid_oauth_state');
  });

  it('state é consumido e não pode ser reutilizado', async () => {
    const state = getStateFromRedirect(await agent.get('/auth/google'));
    const first = await agent.get('/auth/google/callback').query({ code: 'c1', state });
    expect(first.headers.location).not.toContain('error=invalid_oauth_state');
    const second = await agent.get('/auth/google/callback').query({ code: 'c2', state });
    expect(second.status).toBe(302);
    expect(second.headers.location).toContain('error=invalid_oauth_state');
  });
});
