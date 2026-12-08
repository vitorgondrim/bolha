const { validateObjectIdParam } = require('../../src/middlewares/validateObjectIdParam');

describe('validateObjectIdParam', () => {
  const makeResponse = () => ({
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

  it('rejects malformed identifiers before the controller queries MongoDB', () => {
    const response = makeResponse();
    const next = vi.fn();

    validateObjectIdParam('id', 'Bolha')({ params: { id: 'not-an-object-id' } }, response, next);

    expect(response.statusCode).toBe(400);
    expect(response.body.message).toBe('Bolha inválido.');
    expect(next).not.toHaveBeenCalled();
  });

  it('passes valid ObjectId values to the controller', () => {
    const response = makeResponse();
    const next = vi.fn();
    const id = '507f1f77bcf86cd799439011';

    validateObjectIdParam('id', 'Bolha')({ params: { id } }, response, next);

    expect(next).toHaveBeenCalledOnce();
    expect(response.statusCode).toBe(200);
  });
});
