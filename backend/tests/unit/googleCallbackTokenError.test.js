const { googleCallback } = require('../../src/controllers/authController');
const logger = require('../../src/utils/logger');
const oauthStore = require('../../src/services/oauthSessionStore');

describe('Google OAuth token error logging', () => {
  const originalFetch = global.fetch;
  const makeRequest = (state = 'state-test') => ({
    query: { code: 'fake-code', state },
    session: {
      googleOAuthState: 'state-test',
      googleOAuthStateExpiresAt: Date.now() + 60_000,
    },
  });
  const makeResponse = () => ({ redirect: vi.fn() });

  afterEach(() => {
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  beforeEach(() => { vi.spyOn(oauthStore, 'consumeState').mockResolvedValue(true); });

  it('logs only HTTP status and an allowlisted OAuth error code', async () => {
    const sensitiveDescription = 'fake sensitive provider detail';
    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 400,
      json: async () => ({ error: 'invalid_grant', error_description: sensitiveDescription }),
    });
    const errorSpy = vi.spyOn(logger, 'error').mockImplementation(() => {});
    const res = makeResponse();

    await googleCallback(makeRequest(), res);

    expect(errorSpy).toHaveBeenCalledWith(
      'Falha na comunicacao com o Token Gateway do Google',
      { httpStatus: 400, googleError: 'invalid_grant' }
    );
    expect(JSON.stringify(errorSpy.mock.calls)).not.toContain(sensitiveDescription);
    expect(res.redirect).toHaveBeenCalledWith(expect.stringContaining('google_gateway_error'));
  });

  it('replaces an unrecognized provider error with a generic category', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      json: async () => ({ error: 'untrusted-code', error_description: 'fake detail' }),
    });
    const errorSpy = vi.spyOn(logger, 'error').mockImplementation(() => {});

    await googleCallback(makeRequest(), makeResponse());

    expect(errorSpy).toHaveBeenCalledWith(
      'Falha na comunicacao com o Token Gateway do Google',
      { httpStatus: 401, googleError: 'other' }
    );
    expect(JSON.stringify(errorSpy.mock.calls)).not.toContain('untrusted-code');
    expect(JSON.stringify(errorSpy.mock.calls)).not.toContain('fake detail');
  });

  it('continues rejecting an invalid OAuth state before contacting Google', async () => {
    global.fetch = vi.fn();
    const res = makeResponse();

    await googleCallback(makeRequest('wrong-state'), res);

    expect(global.fetch).not.toHaveBeenCalled();
    expect(res.redirect).toHaveBeenCalledWith(expect.stringContaining('invalid_oauth_state'));
  });
});
