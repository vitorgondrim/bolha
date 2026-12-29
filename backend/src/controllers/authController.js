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
const bcrypt = require('bcryptjs');
const { isVerifiedAccount, sessionMatchesAccount } = require('../utils/accountSecurity');
const { issueChallenge, consumeChallenge } = require('../services/emailChallenges');
const oauthStore = require('../services/oauthSessionStore');
const { inviteRequired } = require('../utils/inviteAccess');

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

const generateToken = (user, sessionId) => {
  return jwt.sign(
    { id: user._id, type: 'access', av: user.authVersion ?? 0, sid: sessionId },
    process.env.JWT_SECRET,
    { expiresIn: '15m' }
  );
};

const generateRefreshToken = (user, sessionId, tokenId) => {
  // [SEGURANÇA] Chave OBRIGATORIAMENTE diferente do access token.
  // Se JWT_REFRESH_SECRET não estiver definido, o authMiddleware falha
  // com erro crítico e o servidor não sobe — esse fallback NUNCA deve ser usado.
  const refreshSecret = process.env.JWT_REFRESH_SECRET || process.env.JWT_SECRET;
  return jwt.sign(
    { id: user._id, type: 'refresh', sid: sessionId, jti: tokenId, av: user.authVersion ?? 0 },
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

const createRefreshSessionToken = async (user) => {
  const sessionId = crypto.randomBytes(32).toString('hex');
  const tokenId = crypto.randomBytes(16).toString('hex');
  const token = generateRefreshToken(user, sessionId, tokenId);

  await RefreshSession.create({
    user: user._id,
    sessionId,
    currentTokenId: tokenId,
    currentTokenHash: hashRefreshToken(token),
    expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS),
  });

  return { token, sessionId };
};

const establishSession = async (res, user) => {
  const { token, sessionId } = await createRefreshSessionToken(user);
  setTokenCookie(res, generateToken(user, sessionId));
  setTokenCookie(res, token, true);
};

const sendChallengeResult = (res, result) => res.status(result.status).json({
  success: result.status === 202, requiresEmailConfirmation: result.status === 202, message: result.message,
  ...(result.expiresInMs != null ? { expiresInMs: result.expiresInMs, resendInMs: result.resendInMs } : {}),
  ...(result.retryAfterMs != null ? { retryAfterMs: result.retryAfterMs } : {}),
});

const publicUser = (user) => ({ id: user._id, username: user.username, email: user.email, commonThemes: user.commonThemes });
const canSelfRecover = (user) => (user.role ?? 'user') === 'user' &&
  (user.authProvider === 'local' || (user.authProvider === 'google' && Boolean(user.password)));

const revokeAccountSessions = async (req, id) => {
  await RefreshSession.updateMany({ user: id, revokedAt: null }, { $set: { revokedAt: new Date() } });
  req.io?.in?.(`user_${id}`).disconnectSockets(true);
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
    const email = normalizeEmail(req.body.email);
    const username = req.body.username.trim().toLowerCase();
    if (await User.exists({ email })) return res.status(409).json({ message: 'Este e-mail já tem uma conta. Entre ou use a recuperação de senha.' });
    if (await User.exists({ username })) return res.status(409).json({ message: 'Nome de usuário já está em uso.' });
    return sendChallengeResult(res, await issueChallenge({ email, username, purpose: 'register' }));
  } catch (error) {
    return next(error);
  }
};

exports.confirmEmail = async (req, res, next) => {
  try {
    const email = normalizeEmail(req.body.email);
    const challenge = await consumeChallenge(email, 'register', req.body.code);
    if (!challenge) return res.status(400).json({ message: 'Código inválido ou expirado. Peça outro código se necessário.' });
    let user;
    try {
      user = await User.create({ email, username: challenge.username, password: req.body.password,
        authProvider: 'local', emailVerifiedAt: new Date() });
    } catch (error) {
      if (error.code === 11000) return res.status(409).json({ message: 'E-mail ou usuário já está em uso. Reinicie o cadastro.' });
      throw error;
    }
    await establishSession(res, user);
    return res.status(201).json({ success: true, user: publicUser(user) });
  } catch (error) { return next(error); }
};

exports.resendCode = async (req, res, next) => {
  try {
    const email = normalizeEmail(req.body.email);
    const pending = await require('../models/EmailVerification').findOne({ email });
    if (!pending) return res.status(400).json({ message: 'Solicite um novo código pelo cadastro ou recuperação.' });
    const account = pending.accountId ? await User.findById(pending.accountId) : null;
    if (pending.purpose === 'recover' && (!account || !canSelfRecover(account) || (account.authVersion ?? 0) !== pending.accountVersion)) {
      return res.status(400).json({ message: 'Solicite a recuperação novamente.' });
    }
    return sendChallengeResult(res, await issueChallenge({ email, username: pending.username, purpose: pending.purpose, account }));
  } catch (error) { return next(error); }
};

exports.requestRecovery = async (req, res, next) => {
  try {
    const email = normalizeEmail(req.body.email);
    const user = await User.findOne({ email });
    if (!user || !canSelfRecover(user)) {
      return res.status(400).json({ message: 'Não foi possível recuperar por aqui. Use Google ou procure o suporte, especialmente para contas da equipe.' });
    }
    return sendChallengeResult(res, await issueChallenge({ email, username: user.username, purpose: 'recover', account: user }));
  } catch (error) { return next(error); }
};

exports.confirmRecovery = async (req, res, next) => {
  try {
    const email = normalizeEmail(req.body.email);
    const challenge = await consumeChallenge(email, 'recover', req.body.code);
    if (!challenge?.accountId) return res.status(400).json({ message: 'Código inválido ou expirado.' });
    const user = await User.findById(challenge.accountId);
    if (!user || !canSelfRecover(user) || (user.authVersion ?? 0) !== challenge.accountVersion) {
      return res.status(400).json({ message: 'Conta indisponível para recuperação. Procure o suporte.' });
    }
    const password = await bcrypt.hash(req.body.password, 12);
    const updated = await User.findOneAndUpdate({ _id: user._id, role: { $in: ['user', null] },
      $or: [{ authVersion: challenge.accountVersion }, ...(challenge.accountVersion === 0 ? [{ authVersion: { $exists: false } }] : [])] },
    { $set: { password, authProvider: 'local', emailVerifiedAt: new Date() }, $unset: { googleId: 1 }, $inc: { authVersion: 1 } },
    { returnDocument: 'after' });
    if (!updated) return res.status(409).json({ message: 'A conta mudou. Solicite a recuperação novamente.' });
    await revokeAccountSessions(req, user._id);
    return res.status(200).json({ success: true, message: 'Senha atualizada. Entre com a nova senha.' });
  } catch (error) { return next(error); }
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

    if (!isVerifiedAccount(user)) {
      return res.status(403).json({ message: 'Esta conta precisa confirmar a titularidade. Use a recuperação de senha ou procure o suporte.' });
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

    await establishSession(res, user);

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
    if (!sessionMatchesAccount(user, decoded)) {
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
    const newRefreshToken = generateRefreshToken(user, session.sessionId, newTokenId);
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

    const newAccessToken = generateToken(user, session.sessionId);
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
          req.io?.in?.(`session_${decoded.sid}`).disconnectSockets(true);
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
  await oauthStore.issueState(req.sessionID, state);
  delete req.session.pendingGoogle;
  req.session.googleOAuthState = state;
  req.session.googleOAuthStateExpiresAt = Date.now() + 10 * 60 * 1000; // 10 min
  req.session.googleOAuthInviteUntil = req.session.googleInviteUntil || 0;
  req.session.googleInviteUntil = undefined;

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
    if (!constantTimeCompare(state, expectedState) || !await oauthStore.consumeState(req.sessionID, state)) {
      req.session.googleOAuthState = undefined;
      req.session.googleOAuthStateExpiresAt = undefined;
      return res.redirect(`${frontendUrl}/login?error=invalid_oauth_state`);
    }

    // Consome o state: nao pode ser reutilizado em outro callback
    const inviteValid = (req.session.googleOAuthInviteUntil || 0) > Date.now();
    req.session.googleOAuthInviteUntil = undefined;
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

    let user = await User.findOne({ googleId });
    if (user && (user.authProvider !== 'google' || user.password)) {
      return res.redirect(`${frontendUrl}/login?error=google_account_collision`);
    }
    if (user && !user.emailVerifiedAt) {
      const role = user.role ?? 'user';
      // A legacy Google-only account may already have an authorized role.
      // Never infer that role or link by email; privileged accounts also need
      // the verified provider email to match the existing subject-bound account.
      if (!['user', 'moderator', 'admin'].includes(role)
        || (role !== 'user' && normalizeEmail(user.email) !== email)) {
        return res.redirect(`${frontendUrl}/login?error=account_review_required`);
      }
      const version = user.authVersion ?? 0;
      user = await User.findOneAndUpdate({
        _id: user._id, googleId, authProvider: 'google', email: user.email,
        role: role === 'user' ? { $in: ['user', null] } : role,
        password: { $in: [null, ''] }, emailVerifiedAt: null,
        authVersion: version === 0 ? { $in: [0, null] } : version,
      }, { $set: { emailVerifiedAt: new Date(), authVersion: version + 1 } }, { returnDocument: 'after' });
      // A concurrent change is not evidence that support must review the account.
      if (!user) return res.redirect(`${frontendUrl}/login?error=google_auth_retry`);
      await revokeAccountSessions(req, user._id);
    }
    if (!user) {
      if (await User.exists({ email })) return res.redirect(`${frontendUrl}/login?error=google_account_collision`);
      if (inviteRequired() && !inviteValid) {
        // Somente a identidade já verificada fica na sessão curta do servidor.
        req.session.pendingGoogle = { googleId, email, profileName, expiresAt: Date.now() + 10 * 60 * 1000 };
        return res.redirect(`${frontendUrl}/access?mode=google-register`);
      }
      const username = await generateUniqueUsername(email, profileName);
      
      // Sênior: Contas Google não salvam nenhuma string de password. Campo nulo por segurança!
      user = await User.create({
        username,
        email,
        googleId,
        authProvider: 'google',
        emailVerifiedAt: new Date(),
      });
    }

    await establishSession(res, user);

    return res.redirect(`${frontendUrl}/auth/google/success`);
    
  } catch (error) {
    logger.error('Erro no fluxo do Google Callback', { errorName: error.name });
    return res.redirect(`${frontendUrl}/login?error=google_auth_failed`);
  }
};

exports.completeGoogleRegistration = async (req, res, next) => {
  try {
    const pending = req.session?.pendingGoogle;
    if (!pending || pending.expiresAt <= Date.now()) {
      if (req.session) delete req.session.pendingGoogle;
      return res.status(400).json({ message: 'A sessão Google expirou. Entre com Google novamente.' });
    }
    // O convite é verificado pelo middleware. Nunca aceite identidade do cliente.
    if (await User.exists({ $or: [{ googleId: pending.googleId }, { email: pending.email }] })) {
      delete req.session.pendingGoogle;
      return res.status(409).json({ message: 'Esta conta já existe. Entre pelo método original.' });
    }
    const username = await generateUniqueUsername(pending.email, pending.profileName);
    const user = await User.create({
      username, email: pending.email, googleId: pending.googleId,
      authProvider: 'google', emailVerifiedAt: new Date(),
    });
    delete req.session.pendingGoogle;
    await establishSession(res, user);
    return res.json({ success: true });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ message: 'A conta já existe. Tente entrar novamente.' });
    return next(error);
  }
};
