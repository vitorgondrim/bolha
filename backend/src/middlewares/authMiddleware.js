// ============================================================
// BOLHA - REDE SOCIAL EFÊMERA
// Arquivo: middlewares/authMiddleware.js
// Propósito: Interceptação e Validação de Sessões em Alta Performance (Sênior)
// ============================================================

const jwt = require('jsonwebtoken');
const User = require('../models/User');
const logger = require('../utils/logger');
const { activeSession } = require('../utils/accountSecurity');

// Sênior: Validação na inicialização com chaves ISOLADAS.
// Em produção, JWT_SECRET e JWT_REFRESH_SECRET são obrigatórios.
// Em test, usamos fallback seguro para não quebrar a suíte de testes.
const JWT_SECRET = process.env.JWT_SECRET || (process.env.NODE_ENV === 'test' ? 'test-secret-key' : null);
if (!JWT_SECRET) {
  throw new Error('JWT_SECRET nao esta definido nas variaveis de ambiente.');
}

// [SEGURANÇA] JWT_REFRESH_SECRET DEVE ser diferente de JWT_SECRET para
// mitigar escalada de privilégios se um dos tokens vazar.
const JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || (process.env.NODE_ENV === 'test' ? 'test-refresh-secret-key' : null);
if (!JWT_REFRESH_SECRET) {
  throw new Error('JWT_REFRESH_SECRET nao esta definido. Use uma chave DIFERENTE de JWT_SECRET para isolamento de tokens.');
}
if (JWT_REFRESH_SECRET === JWT_SECRET) {
  logger.warn('ALERTA DE SEGURANCA: JWT_REFRESH_SECRET e igual a JWT_SECRET. Isso anula o isolamento de chaves!');
}

/**
 * Função Auxiliar Interna para extração de Token (DRY)
 */
const extractToken = (req) => {
  // Prioridade 1: Cookie httpOnly
  if (req.cookies?.token) {
    return req.cookies.token;
  }
  // Prioridade 2: Bearer Header
  if (req.headers.authorization?.startsWith('Bearer ')) {
    return req.headers.authorization.split(' ')[1];
  }
  return null;
};

// ============================================================
// 1. PROTECT (Autenticação Obrigatória)
// ============================================================
const protect = async (req, res, next) => {
  try {
    const token = extractToken(req);

    if (!token) {
      return res.status(401).json({ message: 'Acesso negado. Token não fornecido.' });
    }

    // Verifica a assinatura do token
    const decoded = jwt.verify(token, JWT_SECRET);
    if (decoded.type === 'refresh') {
      return res.status(401).json({ message: 'Refresh token não pode autenticar esta rota.' });
    }

    // Campos da sessão e dos contadores usados nas interações protegidas.
    req.user = await User.findById(decoded.id)
      .select('_id username role email authProvider googleId emailVerifiedAt authVersion totalSoprosGiven maxBubbleLifeMinutes dailySoprosUsed lastSoproReset verifiedTypes purchasedVerificationExpiresAt directMessageNoticeAcceptedAt');

    if (!(await activeSession(req.user, decoded))) {
      return res.status(401).json({ message: 'Sessão inválida. Usuário não encontrado.' });
    }

    return next();
  } catch (error) {
    logger.warn('Falha na validacao do token:', { error: error.message });

    if (error.name === 'TokenExpiredError') {
      return res.status(401).json({ message: 'Sessão expirada. Por favor, reautentique.' });
    }
    
    if (error.name === 'JsonWebTokenError') {
      return res.status(401).json({ message: 'Token inválido ou corrompido.' });
    }

    return next(error); // Erros desconhecidos vão para o tratador global
  }
};

// ============================================================
// 2. OPTIONAL AUTH (Autenticação Opcional Segura)
// ============================================================
const optionalAuth = async (req, res, next) => {
  const token = extractToken(req);
  if (!token) {
    return next();
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    if (decoded.type === 'refresh') {
      return next();
    }

    req.user = await User.findById(decoded.id)
      .select('_id username role email authProvider googleId emailVerifiedAt authVersion totalSoprosGiven')
      .lean();
    if (!(await activeSession(req.user, decoded))) req.user = undefined;

    return next();
  } catch (error) {
    if (['TokenExpiredError', 'JsonWebTokenError', 'NotBeforeError'].includes(error.name)) {
      return next();
    }
    return next(error);
  }
};

module.exports = { protect, optionalAuth };
