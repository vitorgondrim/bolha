const {
  buildSubjectVector,
  topicSimilarity,
  findSimilarTopics,
  selectTopicMother,
} = require('../../src/utils/topicMatching');
const { bubbleSchema } = require('../../src/schemas/bubbleSchema');

describe('topic matching', () => {
  it('accepts custom subjects beyond the suggested list', () => {
    const parsed = bubbleSchema.safeParse({
      title: 'Nebulosas distantes',
      content: 'Uma conversa sobre astronomia e cosmologia.',
      subject: 'Astronomia e cosmologia',
    });

    expect(parsed.success).toBe(true);
    expect(parsed.data.subject).toBe('Astronomia e cosmologia');
    expect(bubbleSchema.safeParse({
      title: 'Assunto longo',
      content: 'Texto válido.',
      subject: 'a'.repeat(81),
    }).success).toBe(false);
  });

  it('normalizes accents and ignores common words', () => {
    const vector = buildSubjectVector({
      subject: 'Futebol',
      title: 'A paixão pelo futebol',
      content: 'Como o campeonato brasileiro mudou',
    });

    expect(vector.map(({ keyword }) => keyword)).toContain('paixao');
    expect(vector.map(({ keyword }) => keyword)).not.toContain('pelo');
  });

  it('keeps short technical subjects and recognizes words in non-Latin scripts', () => {
    expect(buildSubjectVector({ subject: 'IA' }).map(({ keyword }) => keyword)).toContain('ia');
    expect(buildSubjectVector({ subject: '5G' }).map(({ keyword }) => keyword)).toContain('5g');
    expect(buildSubjectVector({ subject: 'C++' }).map(({ keyword }) => keyword)).toContain('c++');
    expect(buildSubjectVector({ subject: 'C#' }).map(({ keyword }) => keyword)).toContain('c#');
    expect(buildSubjectVector({ subject: '日本語' }).map(({ keyword }) => keyword)).toContain('日本語');
    expect(buildSubjectVector({ subject: 'हिन्दी' }).map(({ keyword }) => keyword)).toContain('हिन्दी');
    expect(topicSimilarity(
      { subject: 'IA', title: 'Modelos de IA', content: 'IA generativa' },
      { subject: 'IA', title: 'IA no cotidiano', content: 'Inteligência artificial' }
    )).toBe(1);
  });

  it('matches ideas that share a specific subject or multiple meaningful words', () => {
    expect(topicSimilarity(
      { subject: 'Basquete', title: 'Times e campeonato', content: 'basquete brasileiro' },
      { subject: 'Basquete', title: 'Meu time', content: 'jogo de basquete' }
    )).toBe(1);

    expect(topicSimilarity(
      { subject: 'Geral', title: 'Futebol paulista', content: 'meu time venceu no futebol paulista' },
      { subject: 'Geral', title: 'Futebol paulista', content: 'paixão pelo futebol paulista' }
    )).toBeGreaterThan(0);

    expect(topicSimilarity(
      { subject: 'Esportes', title: 'Futebol e campeonato', content: 'Meu time venceu.' },
      { subject: 'Esportes', title: 'Basquete e campeonato', content: 'Meu time jogou.' }
    )).toBe(0);

    expect(topicSimilarity(
      { subject: 'Futebol', title: 'Clubes de bairro', content: 'Clubes criam espaços de encontro para jovens.' },
      { subject: 'Basquete', title: 'Quadras de bairro', content: 'Clubes criam espaços de encontro para jovens.' }
    )).toBeGreaterThan(0);
  });

  it('connects different subjects through one explicitly mentioned central topic', () => {
    expect(topicSimilarity(
      { subject: 'Futebol', title: 'Rivalidade entre clubes', content: 'Torcida apaixonada' },
      { subject: 'Basquete', title: 'A quadra e o futebol', content: 'Cestas decisivas' }
    )).toBeGreaterThan(0);

    expect(topicSimilarity(
      { subject: 'Astronomia', title: 'Observações noturnas', content: 'jovens' },
      { subject: 'Culinária', title: 'Receitas rápidas', content: 'jovens' }
    )).toBe(0);
  });

  it('chooses the most discussed matching bubble as the mother', () => {
    const idea = { subject: 'Basquete', title: 'Basquete nacional', content: 'times brasileiros' };
    const mother = selectTopicMother([
      { _id: 'less-discussed', subject: 'Basquete', title: 'Basquete', content: 'times', commentsCount: 2 },
      { _id: 'most-discussed', subject: 'Basquete', title: 'Basquete', content: 'times', commentsCount: 8 },
    ], idea);

    expect(mother._id).toBe('most-discussed');
    expect(findSimilarTopics([
      { _id: 'a', subject: 'Basquete', title: 'Basquete', content: 'times' },
      { _id: 'b', subject: 'Futebol', title: 'Futebol', content: 'estádios' },
    ], idea).map(({ _id }) => _id)).toEqual(['a']);
  });
});
