import test from 'node:test';
import assert from 'node:assert/strict';
import { BUBBLE_LIFE_MAX_MS, getBubbleLife, updateCachedBubbleExpiry } from './bubbleLife.js';

test('uses expiration time against the 48-hour cap', () => {
  const now = Date.parse('2026-12-01T12:00:00Z');
  assert.equal(getBubbleLife(now + BUBBLE_LIFE_MAX_MS / 2, now).fraction, 0.5);
  assert.equal(getBubbleLife(now + BUBBLE_LIFE_MAX_MS, now).fraction, 1);
  assert.equal(getBubbleLife(now + BUBBLE_LIFE_MAX_MS * 2, now).fraction, 1);
  assert.deepEqual(getBubbleLife(now - 1, now), { fraction: 0, short: 'Expirada' });
  assert.equal(getBubbleLife(now + 1000, now).short, 'Menos de 1 min');
  assert.equal(getBubbleLife(null, now), null);
  assert.equal(getBubbleLife('invalid', now), null);
});

test('updates only the confirmed bubble expiry without changing order or activity', () => {
  const cached = { pages: [{ bubbles: [
    { _id: 'a', likes: ['u'], children: [{ _id: 'b', expiresAt: 'old' }] },
    { _id: 'c' },
  ] }] };
  const updated = updateCachedBubbleExpiry(cached, 'b', 'new');
  assert.equal(updated.pages[0].bubbles[0].children[0].expiresAt, 'new');
  assert.deepEqual(updated.pages[0].bubbles.map((bubble) => bubble._id), ['a', 'c']);
  assert.deepEqual(updated.pages[0].bubbles[0].likes, ['u']);
  assert.equal(cached.pages[0].bubbles[0].children[0].expiresAt, 'old');
  assert.equal(updateCachedBubbleExpiry(cached, 'missing', 'new'), cached);
});
