// ============================================================
// BOLHA - REDE SOCIAL EFÊMERA
// Arquivo: middlewares/socketAuthMiddleware.js
// Propósito: Autenticação de handshake do Socket.IO via JWT.
//            Garante que SOMENTE usuários autenticados abrem
//            WebSocket e que salas privadas são derivadas do
//            token validado, nunca de ID arbitrário do cliente.
// ============================================================

const jwt = require('jsonwebtoken');
const cookie = require('cookie');
const User = require('../models/User');
const logger = require('../utils/logger');
const { activeSession } = require('../utils/accountSecurity');

// Segue a mesma política de fallbacks do authMiddleware (testes usam fallback seguro)
const JWT_SECRET = process.env.JWT_SECRET || (process.env.NODE_ENV === 'test' ? 'test-secret-key' : null);
if (!JWT_SECRET) {
  throw new Error('JWT_SECRET nao esta definido nas variaveis de ambiente.');
}

/**
 * Middleware de autenticação do Socket.IO.
 *
 * Fluxo:
 * 1. Extrai o JWT de `socket.handshake.auth.token` (enviado pelo cliente no `auth` do connect)
 *    ou, como fallback, do cookie httpOnly `token` (enviado automaticamente com withCredentials).
 * 2. Verifica a assinatura e expiração com JWT_SECRET.
 * 3. Recusa tokens de refresh (não autenticam canais de tempo real).
 * 4. Carrega o usuário no banco e anexa `socket.userId` e `socket.user`.
 *
 * Qualquer falha encerra a conexão com next(err) — o cliente não consegue conectar.
 *
 * @param {Object} socket - Instância do Socket.IO
 * @param {Function} next - Callback do middleware do Socket.IO
 */
const socketAuthMiddleware = async (socket, next) => {
  try {
    let token = null;

    // Prioridade 1: token enviado explicitamente no handshake auth (clientes que não usam cookie)
    if (socket.handshake.auth && socket.handshake.auth.token) {
      token = socket.handshake.auth.token;
    }
    // Prioridade 2: cookie httpOnly 'token' (frontend conecta com withCredentials: true)
    else if (socket.handshake.headers.cookie) {
      const cookies = cookie.parse(socket.handshake.headers.cookie);
      if (cookies.token) token = cookies.token;
    }

    if (!token) {
      const err = new Error('Acesso negado. Token de autenticação não fornecido.');
      err.code = 'SOCKET_AUTH_MISSING_TOKEN';
      logger.warn('[SocketAuth] Conexão WebSocket rejeitada: token não fornecido', { socketId: socket.id });
      return next(err);
    }

    let decoded;
    try {
      decoded = jwt.verify(token, JWT_SECRET);
    } catch (jwtErr) {
      const err = new Error('Token inválido ou expirado.');
      err.code = 'SOCKET_AUTH_INVALID_TOKEN';
      logger.warn('[SocketAuth] Conexão WebSocket rejeitada: token inválido/expirado', {
        socketId: socket.id,
        reason: jwtErr.name,
      });
      return next(err);
    }

    if (decoded.type === 'refresh') {
      const err = new Error('Refresh token não pode autenticar canais WebSocket.');
      err.code = 'SOCKET_AUTH_REFRESH_TOKEN';
      return next(err);
    }

    const user = await User.findById(decoded.id)
      .select('_id username role email authProvider googleId emailVerifiedAt authVersion');

    if (!(await activeSession(user, decoded))) {
      const err = new Error('Sessão inválida. Usuário não encontrado.');
      err.code = 'SOCKET_AUTH_USER_NOT_FOUND';
      logger.warn('[SocketAuth] Conexão WebSocket rejeitada: usuário não encontrado', {
        socketId: socket.id,
        userId: decoded.id,
      });
      return next(err);
    }

    socket.userId = user._id.toString();
    socket.user = user;
    socket.authSessionId = decoded.sid;
    socket.use(async (_packet, nextPacket) => {
      try {
        const current = await User.findById(decoded.id)
          .select('_id authProvider googleId emailVerifiedAt authVersion').lean();
        if (!(await activeSession(current, decoded)) || decoded.exp * 1000 <= Date.now()) {
          socket.disconnect(true);
          return nextPacket(new Error('Sessão encerrada.'));
        }
        return nextPacket();
      } catch {
        socket.disconnect(true);
        return nextPacket(new Error('Sessão inválida.'));
      }
    });

    logger.debug('[SocketAuth] Autenticação WebSocket OK', {
      socketId: socket.id,
      userId: socket.userId,
    });

    return next();
  } catch (error) {
    logger.error('[SocketAuth] Erro inesperado no middleware de autenticação:', {
      socketId: socket.id,
      error: error.message,
    });
    return next(error);
  }
};

module.exports = {
  socketAuthMiddleware,
  JWT_SECRET,
};
