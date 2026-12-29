const { sessionSecret } = require('../../src/services/oauthSessionStore');

it('exige segredo dedicado em produção', () => {
  expect(() => sessionSecret({ NODE_ENV: 'production', JWT_SECRET: 'x'.repeat(40) })).toThrow();
  expect(() => sessionSecret({ NODE_ENV: 'production', SESSION_SECRET: 'x'.repeat(40), JWT_SECRET: 'x'.repeat(40) })).toThrow();
  expect(sessionSecret({ NODE_ENV: 'production', SESSION_SECRET: 's'.repeat(40), JWT_SECRET: 'j'.repeat(40) })).toHaveLength(40);
  expect(sessionSecret({ NODE_ENV: 'development', JWT_SECRET: 'local' })).toBe('local');
});
