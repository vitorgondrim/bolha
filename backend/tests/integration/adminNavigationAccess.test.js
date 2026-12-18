process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'navigation-test-access-secret';
process.env.JWT_REFRESH_SECRET = 'navigation-test-refresh-secret';

const { MongoMemoryServer } = require('mongodb-memory-server');
const mongoose = require('mongoose');
const express = require('express');
const cookieParser = require('cookie-parser');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const User = require('../../src/models/User');
const moderationRoutes = require('../../src/routes/moderationRoutes');

let mongo;
let app;
let userToken;
let adminToken;

beforeAll(async () => {
  mongo = await MongoMemoryServer.create({ instance: { dbName: 'bolha_test' } });
  await mongoose.connect(mongo.getUri('bolha_test'));
  const [user, admin] = await User.create([
    { username: 'nav_user', email: 'nav-user@example.test', password: 'LocalTest123!' },
    { username: 'nav_admin', email: 'nav-admin@example.test', password: 'LocalTest123!', role: 'admin' },
  ]);
  userToken = jwt.sign({ id: user._id }, process.env.JWT_SECRET, { expiresIn: '1h' });
  adminToken = jwt.sign({ id: admin._id }, process.env.JWT_SECRET, { expiresIn: '1h' });
  app = express();
  app.use(express.json(), cookieParser());
  app.use('/api/moderation', moderationRoutes);
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongo) await mongo.stop();
});

it('restricts direct moderation API access to administrators', async () => {
  await request(app).get('/api/moderation/reports').expect(401);
  await request(app).get('/api/moderation/reports').set('Authorization', 'Bearer ' + userToken).expect(403);
  await request(app).get('/api/moderation/reports').set('Authorization', 'Bearer ' + adminToken).expect(200);
});
