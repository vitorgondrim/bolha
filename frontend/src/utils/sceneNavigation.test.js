import test from 'node:test';
import assert from 'node:assert/strict';
import { sceneBackSteps, sceneDeparture, sceneMapSteps } from './sceneNavigation.js';

test('entrada pelo mapa ou direta não oferece voltar para uma conversa', () => {
  assert.equal(sceneBackSteps({ backgroundLocation: { pathname: '/feed' } }, 2), 0);
  assert.equal(sceneBackSteps(null, 0), 0);
  assert.equal(sceneDeparture({ pathname: '/feed' }, 0), null);
});

test('uma transição interna permite voltar um passo, inclusive após refresh', () => {
  const previous = sceneDeparture({ key: 'a', pathname: '/bubble/a', search: '?comment=c' }, 3);
  const state = { scenePrevious: JSON.parse(JSON.stringify(previous)) };
  assert.equal(sceneBackSteps(state, 4), 1);
  assert.equal(sceneBackSteps(state, 3), 0);
  assert.equal(sceneBackSteps(state, undefined), 0);
});

test('mapa retorna à entrada original sem adivinhar histórico', () => {
  const state = { backgroundLocation: { pathname: '/' }, mapHistoryIndex: 2 };
  assert.equal(sceneMapSteps(state, 5), 3);
  assert.equal(sceneMapSteps(state, 2), 0);
  assert.equal(sceneMapSteps({ ...state, backgroundLocation: { pathname: '/profile' } }, 5), 0);
  assert.equal(sceneMapSteps(null, 5), 0);
});
