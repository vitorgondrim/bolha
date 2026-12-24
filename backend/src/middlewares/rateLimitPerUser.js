// ============================================================
// BOLHA - REDE SOCIAL EFÊMERA
// Arquivo: middlewares/rateLimiter.js
// Propósito: Proteção Distribuída contra Flood e Abuso de API (Sênior)
// ============================================================

const rateLimit = require('express-rate-limit');
const MongoStore = require('rate-limit-mongo');
const mongoose = require('mongoose');
const logger = require('../utils/logger');

const callbackify = (callback, operation) => {
  Promise.resolve()
    .then(operation)
    .then((result) => callback(null, result), callback);
};

const createCollectionAdapter = (collectionName) => {
  const getCollection = () => {
    const database = mongoose.connection.db;
    if (!database) {
      throw new Error('MongoDB ainda nao esta conectado para o rate limiter.');
    }
    return database.collection(collectionName);
  };

  // rate-limit-mongo v2 expects callbacks; adapt the shared modern MongoDB driver collection.
  return {
    createIndex: (keys, options, callback) =>
      callbackify(callback, () => getCollection().createIndex(keys, options)),
    findOneAndUpdate: (filter, update, options, callback) =>
      callbackify(callback, () => getCollection().findOneAndUpdate(filter, update, {
        ...options,
        includeResultMetadata: true,
      })),
    deleteOne: (filter, callback) =>
      callbackify(callback, () => getCollection().deleteOne(filter)),
  };
};

const createMongoStore = ({ collectionName, expireTimeMs }) => new MongoStore({
  collectionName,
  collection: createCollectionAdapter(collectionName),
  expireTimeMs,
  errorHandler: (err) => logger.error('Falha no Store do Rate Limiter:', { error: err.message }),
});

/**
 * Fábrica Sênior de Rate Limiters baseados em Estado Centralizado (MongoDB).
 * Garante consistência de limites mesmo operando com múltiplas instâncias da API.
 * * @param {Object} options
 * @param {number} options.windowMs - Janela de tempo de monitoramento
 * @param {number} options.max - Limite máximo de requisições dentro da janela
 * @param {string} options.message - Resposta customizada ao estourar o limite
 */
const createUserRateLimiter = (options = {}) => {
  const {
    windowMs = 60 * 1000,
    max = 30,
    message = 'Sua taxa de cliques está muito alta. Respire fundo e aguarde um momento.'
  } = options;

  return rateLimit({
    windowMs,
    max,
    standardHeaders: true, // Retorna os headers 'RateLimit-Limit' e 'RateLimit-Remaining'
    legacyHeaders: false,  // Desativa os headers antigos 'X-RateLimit-*'
    message: { status: 429, message },
    
    // Armazenamento centralizado na conexão MongoDB já inicializada pela aplicação.
    store: createMongoStore({ collectionName: 'rate_limits', expireTimeMs: windowMs }),

    // Identificador Inteligente: Identifica o ator da requisição
    keyGenerator: (req) => {
      // Prioriza ID do usuário logado (imune a trocas de rede). Fallback seguro para IP.
      return req.user?._id?.toString() || req.ip;
    },

    // Sênior: Deixa ativo o validador para avisar o desenvolvedor se o "trust proxy" foi esquecido no server.js
    validate: { xForwardedForHeader: true },
  });
};

// ============================================================
// COMPOSIÇÃO DE POLÍTICAS DE USO POR CRITICIDADE
// ============================================================
const limits = {
  // Criação de bolha: 10/min. Evita scripts postando milhares de bolhas fantasmas.
  bubbleCreation: createUserRateLimiter({ 
    windowMs: 60 * 1000, 
    max: 10,
    message: 'Você está soprando bolhas novas rápido demais! Aguarde um minuto.'
  }),
  
  // Sopro: 15/min. Permite engajamento em rajadas curtas.
  sopro: createUserRateLimiter({ windowMs: 60 * 1000, max: 15 }),
  
  // Like: 30/min. Interação rápida de UI.
  like: createUserRateLimiter({ windowMs: 60 * 1000, max: 30 }),

  // Pop: 20/min. Interação direta para estourar bolhas.
  pop: createUserRateLimiter({ windowMs: 60 * 1000, max: 20 }),
  
  // Comentário: 20/min. Previne injeção de spam em conversas.
  comment: createUserRateLimiter({ windowMs: 60 * 1000, max: 20 }),
  
  // Follow: 20/min. Bloqueia bots de "follow/unfollow" em massa.
  follow: createUserRateLimiter({ windowMs: 60 * 1000, max: 20 }),

  // Report: limita denúncias repetidas sem impedir que usuários relatem abusos reais.
  report: createUserRateLimiter({
    windowMs: 60 * 60 * 1000,
    max: 10,
    message: 'Você enviou muitas denúncias. Aguarde um pouco antes de tentar novamente.',
  }),

  directMessage: createUserRateLimiter({
    windowMs: 60 * 1000,
    max: 30,
    message: 'Você enviou mensagens rápido demais. Aguarde um pouco.',
  }),

  directMessageSearch: createUserRateLimiter({
    windowMs: 60 * 1000,
    max: 120,
    message: 'Muitas atualizações de mensagens. Aguarde um pouco.',
  }),

  directMessageReport: createUserRateLimiter({
    windowMs: 60 * 60 * 1000,
    max: 10,
    message: 'Você enviou muitas denúncias. Aguarde um pouco antes de tentar novamente.',
  }),
  
  // Autenticação: Ataques de força bruta são barrados agressivamente aqui.
  // 5 tentativas erradas bloqueiam o par IP/Identificador por 15 minutos.
  auth: rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 5, 
    standardHeaders: true,
    legacyHeaders: false,
    message: { status: 429, message: 'Muitas tentativas de login malsucedidas. Bloqueado por segurança por 15 minutos.' },
    skipSuccessfulRequests: true, // Se o usuário acertar a senha, ele não gasta esse limite.
    store: createMongoStore({
      collectionName: 'auth_rate_limits',
      expireTimeMs: 15 * 60 * 1000,
    }),
    keyGenerator: (req) => {
      const identifier = req.body.email?.trim().toLowerCase();
      const normalizedIdentifier = identifier?.includes('@') ? identifier : identifier?.replace(/^@/, '');
      return normalizedIdentifier || req.ip;
    }, // Mantém o mesmo limite para login por e-mail, @usuário ou usuário sem @.
    validate: { xForwardedForHeader: true },
  })
};

module.exports = { createMongoStore, createUserRateLimiter, limits };
