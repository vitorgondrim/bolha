import test from 'node:test';
import assert from 'node:assert/strict';
import { buildExploreConstellation } from './exploreConstellation.js';

const makeBubble = (id, subject, title, options = {}) => ({
  _id: id,
  subject,
  title,
  content: options.content || `${title} conversa`,
  author: { username: 'teste' },
});

test('destaque em alta ocupa o centro e bolha repetida aparece uma vez', () => {
  const lead = makeBubble('lead', 'Futebol', 'A final mudou a conversa');
  const related = makeBubble('related', 'Campeonato', 'Quem leva o campeonato?');
  const newest = makeBubble('newest', 'Futebol', 'O time da cidade precisa de técnico?');
  const result = buildExploreConstellation({
    trendingBubbles: [lead, related],
    discoveryBubbles: [lead, newest, related],
  });

  assert.equal(result.featured._id, 'lead');
  assert.equal(result.featuredIsTrending, true);
  assert.deepEqual(result.discoveries.map(({ _id }) => _id), ['related', 'newest']);
  assert.equal(result.discoveries.filter(({ _id }) => _id === 'lead').length, 0);
  assert.equal(result.hasRelated, true);
});

test('sem categoria compartilhada, mostra descobertas sem alegar relação', () => {
  const result = buildExploreConstellation({
    trendingBubbles: [makeBubble('lead', 'Futebol', 'Jogo da final')],
    discoveryBubbles: [makeBubble('other', 'Cinema', 'Filme da semana')],
  });

  assert.deepEqual(result.discoveries.map(({ _id }) => _id), ['other']);
  assert.equal(result.hasRelated, false);
});

test('busca reorganiza o mesmo conjunto e preserva selo de alta', () => {
  const cinema = makeBubble('cinema', 'Cinema', 'Filme para rever');
  const result = buildExploreConstellation({
    trendingBubbles: [makeBubble('sports', 'Futebol', 'Jogo de hoje'), cinema],
    discoveryBubbles: [makeBubble('street-cinema', 'Cinema', 'Cinema de rua')],
    query: 'cinéma',
  });

  assert.equal(result.featured._id, 'cinema');
  assert.equal(result.featuredIsTrending, true);
  assert.deepEqual(result.discoveries.map(({ _id }) => _id), ['street-cinema']);
});

test('busca sem resultados deixa a composição vazia', () => {
  const result = buildExploreConstellation({
    trendingBubbles: [makeBubble('lead', 'Futebol', 'Jogo de hoje')],
    discoveryBubbles: [makeBubble('other', 'Cinema', 'Filme da semana')],
    query: 'astronomia',
  });

  assert.equal(result.featured, null);
  assert.deepEqual(result.discoveries, []);
});
