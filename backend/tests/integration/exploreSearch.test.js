process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'explore-test-access';
process.env.JWT_REFRESH_SECRET = 'explore-test-refresh';
const { MongoMemoryServer } = require('mongodb-memory-server');
const mongoose = require('mongoose');
const express = require('express');
const cookieParser = require('cookie-parser');
const request = require('supertest');
const { createTestSession } = require('../setup');
const User = require('../../src/models/User');
const Bubble = require('../../src/models/Bubble');
const UserBlock = require('../../src/models/UserBlock');
const routes = require('../../src/routes/bubbleRoutes');

let mongo, app, token, viewer;
beforeAll(async () => {
  mongo = await MongoMemoryServer.create({ instance: { dbName: 'bolha_test' } });
  await mongoose.connect(mongo.getUri('bolha_test'));
  app = express();
  app.use(express.json(), cookieParser());
  app.use('/api/bubbles', routes);
  viewer = await User.create({ username: 'viewer', email: 'viewer@example.test', password: 'test-password', emailVerifiedAt: new Date() });
  const author = await User.create({ username: 'cinema_ana', email: 'ana@example.test', password: 'test-password' });
  const blocked = await User.create({ username: 'cinema_blocked', email: 'blocked@example.test', password: 'test-password' });
  await UserBlock.create({ blocker: viewer._id, blocked: blocked._id });
  const base = { author: author._id, title: 'Cinema público', content: 'Uma conversa de cinema', subject: 'Cinema', expiresAt: new Date(Date.now() + 3600000) };
  await Bubble.create([
    base,
    ...Array.from({ length: 4 }, (_, index) => ({ ...base, title: 'Cinema ' + index })),
    { ...base, title: 'Cinema vencido', expiresAt: new Date(0) },
    { ...base, title: 'Cinema oculto', isHiddenByModeration: true },
    { ...base, title: 'Cinema bloqueado', author: blocked._id },
  ]);
  token = await createTestSession(viewer);
});
afterAll(async () => { await mongoose.disconnect(); if (mongo) await mongo.stop(); });
it('protects search and returns paginated public summaries without private fields', async () => {
  await request(app).get('/api/bubbles/explore-search?q=Cinema').expect(401);
  const search = page => request(app).get('/api/bubbles/explore-search').query({ q: 'Cinema', page })
    .set('Authorization', 'Bearer ' + token).expect(200);
  const first = (await search(1)).body;
  const second = (await search(2)).body;
  expect(first.people.map(person => person.username)).toEqual(['cinema_ana']);
  expect(first.themes).toEqual(['Cinema']);
  expect(first.hasMore).toBe(true);
  expect(second.hasMore).toBe(false);
  const bubbles = [...first.bubbles, ...second.bubbles];
  expect(bubbles).toHaveLength(5);
  expect(bubbles.every(bubble => !/vencido|oculto|bloqueado/.test(bubble.title))).toBe(true);
  expect(first.people[0]).not.toHaveProperty('email');
  expect(bubbles[0]).not.toHaveProperty('author');
  expect(bubbles[0]).not.toHaveProperty('content');
  const theme = await request(app).get('/api/bubbles/explore-search').query({ q: 'Cinema', theme: 'Cinema' })
    .set('Authorization', 'Bearer ' + token).expect(200);
  expect(theme.body.people).toEqual([]);
  expect(theme.body.bubbles).toHaveLength(3);
  const text = await request(app).get('/api/bubbles/explore-search').query({ q: 'conversa', scope: 'text' })
    .set('Authorization', 'Bearer ' + token).expect(200);
  expect(text.body.bubbles).toHaveLength(3);
  await request(app).get('/api/bubbles/explore-search').query({ q: 'a'.repeat(81) })
    .set('Authorization', 'Bearer ' + token).expect(400);
});
