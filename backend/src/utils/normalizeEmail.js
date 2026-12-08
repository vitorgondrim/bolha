const validator = require('validator');

const EMAIL_NORMALIZATION_OPTIONS = { gmail_remove_dots: false };

const normalizeEmail = (email) => {
  if (typeof email !== 'string') {
    return email;
  }

  return validator.normalizeEmail(email.trim(), EMAIL_NORMALIZATION_OPTIONS);
};

module.exports = normalizeEmail;
