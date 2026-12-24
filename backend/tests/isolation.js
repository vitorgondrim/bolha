// Every test uses disposable infrastructure and synthetic credentials.
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'local-test-access-secret';
process.env.JWT_REFRESH_SECRET = 'local-test-refresh-secret';
process.env.SESSION_SECRET = 'local-test-session-secret';
process.env.GOOGLE_CLIENT_ID = 'local-test-google-client';
process.env.GOOGLE_CLIENT_SECRET = 'local-test-google-secret';
process.env.GOOGLE_CALLBACK_URL = 'http://localhost:5000/api/auth/google/callback';
process.env.FRONTEND_URL = 'http://localhost:5173';
process.env.MONGOMS_VERSION ||= '7.0.24';
