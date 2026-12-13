const logger = require('../../src/utils/logger');
const {
  classifyCloudinaryUploadError,
  respondToCloudinaryUploadFailure,
} = require('../../src/middlewares/uploadMiddleware');

describe('Cloudinary upload diagnostics', () => {
  it.each([
    [{ http_code: 401 }, { status: 401, category: 'autenticacao' }],
    [{ code: 'ETIMEDOUT' }, { status: null, category: 'timeout' }],
    [{ code: 'ENOTFOUND' }, { status: null, category: 'rede' }],
    [{ http_code: 415 }, { status: 415, category: 'formato' }],
    [{ http_code: 429 }, { status: 429, category: 'limite' }],
    [{ http_code: 503 }, { status: 503, category: 'desconhecido' }],
  ])('classifies provider metadata without exposing error text', (error, expected) => {
    expect(classifyCloudinaryUploadError({ ...error, message: 'private test detail' })).toEqual(expected);
  });

  it('keeps the 502 response and logs only status and safe category on upload failure', async () => {
    const uploadError = Object.assign(new Error('fake credential and image detail'), {
      http_code: 401,
      api_key: 'fake-api-key',
      signature: 'fake-signature',
    });
    const warnSpy = vi.spyOn(logger, 'warn').mockImplementation(() => {});
    const response = { status: vi.fn(), json: vi.fn() };
    response.status.mockReturnValue(response);

    try {
      respondToCloudinaryUploadFailure(response, uploadError);

      expect(response.status).toHaveBeenCalledWith(502);
      expect(response.json).toHaveBeenCalledWith(expect.objectContaining({
        code: 'CLOUDINARY_UPLOAD_FAILED',
      }));
      expect(warnSpy).toHaveBeenCalledWith('Falha no upload ao Cloudinary', {
        status: 401,
        category: 'autenticacao',
      });
      const loggedData = JSON.stringify(warnSpy.mock.calls);
      expect(loggedData).not.toContain('fake credential and image detail');
      expect(loggedData).not.toContain('fake-api-key');
      expect(loggedData).not.toContain('fake-signature');
    } finally {
      warnSpy.mockRestore();
    }
  });
});
