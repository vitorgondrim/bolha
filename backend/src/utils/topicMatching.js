const STOP_WORDS = new Set([
  'a', 'as', 'ao', 'aos', 'com', 'como', 'da', 'das', 'de', 'do', 'dos', 'e',
  'em', 'entre', 'essa', 'esse', 'esta', 'este', 'eu', 'foi', 'mais', 'mas',
  'meu', 'minha', 'muito', 'na', 'nas', 'no', 'nos', 'o', 'os', 'ou', 'para',
  'pela', 'pelas', 'pelo', 'pelos', 'por', 'que', 'se', 'sem', 'sobre', 'um',
  'uma', 'umas', 'uns', 'the', 'and', 'for', 'with', 'from', 'this', 'that',
  'time', 'times', 'jogo', 'jogos', 'campeonato', 'campeonatos', 'brasileiro',
  'brasileira', 'brasileiros', 'brasileiras', 'nacional', 'nacionais',
  'esporte', 'esportes', 'outro', 'outros', 'geral', 'misc',
]);
const GENERIC_SUBJECTS = new Set(['geral', 'esporte', 'esportes', 'outro', 'outros', 'misc']);

const normalize = (value = '') => String(value)
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLowerCase();

// Unicode keeps subjects usable in Portuguese and other languages. Keep short
// technical names such as IA, VR, 5G, C++ and C#; the subject itself is weighted
// more heavily, while the stop-word list limits noise in longer descriptions.
const tokenize = (value = '') => {
  const normalized = normalize(value);
  const words = normalized.match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}]*(?:\+\+|#)?/gu) || [];
  return words
    .filter((word) => (word.length >= 2 || /^c(?:\+\+|#)$/.test(word)) && !STOP_WORDS.has(word));
};

const buildSubjectVector = ({ subject, title, content } = {}) => {
  const weights = new Map();
  for (const word of tokenize(subject)) weights.set(word, (weights.get(word) || 0) + 3);
  for (const word of tokenize(`${title || ''} ${content || ''}`)) {
    weights.set(word, (weights.get(word) || 0) + 1);
  }

  return [...weights.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 12)
    .map(([keyword, weight]) => ({ keyword, weight }));
};

const topicSimilarity = (left, right) => {
  const leftSubject = normalize(left?.subject).trim();
  const rightSubject = normalize(right?.subject).trim();
  if (leftSubject && leftSubject === rightSubject && !GENERIC_SUBJECTS.has(leftSubject)) return 1;

  const leftVector = left?.subjectVector?.length ? left.subjectVector : buildSubjectVector(left);
  const rightVector = right?.subjectVector?.length ? right.subjectVector : buildSubjectVector(right);
  const leftWords = new Set(leftVector.map((item) => item.keyword));
  const rightWords = new Set(rightVector.map((item) => item.keyword));
  if (!leftWords.size || !rightWords.size) return 0;

  let shared = 0;
  let sharedSubjectBridge = false;
  const leftWeights = new Map(leftVector.map(({ keyword, weight }) => [keyword, weight || 1]));
  const rightWeights = new Map(rightVector.map(({ keyword, weight }) => [keyword, weight || 1]));
  for (const word of leftWords) {
    if (!rightWords.has(word)) continue;
    shared += 1;
    // A specific subject term can connect two different subjects when one
    // conversation explicitly mentions the other's central topic.
    if (Math.max(leftWeights.get(word), rightWeights.get(word)) >= 3) {
      sharedSubjectBridge = true;
    }
  }
  if (shared < 2) return sharedSubjectBridge ? 0.25 : 0;
  return shared / (leftWords.size + rightWords.size - shared);
};

const findSimilarTopics = (candidates, idea, minimumSimilarity = 0.2) => candidates
  .map((bubble) => ({ bubble, similarity: topicSimilarity(bubble, idea) }))
  .filter(({ similarity }) => similarity >= minimumSimilarity)
  .sort((a, b) =>
    (b.bubble.commentsCount || b.bubble.comments?.length || 0) -
      (a.bubble.commentsCount || a.bubble.comments?.length || 0) ||
    b.similarity - a.similarity ||
      new Date(a.bubble.createdAt || 0) - new Date(b.bubble.createdAt || 0)
  ).map(({ bubble }) => bubble);

const selectTopicMother = (candidates, idea, minimumSimilarity = 0.2) =>
  findSimilarTopics(candidates, idea, minimumSimilarity)[0] || null;

module.exports = { buildSubjectVector, topicSimilarity, findSimilarTopics, selectTopicMother };
