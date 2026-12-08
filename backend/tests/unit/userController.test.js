const { getPublicProfileById } = require('../../src/controllers/userController');

describe('getPublicProfileById', () => {
  it('rejects malformed ids before querying MongoDB', async () => {
    const response = {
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
    };

    await getPublicProfileById({ params: { id: 'invalid-id' } }, response, (error) => {
      throw error;
    });

    expect(response.statusCode).toBe(400);
    expect(response.body.message).toBe('Identificador de usuario invalido.');
  });
});
