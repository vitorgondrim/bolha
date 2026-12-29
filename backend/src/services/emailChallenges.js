const crypto = require('crypto');
const EmailVerification = require('../models/EmailVerification');
const mail = require('./verificationEmail');

const TTL_MS = 10 * 60 * 1000;
const RESEND_MS = 60 * 1000;
const MAX_ATTEMPTS = 5;

function digest(email, purpose, code) {
  if (!process.env.JWT_SECRET) throw new Error('Verification signing key unavailable');
  return crypto.createHmac('sha256', process.env.JWT_SECRET)
    .update(`bolha-email-v1:${purpose}:${email}:${code}`).digest('hex');
}

async function issueChallenge({ email, username, purpose, account }) {
  // A unicidade do e-mail precisa estar pronta antes de aceitar pedidos concorrentes.
  await EmailVerification.init();
  const now = new Date();
  const code = crypto.randomInt(1000000).toString().padStart(6, '0');
  const codeHash = digest(email, purpose, code);
  try {
    await EmailVerification.findOneAndUpdate(
      { email, resendAfter: { $lte: now } },
      { $set: { username, purpose, accountId: account?._id || null,
        accountVersion: account?.authVersion ?? 0, codeHash, attempts: 0,
        expiresAt: new Date(+now + TTL_MS), resendAfter: new Date(+now + RESEND_MS) } },
      { upsert: true, returnDocument: 'after' }
    );
  } catch (error) {
    if (error.code === 11000) {
      const pending = await EmailVerification.findOne({ email }).select('resendAfter').lean();
      return { status: 429, retryAfterMs: Math.max(0, +(pending?.resendAfter || now) - Date.now()),
        message: 'Aguarde antes de pedir outro código.' };
    }
    throw error;
  }
  try {
    await mail.sendVerificationEmail(email, code);
  } catch {
    await EmailVerification.deleteOne({ email, codeHash });
    return { status: 503, message: 'Não foi possível enviar o código agora. Tente novamente mais tarde.' };
  }
  return { status: 202, expiresInMs: Math.max(0, +now + TTL_MS - Date.now()),
    resendInMs: Math.max(0, +now + RESEND_MS - Date.now()),
    message: 'Confira seu e-mail e informe o código de 6 dígitos.' };
}

async function consumeChallenge(email, purpose, code) {
  const filter = { email, purpose, expiresAt: { $gt: new Date() }, attempts: { $lt: MAX_ATTEMPTS } };
  const challenge = await EmailVerification.findOneAndDelete({ ...filter, codeHash: digest(email, purpose, code) });
  if (challenge) return challenge;
  await EmailVerification.updateOne(filter, { $inc: { attempts: 1 } });
  return null;
}

module.exports = { issueChallenge, consumeChallenge };
