// ============================================================
// BOLHA - REDE SOCIAL EFÊMERA
// Arquivo: server.js
// Propósito: Ponto de entrada, orquestração e segurança da aplicação (Sênior)
// Versão: Com Diagnostic Bootstrap Wrapper (SRE Layer) + Checkpoints
// ============================================================

// ============================================================
// [CHECKPOINT 1] — Diagnostic Bootstrap Wrapper
// Deve ser o PRIMEIRO require para interceptar erros ANTES
// de qualquer outro módulo ser carregado.
// ============================================================
require('./bootstrap');

const path = require('path');
const dotenv = require('dotenv');

// Força o carregamento do arquivo .env que está na raiz (um nível acima de src)
if (process.env.NODE_ENV !== 'test') dotenv.config({ path: path.resolve(__dirname, '../.env') });

// ============================================================
// [CHECKPOINT 3] — Logger
// ============================================================
process.stdout.write('[CHECKPOINT] Carregando modulo de logger (Winston)...\n');
const logger = require('./utils/logger');
const { httpLoggerMiddleware } = require('./utils/logger');
process.stdout.write('[CHECKPOINT] Logger carregado com sucesso.\n');

logger.info('[CHECKPOINT] Variaveis de ambiente carregadas com sucesso.');

// ============================================================
// [CHECKPOINT 4] — Dependências externas
// ============================================================
process.stdout.write('[CHECKPOINT] Carregando modulos do Express e dependencias...\n');
const express = require('express');
const http = require('http');
const mongoose = require('mongoose');
const cors = require('cors');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const session = require('express-session');
const rateLimit = require('express-rate-limit');
const { Server } = require('socket.io');

process.stdout.write('[CHECKPOINT] Modulos carregados com sucesso.\n');

// Importação do Middleware de Erro Centralizado (Sênior)
process.stdout.write('[CHECKPOINT] Carregando middlewares e rotas...\n');
const errorHandler = require('./middlewares/errorMiddleware');
const { socketAuthMiddleware } = require('./middlewares/socketAuthMiddleware');
const { createCsrfOriginGuard } = require('./middlewares/csrfOriginGuard');

// Jobs e Monitoramento do Ciclo de Vida das Bolhas
const { startVitalityWatcher } = require('./jobs/checkVitality');
const { joinBubbleRoom, leaveBubbleRoom } = require('./utils/socketBubbleRoom');
const cron = require('node-cron');
const { cleanupOrphanFiles } = require('./jobs/cleanupOrphanUploads');
const { expireDirectMessages } = require('./jobs/expireDirectMessages');

// Importação de Rotas do Ecossistema
const authRoutes = require('./routes/authRoutes');
const bubbleRoutes = require('./routes/bubbleRoutes');
const userRoutes = require('./routes/userRoutes');
const notificationRoutes = require('./routes/notificationRoutes');
const uploadRoutes = require('./routes/uploadRoutes');
const moderationRoutes = require('./routes/moderationRoutes');
const verificationRoutes = require('./routes/verificationRoutes');
const walletRoutes = require('./routes/walletRoutes');
const directMessageRoutes = require('./routes/directMessageRoutes');
process.stdout.write('[CHECKPOINT] Middlewares e rotas carregados com sucesso.\n');

// Inicialização do Express e do Servidor HTTP acoplado
const app = express();
const server = http.createServer(app);
app.set('trust proxy', 1);

// ============================================================
// CONFIGURAÇÃO CENTRALIZADA DE CORS (Blindagem de Origem)
// ============================================================
const allowedOrigins = new Set([
  process.env.FRONTEND_URL, // URL de produção (Ex: Vercel, Netlify)
  'http://localhost:5173',
  'http://localhost:5174',
  'http://127.0.0.1:5173',
  'http://127.0.0.1:5174',
  'https://bolha-frontend.vercel.app',
  'https://bolha-frontend.vercel.app/',
  'https://bolha-omega.vercel.app',
  'https://bolha-omega.vercel.app/'
]);

const corsOptions = {
  origin: function (origin, callback) {
    // Requisições sem Origin (navegação OAuth, curl ou server-to-server) passam por CORS;
    // CORS não autentica essas chamadas — as rotas devem aplicar suas próprias proteções.
    if (!origin) {
      return callback(null, true);
    }
    
    if (allowedOrigins.has(origin)) {
      return callback(null, true);
    }
    
    logger.warn(`CORS bloqueou origem nao autorizada: ${origin}`);
    return callback(new Error('Origem bloqueada pelas diretrizes de segurança do CORS'));
  },
  credentials: true,
  exposedHeaders: ['set-cookie']
};

// ============================================================
// MIDDLEWARES GLOBAIS DE SEGURANÇA E PARSING
// ============================================================
app.use(helmet({
  crossOriginResourcePolicy: { policy: "cross-origin" },
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      imgSrc: ["'self'", "data:", "blob:", "https://i.imgur.com", "https://media.giphy.com", "https://*.giphy.com", "https://*.googleusercontent.com", "https://res.cloudinary.com"],
      mediaSrc: ["'self'", "data:", "blob:"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      fontSrc: ["'self'"],
      scriptSrc: ["'self'"],
      connectSrc: ["'self'", "ws:", "wss:", "https://oauth2.googleapis.com", "https://accounts.google.com"],
      frameSrc: ["'none'"],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      formAction: ["'self'", "https://accounts.google.com"],
    }
  },
}));
app.use(cookieParser());
app.use(createCsrfOriginGuard(allowedOrigins));
app.use(cors(corsOptions));
// Sessão server-side usada para vincular o parâmetro state do OAuth ao navegador
// que iniciou a autorização, prevenindo login CSRF via Google OAuth.
app.use(session({
  name: 'bolha.sid',
  secret: process.env.SESSION_SECRET || process.env.JWT_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: 15 * 60 * 1000, // 15 min: tempo suficiente para completar o fluxo OAuth
  },
}));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Middleware de logging HTTP — registra cada requisição com status, duração e metadados
app.use(httpLoggerMiddleware);

// Rate Limiting Global: Proteção contra ataques de negação de serviço (DoS)
const globalRateLimitMax = process.env.E2E_TEST_MODE === 'true' ? 5000 : 200;
const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // Janela de 15 minutos
  max: globalRateLimitMax, // Preserva o limite de produção; evita false positives nos cenários E2E.
  message: { success: false, message: 'Muitas requisições vindas deste IP. Tente novamente em 15 minutos.' },
  standardHeaders: true,
  legacyHeaders: false,
  // Exclui rotas de autenticação do Google do rate limiter global
  skip: (req) => req.path.startsWith('/auth/google'),
});
app.use('/api/', globalLimiter);

// ============================================================
// INICIALIZAÇÃO DO SOCKET.IO (Real-Time Gateway)
// ============================================================
const io = new Server(server, {
  cors: corsOptions, // Sênior: Compartilha estritamente os mesmos privilégios do CORS HTTP
  methods: ["GET", "POST", "PATCH", "DELETE"]
});

// ============================================================
// AUTH DO WEBSOCKET: handshake exige JWT válido.
// Sem token válido a conexão é recusada antes de qualquer evento ser processado.
// ============================================================
io.use(socketAuthMiddleware);

// Middleware Injetor: Disponibiliza a instância do Socket dentro de todos os controladores
app.use((req, res, next) => {
  req.io = io;
  next();
});

// Entrega de Arquivos Estáticos Seguros (Pasta de uploads)
app.use('/uploads', express.static('uploads'));

// ============================================================
// DECLARAÇÃO DO PROTOCOLO DE ROTAS
// ============================================================
app.use('/api/auth', authRoutes);
app.use('/api/bubbles', bubbleRoutes);
app.use('/api/users', userRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/upload', uploadRoutes);
app.use('/api/moderation', moderationRoutes);
app.use('/api/verification', verificationRoutes);
app.use('/api/wallet', walletRoutes);
app.use('/api/messages', directMessageRoutes);

// Redirecionamentos estratégicos de compatibilidade para fluxos OAuth
app.get('/auth/google', (req, res) => res.redirect('/api/auth/google'));
app.get('/auth/google/callback', (req, res) => res.redirect('/api/auth/google/callback'));

// Health Check Endpoint (Vital para serviços com auto-healing em nuvem)
app.get('/health', (req, res) => {
  const databaseConnected = mongoose.connection.readyState === 1;
  res.status(databaseConnected ? 200 : 503).json({
    status: databaseConnected ? 'OK' : 'DEGRADED',
    database: databaseConnected ? 'CONNECTED' : 'DISCONNECTED',
    timestamp: new Date().toISOString(),
    uptime: process.uptime()
  });
});

// ============================================================
// WEBSOCKETS: ESCUTA E GERENCIAMENTO DE CANAIS REAL-TIME
// ============================================================
io.on('connection', (socket) => {
  // socket.userId é definido pelo socketAuthMiddleware (handshake autenticado).
  // Conexões sem token válido nunca chegam aqui.
  logger.info(`Conexao WebSocket autenticada: ${socket.id} (usuario: ${socket.userId})`);

  // Sala privada derivada EXCLUSIVAMENTE do usuário autenticado.
  // Nunca aceita userId arbitrário do cliente — anti-inscrição em sala alheia.
  socket.join(`user_${socket.userId}`);
  logger.debug(`Canal privado de notificacoes ativado para Usuario ID: ${socket.userId}`);

  // Conecta o usuário à sala isolada da bolha em que ele está navegando (usuário já autenticado)
  socket.on('join_bubble', (bubbleId) => {
    if (!joinBubbleRoom(socket, bubbleId)) return;
    logger.debug(`Canal de escuta ativado para Bolha ID: ${bubbleId} (usuario: ${socket.userId})`);
  });

  // Remove o usuário da sala da bolha quando navega para outra página
  socket.on('leave_bubble', (bubbleId) => {
    if (!leaveBubbleRoom(socket, bubbleId)) return;
    logger.debug(`Canal de escuta removido para Bolha ID: ${bubbleId} (usuario: ${socket.userId})`);
  });

  // Mantido por compatibilidade com o frontend: a sala é sempre a do usuário autenticado.
  // Qualquer userId enviado pelo cliente é ignorado — não há aceitação de ID arbitrário.
  socket.on('join_user_canvas', () => {
    socket.join(`user_${socket.userId}`);
    logger.debug(`Canal de notificacoes re-validado para Usuario ID: ${socket.userId}`);
  });

  socket.on('disconnect', () => {
    logger.info(`Conexao WebSocket encerrada: ${socket.id} (usuario: ${socket.userId})`);
  });
});

// ============================================================
// MIDDLEWARE DE ERROS CENTRALIZADO (Padrão Sênior)
// Deve ser declarado estritamente DEPOIS de todas as rotas
// ============================================================
app.use(errorHandler);

// ============================================================
// INICIALIZAÇÃO DO SERVIDOR E ORQUESTRAÇÃO DE BANCO
// ============================================================
const PORT = process.env.PORT || 5000;
// O ambiente local isolado usa apenas loopback. O padrão do servidor permanece igual.
const LOCAL_TEST_HOST = process.env.NODE_ENV === 'test' && process.env.BOLHA_LOCAL_E2E === '1'
  ? '127.0.0.1' : undefined;
let expiryWatchers;
let reconnectInterval;
let cleanupCronTask;
let directMessageCleanupTask;
let reconnectInProgress = false;
let shuttingDown = false;

const startBackgroundServices = () => {
  if (!expiryWatchers) {
    expiryWatchers = startVitalityWatcher(io);
    logger.info('[WORKER] Monitor de vitalidade (Mente Coletiva) iniciado!');
  }

  if (!cleanupCronTask) {
    cleanupCronTask = cron.schedule('0 3 * * *', async () => {
      logger.info('[CRON] Iniciando limpeza de uploads orfaos...');
      await cleanupOrphanFiles();
    });
    logger.info('[CRON] Agendador de limpeza de uploads configurado (diario, 03:00).');
  }

  if (!directMessageCleanupTask) {
    directMessageCleanupTask = cron.schedule('* * * * *', async () => {
      try {
        await expireDirectMessages();
      } catch (error) {
        logger.warn('Falha ao limpar mensagens diretas expiradas.', { category: 'direct_message_cleanup' });
      }
    });
    logger.info('[CRON] Limpeza de mensagens diretas expiradas configurada (a cada minuto).');
  }
};

// ============================================================
// [CHECKPOINT 5] — Iniciando conexões de infraestrutura
// ============================================================
process.stdout.write('[CHECKPOINT] Iniciando conexoes com servicos de infraestrutura...\n');
logger.info('[CHECKPOINT] Iniciando conexoes com servicos de infraestrutura...');

// ============================================================
// [CHECKPOINT 6] — Conexão MongoDB com Retry (SRE Pattern)
// ============================================================
const MAX_RETRIES = 5;
const RETRY_INTERVAL_MS = 5000; // 5 segundos

/**
 * Tenta conectar ao MongoDB com até MAX_RETRIES tentativas.
 * Loga detalhes completos do erro a cada falha para diagnóstico.
 */
async function connectWithRetry(attempt = 1) {
  const uri = process.env.MONGO_URI;

  process.stdout.write(`[CHECKPOINT] Tentativa ${attempt}/${MAX_RETRIES} de conexao MongoDB...\n`);
  logger.info(`[CHECKPOINT] Tentativa ${attempt}/${MAX_RETRIES} de conexao MongoDB...`);

  try {
    await mongoose.connect(uri);
    return true; // Conexão bem-sucedida
  } catch (err) {
    // Log detalhado do erro real do Mongoose/MongoDB
    const errorDetails = {
      name: err.name || 'Unknown',
      code: err.code || 'N/A',
      codeName: err.codeName || 'N/A',
    };

    // Log no stderr (sempre visível no Render)
    process.stderr.write(`\n---[CONNECTION ERROR] Tentativa ${attempt}/${MAX_RETRIES}---\n`);
    process.stderr.write(`Nome: ${errorDetails.name}\n`);
    process.stderr.write(`Código: ${errorDetails.code} (${errorDetails.codeName})\n`);
    process.stderr.write('---[CONNECTION ERROR END]---\n\n');

    // Tenta logar via Winston também
    try {
      logger.error(`[DB] Falha na tentativa ${attempt}/${MAX_RETRIES} de conexao MongoDB`, errorDetails);
    } catch (logErr) {
      process.stderr.write(`[CHECKPOINT] Logger Winston tambem falhou: ${logErr.message}\n`);
    }

    if (attempt < MAX_RETRIES) {
      process.stdout.write(`[CHECKPOINT] Nova tentativa em ${RETRY_INTERVAL_MS / 1000}s...\n`);
      // Aguarda o intervalo e tenta novamente
      await new Promise(resolve => setTimeout(resolve, RETRY_INTERVAL_MS));
      return connectWithRetry(attempt + 1);
    }

    return false; // Esgotou todas as tentativas
  }
}

// Sênior: Conecta ao MongoDB Atlas com retry. O servidor HTTP só abre as portas
// para o público externo depois que a conexão com o banco de dados estiver validada.
(async () => {
  const connected = await connectWithRetry();

  if (!connected) {
    // ============================================================
    // [CHECKPOINT 10] — Falha na conexão MongoDB após todas as tentativas
    // ============================================================
    process.stderr.write('\n========================================\n');
    process.stderr.write('[CHECKPOINT::FATAL] Todas as tentativas de conexao MongoDB esgotaram.\n');
    process.stderr.write(`[CHECKPOINT] Maximo de ${MAX_RETRIES} tentativas com intervalo de ${RETRY_INTERVAL_MS / 1000}s.\n`);
    process.stderr.write('[CHECKPOINT] Verifique se a MONGO_URI esta correta, se a rede permite acesso\n');
    process.stderr.write('[CHECKPOINT] (whitelist de IPs no Atlas) e se as credenciais sao validas.\n');
    process.stderr.write('========================================\n');

    try {
      logger.error(`[FATAL] Todas as ${MAX_RETRIES} tentativas de conexao MongoDB falharam. Mantendo aplicacao viva para debug.`);
    } catch (logErr) {
      process.stderr.write(`[CHECKPOINT] Logger Winston tambem falhou: ${logErr.message}\n`);
    }

    // Inicia o servidor HTTP mesmo sem banco para o health check responder
    // e permitir debug do problema via logs
    process.stdout.write(`[CHECKPOINT] Iniciando servidor na porta ${PORT} em modo degraded (sem DB)...\n`);
    logger.warn(`[SERVER] Iniciando em modo degraded (sem conexao MongoDB) na porta ${PORT}`);

    server.listen(PORT, LOCAL_TEST_HOST, () => {
      process.stdout.write(`[CHECKPOINT] Servidor iniciado em modo degraded na porta ${PORT}.\n`);
      logger.warn(`[SERVER] Bolha online em modo degraded na porta ${PORT} (sem DB)`);
    });

    server.on('error', (listenErr) => {
      process.stderr.write(`[CHECKPOINT::FATAL] Erro ao iniciar servidor HTTP: ${listenErr.message}\n`);
      process.stderr.write(`[CHECKPOINT::FATAL] Stack: ${listenErr.stack}\n`);
      logger.error(`[FATAL] Erro ao iniciar servidor HTTP: ${listenErr.message}`, { stack: listenErr.stack });
      process.exit(1);
    });

    // Tenta reconexão periódica a cada 30s
    reconnectInterval = setInterval(async () => {
      if (reconnectInProgress || shuttingDown) return;
      reconnectInProgress = true;
      process.stdout.write('[CHECKPOINT] Tentando reconexao ao MongoDB (periodica)...\n');
      try {
        await mongoose.connect(process.env.MONGO_URI);
        if (shuttingDown) return;
        startBackgroundServices();
        clearInterval(reconnectInterval);
        reconnectInterval = undefined;
        process.stdout.write('[CHECKPOINT] Reconexao MongoDB bem-sucedida; servicos de fundo iniciados.\n');
        logger.info('[INFRA] MongoDB reconectado com sucesso apos modo degraded.');
      } catch (reconnectErr) {
        process.stderr.write(`[CHECKPOINT] Reconexao periodica falhou: ${reconnectErr.message}\n`);
      } finally {
        reconnectInProgress = false;
      }
    }, 30000);

    return;
  }

  // ============================================================
  // [CHECKPOINT 7] — MongoDB conectado com sucesso
  // ============================================================
  process.stdout.write('[CHECKPOINT] Conexao Mongoose OK! MongoDB conectado.\n');
  logger.info('[INFRA] MongoDB Atlas conectado com sucesso!');
  
  // Start one time on normal startup; the degraded reconnect path calls this as well.
  startBackgroundServices();

  // ============================================================
  // [CHECKPOINT 8] — Iniciando servidor HTTP
  // ============================================================
  process.stdout.write(`[CHECKPOINT] Iniciando servidor na porta ${PORT}...\n`);
  logger.info(`[CHECKPOINT] Iniciando servidor HTTP na porta ${PORT}...`);

  // Sabe do banco? Agora sim abrimos o servidor para escutar tráfego da rede
  server.listen(PORT, LOCAL_TEST_HOST, () => {
    // ============================================================
    // [CHECKPOINT 9] — Servidor iniciado com sucesso
    // ============================================================
    process.stdout.write(`[CHECKPOINT] Servidor iniciado com sucesso na porta ${PORT}.\n`);
    logger.info(`[SERVER] Bolha online na porta ${PORT}`);
  });

  // Tratamento de erro no listen (ex: porta ocupada)
  server.on('error', (listenErr) => {
    process.stderr.write(`[CHECKPOINT::FATAL] Erro ao iniciar servidor HTTP: ${listenErr.message}\n`);
    process.stderr.write(`[CHECKPOINT::FATAL] Stack: ${listenErr.stack}\n`);
    logger.error(`[FATAL] Erro ao iniciar servidor HTTP: ${listenErr.message}`, { stack: listenErr.stack });
    process.exit(1);
  });
})();

// ============================================================
// SISTEMA DE RESILIÊNCIA E GRACEFUL SHUTDOWN (Desligamento Limpo)
// ============================================================

// Captura exceções assíncronas que falharam fora das rotas comuns (Previne quebras silenciosas)
process.on('unhandledRejection', (reason) => {
  process.stderr.write(`[SERVER::unhandledRejection] Rejeicao assincrona nao tratada: ${reason instanceof Error ? reason.message : String(reason)}\n`);
  logger.error('Rejeicao assincrona nao tratada capturada na raiz:', { reason: String(reason) });
});

const handleGracefulShutdown = (signal) => {
  shuttingDown = true;
  logger.info(`Sinal de encerramento [${signal}] recebido. Desligando com seguranca...`);

  if (reconnectInterval) {
    clearInterval(reconnectInterval);
    reconnectInterval = undefined;
  }
  if (cleanupCronTask) {
    cleanupCronTask.stop();
    cleanupCronTask = undefined;
  }
  if (directMessageCleanupTask) {
    directMessageCleanupTask.stop();
    directMessageCleanupTask = undefined;
  }
  
  // Limpa os processos cíclicos em background do monitor para liberar memória
  if (expiryWatchers) {
    if (expiryWatchers.interval) clearInterval(expiryWatchers.interval);
  }

  // Fecha as portas do servidor HTTP para novas conexões recebidas
  server.close(async () => {
    logger.info('[SERVER] Servidor HTTP encerrado.');
    try {
      await mongoose.connection.close();
      logger.info('[INFRA] Conexao com MongoDB encerrada de forma limpa.');
      process.exit(0);
    } catch (err) {
      logger.error('Falha ao encerrar conexao com MongoDB durante o shutdown:', { error: err.message });
      process.exit(1);
    }
  });
};

// Vincula os escutadores de encerramento do sistema operacional
process.on('SIGTERM', () => handleGracefulShutdown('SIGTERM'));
process.on('SIGINT', () => handleGracefulShutdown('SIGINT'));
