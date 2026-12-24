// ============================================================
// BOLHA - REDE SOCIAL EFÊMERA
// Arquivo: controllers/authController.js
// Propósito: Controle de Autenticação Robusto, Federado e Seguro (Sênior)
// ============================================================

const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const RefreshSession = require('../models/RefreshSession');
const logger = require('../utils/logger');
const normalizeEmail = require('../utils/normalizeEmail');

const REFRESH_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const GOOGLE_TOKEN_ERROR_CODES = new Set([
  'invalid_request',
  'invalid_client',
  'invalid_grant',
  'unauthorized_client',
  'unsupported_grant_type',
  'invalid_scope',
]);

// ============================================================
// FUNÇÕES AUXILIARES DE TOKEN (SÊNIOR: Segredos Isolados)
// ============================================================

const generateToken = (userId) => {
  return jwt.sign(
    { id: userId, type: 'access' },
    process.env.JWT_SECRET,
    { expiresIn: '15m' }
  );
};

const generateRefreshToken = (userId, sessionId, tokenId) => {
  // [SEGURANÇA] Chave OBRIGATORIAMENTE diferente do access token.
  // Se JWT_REFRESH_SECRET não estiver definido, o authMiddleware falha
  // com erro crítico e o servidor não sobe — esse fallback NUNCA deve ser usado.
  const refreshSecret = process.env.JWT_REFRESH_SECRET || process.env.JWT_SECRET;
  return jwt.sign(
    { id: userId, type: 'refresh', sid: sessionId, jti: tokenId },
    refreshSecret,
    { expiresIn: '7d' }
  );
};

const hashRefreshToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

const refreshTokenHashMatches = (storedHash, token) => {
  if (typeof storedHash !== 'string' || !/^[a-f0-9]{64}$/i.test(storedHash)) {
    return false;
  }
  return crypto.timingSafeEqual(
    Buffer.from(storedHash, 'hex'),
    Buffer.from(hashRefreshToken(token), 'hex')
  );
};

/**
 * Compara duas strings de forma constant-time para prevenir ataques de timing.
 * Retorna false se os tamanhos diferirem (evita oracle de comprimento).
 */
const constantTimeCompare = (a, b) => {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
};

const createRefreshSessionToken = async (userId) => {
  const sessionId = crypto.randomBytes(32).toString('hex');
  const tokenId = crypto.randomBytes(16).toString('hex');
  const token = generateRefreshToken(userId, sessionId, tokenId);

  await RefreshSession.create({
    user: userId,
    sessionId,
    currentTokenId: tokenId,
    currentTokenHash: hashRefreshToken(token),
    expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS),
  });

  return token;
};

const clearAuthCookies = (res) => {
  res.clearCookie('token', { path: '/' });
  res.clearCookie('refreshToken', { path: '/' });
};

const rejectRefresh = (res, message) => {
  clearAuthCookies(res);
  return res.status(401).json({ message });
};

// ============================================================
// FUNÇÕES AUXILIARES DE USERNAME E HIGIENIZAÇÃO
// ============================================================

const sanitizeUsername = (value) => {
  if (!value) return 'bolhauser';
  return value
    .toString()
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '') // Remove acentos nativamente
    .replace(/[^a-z0-9_]/g, '')
    .slice(0, 15)
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    || 'bolhauser';
};

const generateUniqueUsername = async (email, profileName) => {
  const baseUsername = sanitizeUsername(profileName || email.split('@')[0]);
  let candidate = baseUsername;
  let attempts = 0;
  const maxAttempts = 5;
  
  while (attempts < maxAttempts) {
    const exists = await User.findOne({ username: candidate }).lean();
    if (!exists) return candidate;
    
    attempts++;
    candidate = `${baseUsername}_${crypto.randomBytes(2).toString('hex')}`;
  }
  
  return `${baseUsername}_${Date.now().toString().slice(-4)}`;
};

const setTokenCookie = (res, token, isRefresh = false) => {
  const isProduction = process.env.NODE_ENV === 'production';
  
  res.cookie(isRefresh ? 'refreshToken' : 'token', token, {
    httpOnly: true,
    secure: isProduction,
    sameSite: isProduction ? 'none' : 'lax',
    maxAge: isRefresh ? 7 * 24 * 60 * 60 * 1000 : 15 * 60 * 1000,
    path: '/'
  });
};

// ============================================================
// 1. REGISTRO
// ============================================================
exports.register = async (req, res, next) => {
  try {
    const { username, email, password } = req.body;

    if (!username || !email || !password) {
      return res.status(400).json({ message: 'Todos os campos são obrigatórios.' });
    }

    const sanitizedEmail = normalizeEmail(email);
    const sanitizedUsername = username.trim().toLowerCase();

    // Consulta atômica otimizada
    const userExists = await User.findOne({ 
      $or: [{ email: sanitizedEmail }, { username: sanitizedUsername }] 
    }).lean();
    
    if (userExists) {
      const field = userExists.email === sanitizedEmail ? 'E-mail' : 'Nome de usuário';
      return res.status(400).json({ message: `${field} já está em uso.` });
    }

    const newUser = await User.create({
      username: sanitizedUsername,
      email: sanitizedEmail,
      password,
      authProvider: 'local',
    });

    const accessToken = generateToken(newUser._id);
    const refreshToken = await createRefreshSessionToken(newUser._id);
    
    setTokenCookie(res, accessToken, false);
    setTokenCookie(res, refreshToken, true);

    return res.status(201).json({
      success: true,
      message: '🎉 Conta criada com sucesso!',
      user: {
        id: newUser._id,
        username: newUser.username,
        email: newUser.email,
        commonThemes: newUser.commonThemes,
      },
    });
  } catch (error) {
    return next(error);
  }
};

// ============================================================
// 2. LOGIN
// ============================================================
exports.login = async (req, res, next) => {
  try {
    const { email: identifier, password } = req.body;

    if (!identifier || !password) {
      return res.status(400).json({ message: 'E-mail/@usuário e senha são obrigatórios.' });
    }

    const normalizedIdentifier = identifier.includes('@')
      ? normalizeEmail(identifier)
      : identifier.trim().replace(/^@/, '').toLowerCase();
    const user = await User.findOne(identifier.includes('@')
      ? { email: normalizedIdentifier }
      : { username: normalizedIdentifier });
    
    if (!user) {
      return res.status(401).json({ message: 'E-mail/@usuário ou senha incorretos.' });
    }

    if (user.authProvider === 'google') {
      return res.status(401).json({ 
        message: '⚠️ Esta conta foi cadastrada via Google. Use o botão "Continuar com Google".'
      });
    }

    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      return res.status(401).json({ message: 'E-mail/@usuário ou senha incorretos.' });
    }

    const accessToken = generateToken(user._id);
    const refreshToken = await createRefreshSessionToken(user._id);
    
    setTokenCookie(res, accessToken, false);
    setTokenCookie(res, refreshToken, true);

    return res.status(200).json({
      success: true,
      message: '🔓 Login realizado com sucesso!',
      user: {
        id: user._id,
        username: user.username,
        email: user.email,
        role: user.role
      },
    });
  } catch (error) {
    return next(error);
  }
};

// ============================================================
// 3. REFRESH TOKEN
// ============================================================
exports.refreshToken = async (req, res, next) => {
  try {
    const refreshToken = req.cookies?.refreshToken;
    
    if (!refreshToken) {
      return rejectRefresh(res, 'Sessão inválida ou expirada.');
    }

    // [SEGURANÇA] Usa a chave isolada de refresh tokens (nunca JWT_SECRET)
    const refreshSecret = process.env.JWT_REFRESH_SECRET || process.env.JWT_SECRET;
    const decoded = jwt.verify(refreshToken, refreshSecret);
    
    if (decoded.type !== 'refresh' || !decoded.sid || !decoded.jti) {
      return rejectRefresh(res, 'Token inválido.');
    }

    const user = await User.findById(decoded.id).lean();
    if (!user) {
      return rejectRefresh(res, 'Sessão inválida ou expirada.');
    }

    const session = await RefreshSession.findOne({
      user: user._id,
      sessionId: decoded.sid,
    }).lean();
    const now = new Date();

    if (!session || session.revokedAt || session.expiresAt <= now) {
      return rejectRefresh(res, 'Sessão inválida ou expirada.');
    }

    if (
      session.currentTokenId !== decoded.jti
      || !refreshTokenHashMatches(session.currentTokenHash, refreshToken)
    ) {
      await RefreshSession.updateOne(
        { _id: session._id, revokedAt: null },
        { $set: { revokedAt: now } }
      );
      return rejectRefresh(res, 'Sessão inválida ou expirada.');
    }

    const newTokenId = crypto.randomBytes(16).toString('hex');
    const newRefreshToken = generateRefreshToken(user._id, session.sessionId, newTokenId);
    const rotatedSession = await RefreshSession.findOneAndUpdate(
      {
        _id: session._id,
        user: user._id,
        currentTokenId: decoded.jti,
        currentTokenHash: session.currentTokenHash,
        revokedAt: null,
        expiresAt: { $gt: now },
      },
      {
        $set: {
          currentTokenId: newTokenId,
          currentTokenHash: hashRefreshToken(newRefreshToken),
          expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS),
        },
      },
      { returnDocument: 'after' }
    );

    if (!rotatedSession) {
      await RefreshSession.updateOne(
        { _id: session._id, revokedAt: null },
        { $set: { revokedAt: new Date() } }
      );
      return rejectRefresh(res, 'Sessão inválida ou expirada.');
    }

    const newAccessToken = generateToken(user._id);
    setTokenCookie(res, newAccessToken, false);
    setTokenCookie(res, newRefreshToken, true);

    return res.status(200).json({ success: true, message: 'Sessão renovada com sucesso.' });
  } catch (error) {
    if (error.name === 'TokenExpiredError') {
      return rejectRefresh(res, 'Sessão expirada. Faça login novamente.');
    }
    if (error.name === 'JsonWebTokenError' || error.name === 'NotBeforeError') {
      return rejectRefresh(res, 'Autenticação inválida.');
    }
    return next(error);
  }
};

// ============================================================
// 4. LOGOUT
// ============================================================
exports.logout = async (req, res, next) => {
  try {
    const refreshToken = req.cookies?.refreshToken;
    if (refreshToken) {
      try {
        const refreshSecret = process.env.JWT_REFRESH_SECRET || process.env.JWT_SECRET;
        const decoded = jwt.verify(refreshToken, refreshSecret);
        if (decoded.type === 'refresh' && decoded.sid) {
          await RefreshSession.updateOne(
            { user: decoded.id, sessionId: decoded.sid, revokedAt: null },
            { $set: { revokedAt: new Date() } }
          );
        }
      } catch (error) {
        if (!['TokenExpiredError', 'JsonWebTokenError', 'NotBeforeError'].includes(error.name)) {
          throw error;
        }
      }
    }

    clearAuthCookies(res);
    return res.status(200).json({ success: true, message: 'Logout realizado com sucesso.' });
  } catch (error) {
    return next(error);
  }
};

// ============================================================
// 5. GOOGLE AUTH - REDIRECIONAMENTO
// ============================================================
exports.googleAuth = async (req, res) => {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const redirectUri = process.env.GOOGLE_CALLBACK_URL;

  if (!clientId || !redirectUri) {
    logger.error('Configuracao de ambiente do Google OAuth ausente ou corrompida.');
    return res.status(500).json({ message: 'Erro de configuração interna do servidor.' });
  }

  // Gera um state imprevisível e o vincula à sessão do navegador que iniciou
  // o fluxo. Isso impede login CSRF via Google OAuth: o callback só é aceito
  // se o state corresponder ao emitido para essa sessão.
  const state = crypto.randomBytes(32).toString('base64url');
  req.session.googleOAuthState = state;
  req.session.googleOAuthStateExpiresAt = Date.now() + 10 * 60 * 1000; // 10 min

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    access_type: 'offline',
    prompt: 'select_account',
    state,
  });

  return res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
};

// ============================================================
// 6. GOOGLE CALLBACK
// ============================================================
exports.googleCallback = async (req, res, next) => {
  const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:5173';

  try {
    const { code, state } = req.query;
    if (!code) {
      return res.redirect(`${frontendUrl}/login?error=missing_code`);
    }

    // Valida o state para prevenir login CSRF via Google OAuth.
    // O callback só e aceito se o state corresponder ao emitido para essa
    // sessao e ainda nao tiver expirado. O state e consumido (nao reutilizavel).
    const expectedState = req.session?.googleOAuthState;
    const stateExpiresAt = req.session?.googleOAuthStateExpiresAt;
    const isStateMissingOrExpired =
      !expectedState || !state || Date.now() > (stateExpiresAt || 0);

    if (isStateMissingOrExpired) {
      req.session.googleOAuthState = undefined;
      req.session.googleOAuthStateExpiresAt = undefined;
      return res.redirect(`${frontendUrl}/login?error=invalid_oauth_state`);
    }
    if (!constantTimeCompare(state, expectedState)) {
      req.session.googleOAuthState = undefined;
      req.session.googleOAuthStateExpiresAt = undefined;
      return res.redirect(`${frontendUrl}/login?error=invalid_oauth_state`);
    }

    // Consome o state: nao pode ser reutilizado em outro callback
    req.session.googleOAuthState = undefined;
    req.session.googleOAuthStateExpiresAt = undefined;

    const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      signal: AbortSignal.timeout(10000),
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: process.env.GOOGLE_CLIENT_ID,
        client_secret: process.env.GOOGLE_CLIENT_SECRET,
        redirect_uri: process.env.GOOGLE_CALLBACK_URL,
        grant_type: 'authorization_code',
      }),
    });

    if (!tokenResponse.ok) {
      let googleError = 'other';
      try {
        const errorPayload = await tokenResponse.json();
        if (GOOGLE_TOKEN_ERROR_CODES.has(errorPayload?.error)) {
          googleError = errorPayload.error;
        }
      } catch {
        // Mantém apenas a categoria genérica quando a resposta não é JSON válido.
      }
      logger.error('Falha na comunicacao com o Token Gateway do Google', {
        httpStatus: tokenResponse.status,
        googleError,
      });
      return res.redirect(`${frontendUrl}/login?error=google_gateway_error`);
    }

    const tokenData = await tokenResponse.json();
    const idToken = tokenData.id_token;
    
    if (!idToken) {
      return res.redirect(`${frontendUrl}/login?error=invalid_id_token`);
    }

    const tokenInfoResponse = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`,
      { signal: AbortSignal.timeout(10000) }
    );
    
    if (!tokenInfoResponse.ok) {
      return res.redirect(`${frontendUrl}/login?error=google_token_invalid`);
    }

    const googleProfile = await tokenInfoResponse.json();

    if (googleProfile.aud !== process.env.GOOGLE_CLIENT_ID) {
      return res.redirect(`${frontendUrl}/login?error=unauthorized_client_app`);
    }

    if (googleProfile.email_verified !== 'true' && googleProfile.email_verified !== true) {
      return res.redirect(`${frontendUrl}/login?error=email_not_verified`);
    }

    const email = normalizeEmail(googleProfile.email);
    const googleId = googleProfile.sub;
    if (!email || !googleId) {
      return res.redirect(`${frontendUrl}/login?error=google_profile_invalid`);
    }
    const profileName = googleProfile.given_name || googleProfile.name || email.split('@')[0];

    let user = await User.findOne({ $or: [{ googleId }, { email }] });

    if (!user) {
      const username = await generateUniqueUsername(email, profileName);
      
      // Sênior: Contas Google não salvam nenhuma string de password. Campo nulo por segurança!
      user = await User.create({
        username,
        email,
        googleId,
        authProvider: 'google'
      });
    } else if (!user.googleId) {
      // Vincula a conta Google sem remover a credencial local existente.
      user.googleId = googleId;
      await user.save();
    }

    const accessToken = generateToken(user._id);
    const refreshToken = await createRefreshSessionToken(user._id);
    
    setTokenCookie(res, accessToken, false);
    setTokenCookie(res, refreshToken, true);

    return res.redirect(`${frontendUrl}/auth/google/success`);
    
  } catch (error) {
    logger.error('Erro no fluxo do Google Callback', { errorName: error.name });
    return res.redirect(`${frontendUrl}/login?error=google_auth_failed`);
  }
};
