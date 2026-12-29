const crypto = require('crypto');

// O código é compartilhado fora do app apenas com os convidados.
function validInvite(value) {
  const expected = process.env.BOLHA_INVITE_CODE;
  if (!expected || expected.length < 16 || typeof value !== 'string' || value.length > 256) return false;
  const hash = text => crypto.createHash('sha256').update(text).digest();
  return crypto.timingSafeEqual(hash(value.trim()), hash(expected));
}

// A abertura sem convite é exclusiva do ambiente local isolado.
function inviteRequired() {
  return !(process.env.NODE_ENV === 'test' && process.env.BOLHA_LOCAL_E2E === '1'
    && process.env.BOLHA_INVITE_REQUIRED === 'false');
}

const requireInvite = (req, res, next) => !inviteRequired() || validInvite(req.body?.inviteCode) ? next()
  : res.status(403).json({ message: 'Informe um convite válido para criar uma conta.' });

module.exports = { validInvite, requireInvite, inviteRequired };
