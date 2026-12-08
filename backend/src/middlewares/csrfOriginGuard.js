const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

const createCsrfOriginGuard = (allowedOrigins) => (req, res, next) => {
  if (SAFE_METHODS.has(req.method)) return next();

  const origin = req.get('origin');
  if (origin && !allowedOrigins.has(origin)) {
    return res.status(403).json({ message: 'Origem da requisição não autorizada.' });
  }

  const hasCookieAuthentication = Boolean(req.cookies?.token || req.cookies?.refreshToken);
  if (!origin && hasCookieAuthentication) {
    return res.status(403).json({ message: 'A origem é obrigatória para esta requisição.' });
  }

  return next();
};

module.exports = { createCsrfOriginGuard };
