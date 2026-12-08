const requireAdmin = (req, res, next) => {
  if (req.user?.role !== 'admin') {
    return res.status(403).json({ message: 'Acesso restrito à equipe de moderação.' });
  }

  return next();
};

module.exports = { requireAdmin };
