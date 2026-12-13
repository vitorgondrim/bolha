const normalize = (value = '') => String(value)
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLocaleLowerCase('pt-BR')
  .trim();

export const buildUnifiedSearchResults = ({ people = [], bubbles = [], query = '' } = {}) => {
  const term = normalize(query);
  const uniqueBubbles = new Map();
  bubbles.forEach((bubble) => {
    const id = String(bubble._id || '');
    if (id && !uniqueBubbles.has(id)) uniqueBubbles.set(id, bubble);
  });
  const topics = new Map();
  [...uniqueBubbles.values()].forEach((bubble) => {
    const subject = String(bubble.subject || '').trim();
    const key = normalize(subject);
    if (subject && key !== 'geral' && (!term || key.includes(term)) && !topics.has(key)) topics.set(key, subject);
  });

  return [
    ...people.map((person) => ({ type: 'person', username: person.username, avatarUrl: person.avatarUrl })),
    ...[...uniqueBubbles.values()].map((bubble) => ({ type: 'bubble', bubble }))].concat(
    [...topics.values()].map((subject) => ({ type: 'topic', subject }))
  );
};

export const getExploreTopFive = (rankedBubbles = [], searchBubbles = []) => {
  const topFive = rankedBubbles.slice(0, 5);
  const rankById = new Map(topFive.map((bubble, index) => [String(bubble._id), index + 1]));
  const searchIds = new Set(searchBubbles.map((bubble) => String(bubble._id)));
  return {
    topFive,
    rankById,
    remaining: topFive.filter((bubble) => !searchIds.has(String(bubble._id))),
  };
};
