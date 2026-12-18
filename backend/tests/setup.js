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
const path = require('path');

// Load .env from backend root
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

// ─── Global mongo instance (per file) ────────────────────────
let mongoServer;

const getLocalTestMongoUri = () => {
  const uri = process.env.MONGO_TEST_URI;
  if (!uri) return null;

  let parsedUri;
  try {
    parsedUri = new URL(uri);
  } catch {
    throw new Error('MONGO_TEST_URI deve ser uma URI MongoDB local de teste.');
  }

  const databaseName = parsedUri.pathname.replace(/^\//, '');
  if (
    parsedUri.protocol !== 'mongodb:' ||
    !['localhost', '127.0.0.1', '[::1]', '::1'].includes(parsedUri.hostname) ||
    !databaseName.endsWith('_test')
  ) {
    throw new Error('MONGO_TEST_URI deve apontar para um banco local cujo nome termine em _test.');
  }

  return uri;
};

/**
 * Starts an in-memory MongoDB.
 * Call in describe-level `beforeAll` in each test file.
 */
async function startMemoryServer() {
  const localTestUri = getLocalTestMongoUri();
  if (localTestUri) {
    await mongoose.connect(localTestUri);
    return;
  }

  mongoServer = await MongoMemoryServer.create({ instance: { dbName: 'bolha_test' } });
  const uri = mongoServer.getUri('bolha_test');
  await mongoose.connect(uri);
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
  const suffix = Date.now() + Math.random().toString(36).slice(2, 6);
  const userData = {
    username: overrides.username || `tuser_${suffix}`,
    email: overrides.email || `test_${suffix}@example.com`,
    password: 'password123',
    ...overrides,
  };

  const user = await User.create(userData);

  const token = jwt.sign({ id: user._id }, JWT_SECRET, { expiresIn: '1h' });

  return { user: user.toObject(), token };
}

module.exports = {
  startMemoryServer,
  stopMemoryServer,
  clearDatabase,
  createApp,
  createTestUser,
};
