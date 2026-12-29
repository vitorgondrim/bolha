// ============================================================
// BOLHA - REDE SOCIAL EFÊMERA
// Arquivo: utils/logger.js
// Propósito: Logger centralizado com Winston (Console + Arquivo rotativo)
// ============================================================

const winston = require('winston');
const { combine, timestamp, json, printf, errors } = winston.format;
const DailyRotateFile = require('winston-daily-rotate-file');

const sensitiveKey = /^(?:email|password|.*token|authorization|.*cookie|.*secret|credentials|ip|userAgent|userId|socketId|recipient|sender|actor|stack|error|errorMessage|errorStack|content|details|reason|providerId|file)$/i;
const redactText = value => value
  .replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g, '[redacted]')
  .replace(/(?:mongodb(?:\+srv)?|cloudinary):\/\/[^\s]+/gi, '[redacted]')
  .replace(/Bearer\s+[^\s]+/gi, 'Bearer [redacted]')
  .replace(/([?&](?:code|token|state|access_token|refresh_token|key|secret)=)[^&\s]+/gi, '$1[redacted]')
  .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[redacted]');
const redact = (value, seen = new WeakSet()) => {
  if (typeof value === 'string') return redactText(value);
  if (!value || typeof value !== 'object') return value;
  if (seen.has(value)) return '[circular]';
  seen.add(value);
  if (Array.isArray(value)) return value.map(item => redact(item, seen));
  return Object.fromEntries(Object.entries(value).map(([key, item]) =>
    [key, sensitiveKey.test(key) ? '[redacted]' : redact(item, seen)]));
};
const redactFormat = winston.format(info => {
  for (const key of Object.keys(info)) info[key] = sensitiveKey.test(key) ? '[redacted]' : redact(info[key]);
  return info;
});

// Formato customizado para console
const consoleFormat = printf(({ level, message, timestamp, stack, ...metadata }) => {
  const logData = {
    timestamp,
    level,
    message,
    ...(stack && { stack }),
    ...metadata
  };
  return JSON.stringify(logData);
});

// Configuração de transporte de arquivo
const fileTransport = process.env.NODE_ENV === 'test' ? null : new DailyRotateFile({
  filename: 'logs/app-%DATE%.log',
  datePattern: 'YYYY-MM-DD',
  zippedArchive: true,
  maxSize: '20m',
  maxFiles: '30d',
  format: combine(
    timestamp({ format: 'YYYY-MM-DD HH:mm:ss.SSS' }),
    errors({ stack: true }),
    json()
  )
});

// Logger principal
const logger = winston.createLogger({
  format: redactFormat(),
  level: process.env.LOG_LEVEL || 'http',
  levels: {
    error: 0,
    warn: 1,
    info: 2,
    http: 3,
    debug: 4
  },
  transports: [
    new winston.transports.Console({
      format: combine(
        timestamp({ format: 'YYYY-MM-DD HH:mm:ss.SSS' }),
        errors({ stack: true }),
        consoleFormat
      )
    }),
    ...(fileTransport ? [fileTransport] : [])
  ],
  exceptionHandlers: process.env.NODE_ENV === 'test' ? [] : [
    new winston.transports.File({ filename: 'logs/exceptions.log' })
  ],
  rejectionHandlers: process.env.NODE_ENV === 'test' ? [] : [
    new winston.transports.File({ filename: 'logs/rejections.log' })
  ]
});

// Middleware de logging HTTP — registra cada requisição com status, duração e metadados
const httpLoggerMiddleware = (req, res, next) => {
  const start = Date.now();
  
  // Adiciona um ID único de correlação para rastrear requisições
  req.requestId = `req_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;

  res.on('finish', () => {
    const duration = Date.now() - start;
    
    logger.http({
      type: 'HTTP',
      requestId: req.requestId,
      method: req.method,
      // Never record query strings, path parameters, IPs or account identifiers here.
      route: req.route?.path ? `${req.baseUrl || ''}${req.route.path}` : '[unmatched]',
      status: res.statusCode,
      duration: `${duration}ms`
    });
  });

  next();
};

// Função utilitária para logs de auditoria
const auditLog = (type, data) => {
  const logEntry = {
    type: `AUDIT:${type}`,
    ...data,
    timestamp: new Date().toISOString()
  };
  
  logger.info(logEntry);
};

module.exports = logger;
module.exports.httpLoggerMiddleware = httpLoggerMiddleware;
module.exports.auditLog = auditLog;
