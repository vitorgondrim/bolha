const {
  clearDatabase,
  startMemoryServer,
  stopMemoryServer,
} = require('../setup');
const { createMongoStore } = require('../../src/middlewares/rateLimitPerUser');

describe('Mongo-backed rate-limit store', () => {
  let store;

  beforeAll(async () => {
    await startMemoryServer();
    store = createMongoStore({
      collectionName: 'rate_limit_store_test',
      expireTimeMs: 60_000,
    });
  });

  afterEach(async () => {
    await clearDatabase();
  });

  afterAll(async () => {
    await stopMemoryServer();
  });

  it('increments keys through the existing Mongoose connection', async () => {
    const first = await store.increment('user-1');
    const second = await store.increment('user-1');

    expect(first.totalHits).toBe(1);
    expect(second.totalHits).toBe(2);
    expect(first.resetTime).toBeInstanceOf(Date);
  });

  it('counts concurrent requests, resets expired windows and supports reset/decrement', async () => {
    const results = await Promise.all(Array.from({ length: 8 }, () => store.increment('shared')));
    expect(results.map(r => r.totalHits).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    await store.decrement('shared');
    expect((await store.increment('shared')).totalHits).toBe(8);
    await store.resetKey('shared');
    expect((await store.increment('shared')).totalHits).toBe(1);
    const db = require('mongoose').connection.db;
    await db.collection('rate_limit_store_test').updateOne({ _id: 'shared' }, { $set: { expirationDate: new Date(0) } });
    expect((await store.increment('shared')).totalHits).toBe(1);
  });
});
