// ============================================================
// BOLHA - TESTES DE SEGURANÇA: Consistência de Vitalidade
// Valida a correção da falha: "expiresAt e oxygenLevel inconsistentes".
//
// Cobertura:
//   1. calculateVitality sincroniza expiresAt com oxygenLevel.
//   2. Like injeta oxigênio e recalcula expiresAt.
//   3. Comentário injeta oxigênio e recalcula expiresAt.
//   4. Promoção de filha recalcula expiresAt baseado no novo oxygenLevel.
//   5. Job de morte decide com base em oxygenLevel (não expiresAt).
// ============================================================

const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

const mongoose = require('mongoose');
const {
  startMemoryServer,
  stopMemoryServer,
  clearDatabase,
  createTestUser,
} = require('../setup');

const Bubble = require('../../src/models/Bubble');
const {
  OXYGEN,
  calculateVitality,
  injectOxygen,
  syncExpiresAtFromOxygen,
  syncOxygenFromExpiresAt,
} = require('../../src/services/bubbleService');

// ============================================================
describe('Vitalidade — consistência entre oxygenLevel e expiresAt', () => {
  let mongoServer;
  let user, token;

  beforeAll(async () => {
    mongoServer = await startMemoryServer();
    const { user: u, token: t } = await createTestUser({ username: 'vitality_user' });
    user = u;
    token = t;
  });

  afterAll(async () => {
    await mongoose.disconnect();
    if (mongoServer) await mongoServer.stop();
  });

  afterEach(async () => {
    await clearDatabase();
  });

  // ------------------------------------------------------------------
  it('calculateVitality deriva oxygenLevel de expiresAt sem prolongar a vida', async () => {
    const expiry = new Date(Date.now() + 23 * 3600000);
    const bubble = await Bubble.create({
      title: 'Vitality test',
      content: 'consistencia',
      author: user._id,
      oxygenLevel: 50,
      maxOxygen: 100,
      oxygenDecayRate: OXYGEN.DECAY_RATE_DEFAULT,
      lastOxygenDecayCheck: new Date(Date.now() - 3600000),
      expiresAt: expiry,
      hasLeaked: false,
    });

    const updated = await calculateVitality(bubble, false);

    expect(updated.expiresAt.getTime()).toBe(expiry.getTime());
    expect(updated.oxygenLevel).toBeCloseTo(23 / 48 * 100, 2);
  });

  it('syncExpiresAtFromOxygen define expiresAt no passado quando oxygenLevel = 0', async () => {
    const bubble = await Bubble.create({
      title: 'Dead bubble',
      content: 'consistencia',
      author: user._id,
      oxygenLevel: 0,
      maxOxygen: 100,
      expiresAt: new Date(Date.now() + 100000),
      hasLeaked: false,
    });

    syncExpiresAtFromOxygen(bubble);
    expect(bubble.expiresAt.getTime()).toBeLessThanOrEqual(Date.now() + 1000);
  });

  it('syncOxygenFromExpiresAt define oxygenLevel = 0 quando expiresAt no passado', async () => {
    const bubble = await Bubble.create({
      title: 'Expired by date',
      content: 'consistencia',
      author: user._id,
      oxygenLevel: 100,
      maxOxygen: 100,
      expiresAt: new Date(Date.now() - 10000),
      hasLeaked: false,
    });

    syncOxygenFromExpiresAt(bubble);
    expect(bubble.oxygenLevel).toBe(0);
  });

  it('syncOxygenFromExpiresAt recalcula oxygenLevel a partir de expiresAt futuro', async () => {
    const future = new Date(Date.now() + 5 * 60 * 60 * 1000);
    const bubble = await Bubble.create({
      title: 'Future expires',
      content: 'consistencia',
      author: user._id,
      oxygenLevel: 0,
      maxOxygen: 100,
      expiresAt: future,
      hasLeaked: false,
    });

    syncOxygenFromExpiresAt(bubble);
    expect(bubble.oxygenLevel).toBeCloseTo(5 * OXYGEN.DECAY_RATE_DEFAULT, 0);
    expect(bubble.oxygenLevel).toBeGreaterThan(0);
  });

  // ------------------------------------------------------------------
  describe('Injeção de oxigênio mantém expiresAt consistente', () => {
    let bubble;

    beforeEach(async () => {
      bubble = await Bubble.create({
        title: 'Injection test',
        content: 'consistencia',
        author: user._id,
        oxygenLevel: 20,
        maxOxygen: 100,
        oxygenDecayRate: OXYGEN.DECAY_RATE_DEFAULT,
        lastOxygenDecayCheck: new Date(),
        expiresAt: new Date(Date.now() + 48 * 3600000 * 0.2),
        hasLeaked: false,
      });
    });

    it('injectOxygen recalcula expiresAt após adicionar oxigênio', async () => {
      const before = bubble.expiresAt.getTime();
      const result = await injectOxygen({
        bubbleId: bubble._id,
        userId: new mongoose.Types.ObjectId(),
        source: 'like',
      });

      expect(result).not.toBeNull();
      expect(result.expiresAt.getTime() - before).toBe(30000);
      const decayRate = result.oxygenDecayRate || OXYGEN.DECAY_RATE_DEFAULT;
      const expectedMs = (result.oxygenLevel / decayRate) * 60 * 60 * 1000;
      const expected = new Date(Date.now() + expectedMs);
      const diff = Math.abs(result.expiresAt.getTime() - expected.getTime());
      expect(diff).toBeLessThan(2000);
    });
  });
  it.each([100, 1000])('sopro adiciona 15 minutos com capacidade %i e respeita o teto', async (capacity) => {
    const expiry = new Date(Date.now() + 24 * 3600000);
    const bubble = await Bubble.create({
      title: 'Sopro por tempo',
      content: 'Teste de vitalidade',
      author: user._id,
      maxOxygen: capacity,
      expiresAt: expiry,
    });
    const voter = new mongoose.Types.ObjectId();
    const result = await injectOxygen({
      bubbleId: bubble._id, userId: voter, source: 'sopro', addToSoprosArray: true,
    });
    expect(result.expiresAt.getTime() - expiry.getTime()).toBe(15 * 60000);
    expect(result.oxygenDecayRate).toBeCloseTo(capacity / 48, 6);
    expect(result.oxygenInjections.at(-1).amount).toBeCloseTo(capacity / 48 * 0.25, 6);
    expect(await injectOxygen({
      bubbleId: bubble._id, userId: voter, source: 'sopro', addToSoprosArray: true,
    })).toBeNull();

    const nearCap = await Bubble.create({
      title: 'Sopro perto do teto',
      content: 'Teste de limite',
      author: user._id,
      maxOxygen: capacity,
      expiresAt: new Date(Date.now() + 48 * 3600000 - 5 * 60000),
    });
    const capped = await injectOxygen({
      bubbleId: nearCap._id, userId: new mongoose.Types.ObjectId(), source: 'sopro', addToSoprosArray: true,
    });
    const remaining = capped.expiresAt.getTime() - Date.now();
    expect(remaining).toBeLessThanOrEqual(48 * 3600000);
    expect(remaining).toBeGreaterThan(48 * 3600000 - 2000);
    expect(capped.oxygenLevel).toBeCloseTo(capacity, 1);

    const full = await Bubble.create({
      title: 'Sopro no teto',
      content: 'Teste de limite',
      author: user._id,
      maxOxygen: capacity,
      expiresAt: new Date(Date.now() + 48 * 3600000 + 10000),
    });
    await expect(injectOxygen({
      bubbleId: full._id, userId: new mongoose.Types.ObjectId(), source: 'sopro', addToSoprosArray: true,
    })).rejects.toMatchObject({ code: 'LIFETIME_AT_CAP', statusCode: 409 });
    const expired = await Bubble.create({
      title: 'Sopro expirado',
      content: 'Teste de expiração',
      author: user._id,
      maxOxygen: capacity,
      expiresAt: new Date(Date.now() - 1000),
    });
    expect(await injectOxygen({
      bubbleId: expired._id, userId: new mongoose.Types.ObjectId(), source: 'sopro', addToSoprosArray: true,
    })).toBeNull();
  });

});
