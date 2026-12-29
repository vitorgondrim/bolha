// ============================================================
// BOLHA - REDE SOCIAL EFÊMERA
// Arquivo: routes/authRoutes.js
// Propósito: Endpoints de Autenticação e Sessão Segura (Sênior)
// ============================================================

const express = require('express');
const router = express.Router();
const authController = require('../controllers/authController');

// Injeção de Proteções Corporativas
const { validateRegister, validateLogin, validateConfirmation, validateEmailRequest } = require('../middlewares/sanitizeInput');
const { limits, createUserRateLimiter, createMongoStore } = require('../middlewares/rateLimitPerUser');
const rateLimit = require('express-rate-limit');
const { requireInvite, inviteRequired } = require('../utils/inviteAccess');

// Limiter dedicado para rota de atualização de sessão (Prevenção de DoS de decodificação)
const refreshRateLimit = createUserRateLimiter({ windowMs: 15 * 60 * 1000, max: 30 });
const emailDeliveryLimit = rateLimit({
  windowMs: 60 * 60 * 1000, max: 20,
  store: createMongoStore({ collectionName: 'email_delivery_limits', expireTimeMs: 60 * 60 * 1000 }),
  message: { message: 'Muitos códigos solicitados. Tente novamente mais tarde.' },
  standardHeaders: true, legacyHeaders: false,
});

// ============================================================
// ENDPOINTS DE AUTENTICAÇÃO LOCAL
// ============================================================

// Registro de Novos Usuários: Barrado por força bruta de IP e validado semanticamente
router.get('/registration-policy', (_req, res) => res.set('Cache-Control', 'no-store').json({ inviteRequired: inviteRequired() }));
router.post('/register', limits.auth, requireInvite, emailDeliveryLimit, validateRegister, authController.register);
router.post('/confirm-email', limits.auth, requireInvite, validateConfirmation, authController.confirmEmail);
router.post('/google-invite', limits.auth, requireInvite, (req, res) => {
  req.session.googleInviteUntil = Date.now() + 10 * 60 * 1000;
  return res.json({ success: true });
});
router.post('/google-register', limits.auth, requireInvite, authController.completeGoogleRegistration);
router.get('/google-registration-status', limits.auth, (req, res) => {
  const pending = req.session?.pendingGoogle;
  res.set('Cache-Control', 'no-store').json({ ready: Boolean(pending && pending.expiresAt > Date.now()) });
});
router.post('/resend-code', emailDeliveryLimit, limits.auth, validateEmailRequest, authController.resendCode);
router.post('/request-recovery', emailDeliveryLimit, limits.auth, validateEmailRequest, authController.requestRecovery);
router.post('/confirm-recovery', limits.auth, validateConfirmation, authController.confirmRecovery);

// Login Tradicional: Trava agressiva por e-mail/IP contra ataques de dicionário
router.post('/login', limits.auth, validateLogin, authController.login);

// Refresh Token: Troca o Refresh Token (via HttpOnly Cookie) por um novo Access Token ativo
router.post('/refresh-token', refreshRateLimit, authController.refreshToken);

// Logout: Revogação imediata de credenciais de cookies do cliente
router.post('/logout', authController.logout);

// ============================================================
// ENDPOINTS DE AUTENTICAÇÃO FEDERADA (GOOGLE OAUTH)
// ============================================================

// Redirecionamento Inicial: Envia o usuário para a tela oficial de login do Google
router.get('/google', authController.googleAuth);

// Callback de Retorno: Endpoint seguro que o Google chama após o usuário dar permissão
router.get('/google/callback', authController.googleCallback);

module.exports = router;
