const { startMemoryServer, stopMemoryServer, clearDatabase, createTestUser } = require('../setup');
const Bubble = require('../../src/models/Bubble');
const { injectOxygen } = require('../../src/services/bubbleService');

describe('sopro e capacidade', () => {
  beforeAll(startMemoryServer);
  afterEach(clearDatabase);
  afterAll(stopMemoryServer);

  it('informa apenas o ganho disponível perto do teto', async () => {
    const { user: author } = await createTestUser({ username: 'cap_gain_author' });
    const { user: visitor } = await createTestUser({ username: 'cap_gain_visitor' });
    const expiresAt = new Date(Date.now() + 48 * 3600000 - 5000);
    const bubble = await Bubble.create({
      title: 'Ganho no teto', content: 'Teste local', author: author._id, expiresAt,
    });
    const result = await injectOxygen({
      bubbleId: bubble._id, userId: visitor._id, source: 'sopro',
      addToSoprosArray: true, reportLifetimeGain: true,
    });
    expect(result.lifetimeAddedMs).toBeGreaterThan(0);
    expect(result.lifetimeAddedMs).toBeLessThan(15000);
    expect(Math.abs(result.bubble.expiresAt.getTime() - expiresAt.getTime() - result.lifetimeAddedMs)).toBeLessThan(2);
  });

  it.each([100, 500])('acrescenta 15 minutos com capacidade %i', async (capacity) => {
    const { user: author } = await createTestUser({ username: 'capacity_author' });
    const { user: visitor } = await createTestUser({ username: 'capacity_visitor' });
    const expiresAt = new Date(Date.now() + 2 * 60 * 60 * 1000);
    const bubble = await Bubble.create({
      title: 'Teste de capacidade', content: 'Teste local', author: author._id,
      maxOxygen: capacity, oxygenLevel: capacity / 24, expiresAt,
    });
    const updated = await injectOxygen({
      bubbleId: bubble._id, userId: visitor._id, source: 'sopro', addToSoprosArray: true,
    });
    expect(Math.abs(updated.expiresAt.getTime() - expiresAt.getTime() - 15 * 60 * 1000)).toBeLessThan(10);
    expect(updated.sopros).toHaveLength(1);
    expect(await injectOxygen({
      bubbleId: bubble._id, userId: visitor._id, source: 'sopro', addToSoprosArray: true,
    })).toBeNull();
  });
});
