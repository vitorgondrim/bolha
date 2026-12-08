const { createCsrfOriginGuard } = require('../../src/middlewares/csrfOriginGuard');

const allowedOrigins = new Set(['http://localhost:5173', 'https://bolha.example']);

const runGuard = ({ method = 'POST', origin, cookies = {} }) => {
  const req = {
    method,
    cookies,
    get: (header) => header.toLowerCase() === 'origin' ? origin : undefined,
  };
  const res = {
    statusCode: null,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
  let passed = false;

  createCsrfOriginGuard(allowedOrigins)(req, res, () => { passed = true; });
  return { passed, res };
};

describe('CSRF origin guard', () => {
  it('allows unsafe requests from an approved frontend origin', () => {
    expect(runGuard({ origin: 'http://localhost:5173', cookies: { token: 'present' } }).passed).toBe(true);
  });

  it('rejects unsafe requests from an unapproved origin', () => {
    const { passed, res } = runGuard({ origin: 'https://attacker.example' });
    expect(passed).toBe(false);
    expect(res.statusCode).toBe(403);
  });

  it('requires an origin when an unsafe request uses authentication cookies', () => {
    const { passed, res } = runGuard({ cookies: { refreshToken: 'present' } });
    expect(passed).toBe(false);
    expect(res.statusCode).toBe(403);
  });

  it('allows originless bearer clients and safe requests', () => {
    expect(runGuard({}).passed).toBe(true);
    expect(runGuard({ method: 'GET', cookies: { token: 'present' } }).passed).toBe(true);
  });
});
