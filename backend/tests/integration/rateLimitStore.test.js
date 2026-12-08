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
    const increment = (key) => new Promise((resolve, reject) => {
      store.incr(key, (error, totalHits, resetTime) => {
        if (error) {
          reject(error);
          return;
        }
        resolve({ totalHits, resetTime });
      });
    });

    const first = await increment('user-1');
    const second = await increment('user-1');

    expect(first.totalHits).toBe(1);
    expect(second.totalHits).toBe(2);
    expect(first.resetTime).toBeInstanceOf(Date);
  });
});
