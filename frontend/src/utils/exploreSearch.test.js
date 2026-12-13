import test from 'node:test';
import assert from 'node:assert/strict';
import { buildUnifiedSearchResults, getExploreTopFive } from './exploreSearch.js';

test('uma busca unificada agrega Pessoa, Bolha e Tema e elimina duplicatas', () => {
  const bubble = { _id: 'b1', subject: 'Cinema', title: 'Cinema local' };
  const results = buildUnifiedSearchResults({
    query: 'cinéma',
    people: [{ username: 'cinema_club', avatarUrl: '/avatar.png', email: 'private@example.test' }],
    bubbles: [bubble, bubble, { _id: 'b2', subject: 'CINEMA', title: 'Outra conversa' }],
  });

  assert.deepEqual(results.map(({ type }) => type), ['person', 'bubble', 'bubble', 'topic']);
  assert.equal(results[0].username, 'cinema_club');
  assert.equal(Object.hasOwn(results[0], 'email'), false);
  assert.equal(results[1].bubble._id, 'b1');
  assert.equal(results[3].subject, 'Cinema');
});

test('top 5 preserva a ordem real e marca duplicatas sem repetir o cartão', () => {
  const ranked = Array.from({ length: 7 }, (_, index) => ({ _id: `b${index + 1}` }));
  const state = getExploreTopFive(ranked, [{ _id: 'b2' }, { _id: 'b4' }]);

  assert.deepEqual(state.topFive.map(({ _id }) => _id), ['b1', 'b2', 'b3', 'b4', 'b5']);
  assert.deepEqual([...state.rankById.entries()], [['b1', 1], ['b2', 2], ['b3', 3], ['b4', 4], ['b5', 5]]);
  assert.deepEqual(state.remaining.map(({ _id }) => _id), ['b1', 'b3', 'b5']);
});

test('ranking com menos de cinco bolhas mostra apenas as existentes', () => {
  const state = getExploreTopFive([{ _id: 'only' }]);
  assert.deepEqual(state.topFive.map(({ _id }) => _id), ['only']);
  assert.deepEqual(state.remaining.map(({ _id }) => _id), ['only']);
});
