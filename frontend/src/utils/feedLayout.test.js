import test from 'node:test';
import assert from 'node:assert/strict';
import { layoutFeedBubbles, selectFeedBubbles } from './feedLayout.js';

const makeBubble = (id, extra = {}) => ({
  _id: id,
  subject: 'Futebol',
  title: `Conversa ${id}`,
  createdAt: '2026-12-01T12:00:00.000Z',
  ...extra,
});

test('selects active mother conversations and prioritizes their most active replies', () => {
  const bubbles = [
    makeBubble('mother', { commentsCount: 2 }),
    makeBubble('reply-low', { parentBubble: 'mother', commentsCount: 1 }),
    makeBubble('reply-high', { parentBubble: 'mother', commentsCount: 9 }),
    makeBubble('dead', { diedAt: '2026-12-02T12:00:00.000Z' }),
  ];

  const selected = selectFeedBubbles(bubbles, 3);
  assert.deepEqual(selected.map((bubble) => bubble._id), ['mother', 'reply-high', 'reply-low']);
});

test('keeps positions bounded and resolves overlaps on mobile and desktop viewports', () => {
  const bubbles = Array.from({ length: 14 }, (_, index) => makeBubble(`bubble-${index}`, {
    subject: index % 2 ? 'Futebol' : 'Astronomia',
  }));
  [
    { width: 320, height: 640 },
    { width: 390, height: 844 },
    { width: 1440, height: 900 },
  ].forEach((viewport) => {
    const placed = layoutFeedBubbles(bubbles, viewport, { topInset: 120, bottomInset: 110 });
    assert.equal(placed.length, bubbles.length);
    placed.forEach((node) => {
      assert.ok(node.x - node.radius >= 10, `left bound ${viewport.width}`);
      assert.ok(node.x + node.radius <= viewport.width - 10, `right bound ${viewport.width}`);
      assert.ok(node.y - node.radius >= 120, `top bound ${viewport.height}`);
      assert.ok(node.y + node.radius <= viewport.height - 110, `bottom bound ${viewport.height}`);
    });
    placed.forEach((node, index) => {
      placed.slice(index + 1).forEach((other) => {
        assert.ok(Math.hypot(node.x - other.x, node.y - other.y) >= node.radius + other.radius + 12);
      });
    });
  });
});

test('places a reply near its visible parent and stays deterministic', () => {
  const bubbles = [
    makeBubble('mother'),
    makeBubble('reply', { parentBubble: 'mother', title: 'Uma resposta' }),
  ];
  const first = layoutFeedBubbles(bubbles, { width: 1024, height: 768 });
  const second = layoutFeedBubbles(bubbles, { width: 1024, height: 768 });
  assert.deepEqual(first.map(({ x, y }) => [x, y]), second.map(({ x, y }) => [x, y]));
  assert.equal(first.find((node) => node.id === 'reply').parentId, 'mother');
});
