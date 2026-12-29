// Isolated test process, never imported by the application.
const mongoose = require('mongoose');
const express = require('express');
const session = require('express-session');
const { OAuthSessionStore, issueState, consumeState } = require('../../src/services/oauthSessionStore');
(async () => {
  const uri = new URL(process.env.MONGO_URI);
  if (process.env.NODE_ENV !== 'test' || uri.hostname !== '127.0.0.1' || uri.pathname !== '/bolha_test') throw new Error('Invalid test database');
  await mongoose.connect(uri.toString());
  const app = express();
  app.use(session({ secret: 'synthetic-shared-session-secret', store: new OAuthSessionStore(), resave: false, saveUninitialized: false }));
  app.get('/start', async (req, res) => {
    await issueState(req.sessionID, 'fixture-state');
    req.session.started = true;
    res.json({ ok: true });
  });
  app.get('/consume', async (req, res) => {
    res.json({ ok: Boolean(req.session.started) && await consumeState(req.sessionID, 'fixture-state') });
  });
  const server = app.listen(0, '127.0.0.1', () => process.send({ port: server.address().port }));
  process.on('message', command => {
    if (command === 'stop') server.close(async () => { await mongoose.disconnect(); process.exit(0); });
  });
})();
