import test from 'node:test';
import assert from 'node:assert/strict';
import { formatLifetimeGain } from './formatLifetimeGain.js';

test('formata somente o tempo confirmado, inclusive ganhos parciais', () => {
  assert.equal(formatLifetimeGain(30000), '+30s');
  assert.equal(formatLifetimeGain(899999), '+15min');
  assert.equal(formatLifetimeGain(65000), '+1min 5s');
  assert.equal(formatLifetimeGain(400), '<1s');
  for (const value of [0, -1, undefined, NaN]) assert.equal(formatLifetimeGain(value), '');
});
