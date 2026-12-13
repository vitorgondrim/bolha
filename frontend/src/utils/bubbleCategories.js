const CATEGORY_RULES = [
  {
    id: 'sports',
    label: 'Esportes',
    icon: '🏟️',
    keywords: ['esporte', 'futebol', 'basquete', 'volei', 'tenis', 'corrida', 'natacao', 'surfe', 'ciclismo', 'atletismo', 'formula 1', 'ufc', 'olimpiada', 'campeonato', 'time', 'jogador'],
  },
  {
    id: 'technology',
    label: 'Tecnologia',
    icon: '💻',
    keywords: ['tecnologia', 'ia', 'inteligencia artificial', 'software', 'programacao', 'computador', 'internet', 'aplicativo', 'celular', 'robotica', 'dados', 'games', 'videogame'],
  },
  {
    id: 'science',
    label: 'Ciência e espaço',
    icon: '🔭',
    keywords: ['ciencia', 'astronomia', 'espaco', 'fisica', 'quimica', 'biologia', 'matematica', 'planeta', 'saturno', 'pesquisa', 'universo'],
  },
  {
    id: 'food',
    label: 'Comida e cozinha',
    icon: '🍲',
    keywords: ['culinaria', 'cozinha', 'comida', 'receita', 'pao', 'bolo', 'restaurante', 'gastronomia', 'alimento'],
  },
  {
    id: 'nature',
    label: 'Natureza e cidade',
    icon: '🌱',
    keywords: ['natureza', 'meio ambiente', 'ambiente', 'clima', 'animal', 'planta', 'floresta', 'mar', 'cidade', 'bairro', 'praca', 'mobilidade', 'sustentabilidade'],
  },
  {
    id: 'culture',
    label: 'Cultura e entretenimento',
    icon: '🎭',
    keywords: ['cultura', 'musica', 'cinema', 'filme', 'serie', 'livro', 'arte', 'fotografia', 'poesia', 'conto', 'teatro', 'humor', 'comedia', 'show'],
  },
  {
    id: 'society',
    label: 'Sociedade e cotidiano',
    icon: '🌍',
    keywords: ['sociedade', 'politica', 'educacao', 'saude', 'trabalho', 'familia', 'relacionamento', 'cotidiano', 'desabafo', 'direitos', 'economia', 'historia', 'viagem'],
  },
];

export const PROFILE_THEME_OPTIONS = CATEGORY_RULES.map(({ label }) => label);

export const normalizeProfileTheme = (theme = '') => String(theme)
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLocaleLowerCase('pt-BR')
  .replace(/[^\p{L}\p{N}]+/gu, ' ')
  .trim();

export const getCommonProfileThemeKeys = (profileThemes = [], viewerThemes = [], isAuthenticated = false) => {
  if (!isAuthenticated) return new Set();
  const viewerKeys = new Set(viewerThemes.map(normalizeProfileTheme).filter(Boolean));
  return new Set(profileThemes.map(normalizeProfileTheme).filter((theme) => theme && viewerKeys.has(theme)));
};

const GENERIC_SUBJECTS = new Set(['', 'geral', 'ideia', 'pergunta', 'outro', 'outros']);

const normalize = (value = '') => String(value)
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu, ' ')
  .trim();

const containsKeyword = (tokens, keyword) => {
  const keywordTokens = normalize(keyword).split(' ').filter(Boolean);
  if (!keywordTokens.length || keywordTokens.length > tokens.length) return false;

  return tokens.some((_, start) =>
    keywordTokens.every((token, offset) => tokens[start + offset] === token)
  );
};

const makeCustomCategory = (subject) => {
  const label = subject.trim() || 'Conversa aberta';
  const normalizedSubject = normalize(label);
  const isGeneric = GENERIC_SUBJECTS.has(normalizedSubject) || normalizedSubject === 'desabafo' || normalizedSubject === 'humor';

  return isGeneric
    ? { id: 'open-conversation', label: 'Conversas abertas', icon: '💭' }
    : {
        id: `topic:${normalizedSubject.replace(/\s+/g, '-')}`,
        label: label.charAt(0).toLocaleUpperCase('pt-BR') + label.slice(1),
        icon: '💭',
      };
};

export const classifyBubbleCategory = (bubble = {}) => {
  const subject = normalize(bubble.subject);
  const title = normalize(bubble.title);
  const content = normalize(bubble.content);
  const subjectTokens = subject ? subject.split(' ') : [];
  const titleTokens = title ? title.split(' ') : [];
  const contentTokens = content ? content.split(' ') : [];

  const scoredCategories = CATEGORY_RULES.map((category, order) => {
    const score = category.keywords.reduce((total, keyword) => (
      total + (containsKeyword(subjectTokens, keyword) ? 6 : 0)
        + (containsKeyword(titleTokens, keyword) ? 3 : 0)
        + (containsKeyword(contentTokens, keyword) ? 1 : 0)
    ), 0);
    return { category, score, order };
  }).sort((a, b) => b.score - a.score || a.order - b.order);

  if (scoredCategories[0]?.score > 0) return scoredCategories[0].category;
  return makeCustomCategory(bubble.subject || '');
};

export const getBubbleTopicGroupId = (bubble = {}) => String(
  bubble.topicGroupId || bubble.parentBubble || bubble._id || ''
);

export const collectLeakedTopicGroups = (bubbles = []) => {
  const groups = new Map();

  bubbles.filter((bubble) => bubble.hasLeaked).forEach((bubble) => {
    const groupId = getBubbleTopicGroupId(bubble);
    if (!groupId) return;

    const previous = groups.get(groupId);
    const bubbleComments = bubble.commentsCount ?? bubble.comments?.length ?? 0;
    const previousComments = previous?.bubble.commentsCount
      ?? previous?.bubble.comments?.length
      ?? 0;

    groups.set(groupId, {
      bubble: !previous || bubbleComments > previousComments ? bubble : previous.bubble,
    });
  });

  return [...groups.values()].map(({ bubble }) => ({
    bubble,
    groupId: getBubbleTopicGroupId(bubble),
    sourceCategory: classifyBubbleCategory(bubble),
  }));
};

export { CATEGORY_RULES };
