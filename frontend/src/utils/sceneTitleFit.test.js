import test from 'node:test';
import assert from 'node:assert/strict';
import { countTitleLines, fitSceneTitle } from './sceneTitleFit.js';

test('mantém títulos curtos e reduz apenas quando o espaço exige', () => {
  const measure = (text, size) => Array.from(text).length * size / 2;
  assert.equal(fitSceneTitle('Olá', 200, 24, 18, measure), 24);
  assert.ok(fitSceneTitle('O conceito de decoração natalina e outras ideias para celebrar', 180, 24, 18, measure) < 24);
  assert.equal(fitSceneTitle('x'.repeat(60), 90, 24, 18, measure), 18);
});

test('palavras longas e emoji não são descartados na estimativa', () => {
  assert.equal(countTitleLines('abc def', 4, text => text.length), 2);
  assert.equal(countTitleLines('abcdefgh', 3, text => text.length), 3);
  assert.equal(countTitleLines('🎄🎄🎄', 2, text => Array.from(text).length), 2);
});
