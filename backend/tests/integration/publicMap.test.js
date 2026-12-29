// Uses an isolated in-memory database only.
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'public-map-test-access-secret';
process.env.JWT_REFRESH_SECRET = 'public-map-test-refresh-secret';

const { MongoMemoryServer } = require('mongodb-memory-server');
const mongoose = require('mongoose');
const express = require('express');
const cookieParser = require('cookie-parser');
const request = require('supertest');
const { createTestSession } = require('../setup');
const User = require('../../src/models/User');
const Bubble = require('../../src/models/Bubble');
const bubbleRoutes = require('../../src/routes/bubbleRoutes');
const userRoutes = require('../../src/routes/userRoutes');

let mongo;
let app;
let token;
let active;
let expired;
let hidden;
let ended;

beforeAll(async () => {
  mongo = await MongoMemoryServer.create({ instance: { dbName: 'bolha_test' } });
  await mongoose.connect(mongo.getUri('bolha_test'));
  app = express();
  app.use(express.json(), cookieParser());
  app.use('/api/bubbles', bubbleRoutes);
  app.use('/api/users', userRoutes);
  const user = await User.create({ username: 'map_test', email: 'map@example.com', password: 'test-password-123', emailVerifiedAt: new Date() });
  token = await createTestSession(user);
  const base = { author: user._id, content: 'Full content must stay private', expiresAt: new Date(Date.now() + 3600000) };
  active = await Bubble.create({ ...base, title: 'Active map title' });
  expired = await Bubble.create({ ...base, title: 'Expired map title', expiresAt: new Date(Date.now() - 1000) });
  hidden = await Bubble.create({ ...base, title: 'Hidden map title', isHiddenByModeration: true });
  ended = await Bubble.create({ ...base, title: 'Ended map title', diedAt: new Date() });
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongo) await mongo.stop();
});

it('returns only active public summaries to visitors', async () => {
  const response = await request(app).get('/api/bubbles');
  expect(response.status).toBe(200);
  expect(response.body.bubbles.map(item => item._id)).toContain(String(active._id));
  expect(response.body.bubbles.map(item => item._id)).not.toContain(String(expired._id));
  expect(response.body.bubbles.map(item => item._id)).not.toContain(String(hidden._id));
  expect(response.body.bubbles.map(item => item._id)).not.toContain(String(ended._id));
  const summary = response.body.bubbles.find(item => item._id === String(active._id));

  expect(summary).not.toHaveProperty('content');
  expect(summary.author).toEqual({ username: 'map_test', displayName: '', avatarUrl: null });
  expect(summary).not.toHaveProperty('comments');
  expect(summary).not.toHaveProperty('mediaUrl');
  const search = await request(app).get('/api/bubbles').query({ q: 'Full content must stay private' });
  expect(search.body.bubbles).toHaveLength(0);
});

it('protects details, comments and account routes while members can read details', async () => {
  await request(app).get('/api/bubbles/' + active._id).expect(401);
  await request(app).get('/api/bubbles/' + active._id + '/comments').expect(401);
  const profile = await request(app).get('/api/users/map_test').expect(200);
  expect(profile.body.activeBubbles).toHaveLength(0);
  expect(profile.body.user).not.toHaveProperty('email');

  const detail = await request(app).get('/api/bubbles/' + active._id).set('Authorization', 'Bearer ' + token);
  expect(detail.status).toBe(200);
  expect(detail.body.bubble.content).toBe('Full content must stay private');
  await request(app).get('/api/bubbles/' + expired._id).set('Authorization', 'Bearer ' + token).expect(404);
  await request(app).get('/api/bubbles/' + ended._id).set('Authorization', 'Bearer ' + token).expect(404);
});

it('ranks active public subjects by visible comments, with stable ties', async () => {
  const base = { author: active.author, content: 'Fixture', expiresAt: new Date(Date.now() + 3600000) };
  await Bubble.create([
    { ...base, title: 'A', subject: 'Humor', commentsCount: 4, hiddenCommentsCount: 1 },
    { ...base, title: 'B', subject: 'Humor', commentsCount: 3 },
    { ...base, title: 'C', subject: 'Arte', commentsCount: 6 },
    { ...base, title: 'D', subject: 'Ciência', commentsCount: 2 },
    { ...base, title: 'E', subject: 'Esportes', commentsCount: 2 },
    { ...base, title: 'F', subject: 'Oculto', commentsCount: 99, isHiddenByModeration: true },
    { ...base, title: 'G', subject: 'Expirado', commentsCount: 99, expiresAt: new Date(0) },
  ]);
  const response = await request(app).get('/api/bubbles/commented-subjects').expect(200);
  expect(response.body.subjects).toEqual(['Arte', 'Humor', 'Ciência', 'Esportes']);
});
