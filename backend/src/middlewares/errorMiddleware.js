const logger = require('../utils/logger');

const errorHandler = (err, req, res, next) => {
  if (res.headersSent) return next(err);
  const suppliedStatus = err.statusCode || err.status || res.statusCode;
  let status = Number.isInteger(suppliedStatus) && suppliedStatus >= 400 && suppliedStatus <= 599
    ? suppliedStatus : 500;
  let message = 'Ocorreu um erro interno no servidor.';
  if (err.name === 'CastError' || err.name === 'ValidationError') {
    status = 400;
    message = 'Falha na validação dos dados enviados.';
  } else if (err.code === 11000) {
    status = 400;
    message = 'Um dos valores informados já está em uso.';
  } else if (err.name === 'JsonWebTokenError' || err.name === 'TokenExpiredError') {
    status = 401;
    message = 'Sua sessão é inválida ou expirou. Entre novamente.';
  } else if (status < 500 && err.expose === true) {
    message = 'Não foi possível concluir a solicitação.';
  }
  // Exception messages, stacks and values can contain credentials or personal data.
  logger.error('Falha de requisição', {
    requestId: req.requestId, method: req.method, statusCode: status,
    errorName: ['CastError', 'ValidationError', 'JsonWebTokenError', 'TokenExpiredError'].includes(err.name) ? err.name : 'RequestError',
  });
  return res.status(status).json({ success: false, message });
};

module.exports = errorHandler;
