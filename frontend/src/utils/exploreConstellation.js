import { classifyBubbleCategory } from './bubbleCategories.js';

const normalize = (value = '') => String(value)
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLocaleLowerCase('pt-BR');

export const matchesExploreQuery = (bubble, query) => {
  if (!query) return true;
  const text = [bubble.subject, bubble.title, bubble.content, bubble.categoryLabel,
    typeof bubble.category === 'string' ? bubble.category : bubble.category?.label,
    bubble.author?.username]
    .filter(Boolean)
    .join(' ');
  return normalize(text).includes(normalize(query));
};

const uniqueById = (bubbles, excludedId) => {
  const seen = new Set(excludedId ? [String(excludedId)] : []);
  return bubbles.filter((bubble) => {
    const id = String(bubble._id || '');
    if (!id || seen.has(id)) return false;
    seen.add(id);
    return true;
  });
};

export const buildExploreConstellation = ({ trendingBubbles = [], discoveryBubbles = [], query = '' } = {}) => {
  const trendingMatches = trendingBubbles.filter((bubble) => matchesExploreQuery(bubble, query));
  const discoveryMatches = discoveryBubbles.filter((bubble) => matchesExploreQuery(bubble, query));
  const featured = trendingMatches[0] || discoveryMatches[0] || null;
  const featuredIsTrending = Boolean(featured && trendingMatches.some((bubble) => String(bubble._id) === String(featured._id)));
  const candidates = uniqueById([...trendingMatches, ...discoveryMatches], featured?._id);
  const categoryId = featured ? classifyBubbleCategory(featured).id : null;
  const related = candidates.filter((bubble) => (
    categoryId && classifyBubbleCategory(bubble).id === categoryId
  ));

  return {
    featured,
    featuredIsTrending,
    trendingIds: new Set(trendingMatches.map((bubble) => String(bubble._id))),
    related: related.slice(0, 4),
    discoveries: (related.length ? related : candidates).slice(0, 4),
    hasRelated: related.length > 0,
  };
};
