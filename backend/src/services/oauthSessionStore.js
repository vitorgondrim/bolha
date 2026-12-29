const session = require('express-session');
const mongoose = require('mongoose');
const crypto = require('crypto');

const SESSION_MS = 15 * 60 * 1000;
const STATE_MS = 10 * 60 * 1000;
const collection = name => {
  if (!mongoose.connection.db || mongoose.connection.readyState !== 1) throw new Error('OAuth store unavailable');
  return mongoose.connection.db.collection(name);
};
const digest = value => crypto.createHash('sha256').update(value).digest('hex');

class OAuthSessionStore extends session.Store {
  get(sid, cb) {
    Promise.resolve().then(() => collection('oauth_sessions').findOne({ _id: sid, expiresAt: { $gt: new Date() } }))
      .then(row => cb(null, row?.data || null), cb);
  }
  set(sid, data, cb = () => {}) {
    Promise.resolve().then(async () => {
      const c = collection('oauth_sessions');
      await c.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
      await c.updateOne({ _id: sid }, { $set: { data, expiresAt: new Date(Date.now() + SESSION_MS) } }, { upsert: true });
    }).then(() => cb(null), cb);
  }
  destroy(sid, cb = () => {}) {
    Promise.resolve().then(() => collection('oauth_sessions').deleteOne({ _id: sid })).then(() => cb(null), cb);
  }
  touch(sid, data, cb = () => {}) {
    Promise.resolve().then(() => collection('oauth_sessions').updateOne(
      { _id: sid }, { $set: { expiresAt: new Date(Date.now() + SESSION_MS) } }
    )).then(() => cb(null), cb);
  }
}

async function issueState(sid, state) {
  if (!sid || typeof state !== 'string') throw new Error('Invalid OAuth session');
  const c = collection('oauth_states');
  await c.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
  await c.updateOne({ _id: sid }, { $set: { hash: digest(state), expiresAt: new Date(Date.now() + STATE_MS) } }, { upsert: true });
}

async function consumeState(sid, state) {
  if (!sid || typeof state !== 'string' || state.length > 256) return false;
  const result = await collection('oauth_states').findOneAndDelete({
    _id: sid, hash: digest(state), expiresAt: { $gt: new Date() },
  });
  return Boolean(result);
}

function sessionSecret(env = process.env) {
  if (env.NODE_ENV === 'production' && (!env.SESSION_SECRET || env.SESSION_SECRET.length < 32 || env.SESSION_SECRET === env.JWT_SECRET)) {
    throw new Error('Configure SESSION_SECRET dedicado com pelo menos 32 caracteres.');
  }
  return env.SESSION_SECRET || env.JWT_SECRET;
}

module.exports = { OAuthSessionStore, issueState, consumeState, sessionSecret };
