const { bubbleSchema: shared } = require('../../../shared/schemas/bubbleSchema');
const { bubbleSchema: backend } = require('../../src/schemas/bubbleSchema');

const base = { title: ' Assunto ', content: ' Conversa ' };
const cases = [
  base, {}, null,
  { ...base, subject: '  ', isAnonymous: true, extra: 'ignored' },
  { ...base, subject: 'Esporte', location: { lat: -90, lng: 180 } },
  { ...base, subject: 'A' },
  { ...base, subject: 'AB' },
  { ...base, subject: 'a'.repeat(24) },
  { ...base, subject: 'a'.repeat(25) },
  { ...base, title: 'a'.repeat(60), content: 'b'.repeat(500), subject: 'c'.repeat(80) },
  { ...base, title: 'a'.repeat(61), content: 'b'.repeat(501), subject: 'c'.repeat(81) },
  { ...base, content: '   ', location: { lat: 91, lng: -181 } },
  { ...base, subject: null, isAnonymous: 'true' },
  { ...base, location: { lat: 0 } },
];

function outcome(schema, input) {
  const result = schema.safeParse(input);
  return result.success
    ? { success: true, data: result.data }
    : { success: false, issues: result.error.issues };
}

describe('schemas de bolhas compartilhado e do backend', () => {
  it.each(cases.map((input, index) => [index, input]))('mantêm o mesmo contrato no caso %i', (_index, input) => {
    expect(outcome(backend, input)).toEqual(outcome(shared, input));
  });
});
