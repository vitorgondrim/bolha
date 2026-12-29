const logger = require('../../src/utils/logger');
const errorHandler = require('../../src/middlewares/errorMiddleware');

const createResponse = () => ({
  statusCode: 200,
  body: null,
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  },
});

describe('errorHandler', () => {
  const originalNodeEnv = process.env.NODE_ENV;

  beforeEach(() => {
    vi.spyOn(logger, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalNodeEnv;
    vi.restoreAllMocks();
  });

  it('does not expose or log raw server error messages in production', () => {
    process.env.NODE_ENV = 'production';
    const response = createResponse();
    const secretLikeDetails = 'Mongo connection credentials must stay private';

    errorHandler(
      new Error(secretLikeDetails),
      { method: 'GET', path: '/api/private' },
      response,
      vi.fn()
    );

    expect(response.statusCode).toBe(500);
    expect(response.body.message).toBe('Ocorreu um erro interno no servidor.');
    expect(JSON.stringify(response.body)).not.toContain(secretLikeDetails);
    expect(JSON.stringify(logger.error.mock.calls)).not.toContain(secretLikeDetails);
  });

  it('does not echo raw client exception messages', () => {
    process.env.NODE_ENV = 'production';
    const response = createResponse();

    errorHandler(
      Object.assign(new Error('Identificador inválido.'), { statusCode: 400 }),
      { method: 'GET', path: '/api/users/profile' },
      response,
      vi.fn()
    );

    expect(response.statusCode).toBe(400);
    expect(response.body.message).not.toContain('Identificador inválido.');
  });
});
