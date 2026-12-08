const mongoose = require('mongoose');

const validateObjectIdParam = (parameter, label) => (req, res, next) => {
  if (!mongoose.isObjectIdOrHexString(req.params?.[parameter])) {
    return res.status(400).json({ message: `${label} inválido.` });
  }

  return next();
};

module.exports = { validateObjectIdParam };
