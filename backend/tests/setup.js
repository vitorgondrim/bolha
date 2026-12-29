// ============================================================
// BOLHA - TEST SUITE INFRASTRUCTURE
// setup.js — Global test setup with mongodb-memory-server
// Provides: isolated in-memory MongoDB, app factory, auth helper
// ============================================================

const { MongoMemoryServer } = require('mongodb-memory-server');
const mongoose = require('mongoose');
const express = require('express');
const cookieParser = require('cookie-parser');
const session = require('express-session');
const jwt = require('jsonwebtoken');
const User = require('../src/models/User');
const RefreshSession = require('../src/models/RefreshSession');
const crypto = require('crypto');

// ─── Global mongo instance (per file) ────────────────────────
let mongoServer;

/**
 * Starts an in-memory MongoDB.
 * Call in describe-level `beforeAll` in each test file.
 */
async function startMemoryServer() {

  mongoServer = await MongoMemoryServer.create({ instance: { dbName: 'bolha_test' } });
  const uri = mongoServer.getUri('bolha_test');
  await mongoose.connect(uri);
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
  return mongoServer;
}

/**
 * Stops the in-memory MongoDB.
 * Call in describe-level `afterAll`.
 */
async function stopMemoryServer() {
  await mongoose.disconnect();
  if (mongoServer) {
    await mongoServer.stop();
  }
}

/**
 * Drops all collections — full isolation between tests.
 * Call in `afterEach`.
 */
async function clearDatabase() {
  if (!mongoServer || mongoose.connection.name !== 'bolha_test') {
    throw new Error('A limpeza exige o banco temporário criado pelo teste.');
  }
  const collections = mongoose.connection.collections;
  for (const key in collections) {
    await collections[key].deleteMany({});
  }
}

// ─── App factory ─────────────────────────────────────────────
function createApp() {
  const app = express();
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true }));
  app.use(cookieParser());
  // Sessão server-side (espelha server.js) para fluxos OAuth com parâmetro state.
  app.use(
    session({
      name: 'bolha.sid',
      secret: process.env.SESSION_SECRET || process.env.JWT_SECRET,
      resave: false,
      saveUninitialized: false,
      cookie: {
        httpOnly: true,
        secure: false,
        sameSite: 'lax',
        maxAge: 15 * 60 * 1000,
      },
    })
  );

  // Stub socket.io so controllers don't crash
  app.use((req, res, next) => {
    req.io = {
      emit: () => {},
      to: () => ({ emit: () => {} }),
    };
    next();
  });

  return app;
}

// ─── Auth helper ─────────────────────────────────────────────
const JWT_SECRET = process.env.JWT_SECRET || 'test-secret-key';

async function createTestUser(overrides = {}) {
  const suffix = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const userData = {
    username: overrides.username || `tuser_${suffix}`,
    email: overrides.email || `test_${suffix}@example.com`,
    password: 'password123',
    emailVerifiedAt: new Date(),
    ...overrides,
  };

  const user = await User.create(userData);

  const token = await createTestSession(user, JWT_SECRET);

  return { user: user.toObject(), token };
}

async function createTestSession(user, secret = JWT_SECRET) {
  const sid = crypto.randomBytes(32).toString('hex');
  await RefreshSession.create({ user: user._id, sessionId: sid, currentTokenId: 'test',
    currentTokenHash: '0'.repeat(64), expiresAt: new Date(Date.now() + 3600000) });
  return jwt.sign({ id: user._id, type: 'access', av: user.authVersion ?? 0, sid }, secret, { expiresIn: '1h' });
}

module.exports = {
  startMemoryServer,
  stopMemoryServer,
  clearDatabase,
  createApp,
  createTestUser,
  createTestSession,
};
