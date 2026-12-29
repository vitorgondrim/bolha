const express = require('express');
const rateLimit = require('express-rate-limit');
const mongoose = require('mongoose');
const { protect, optionalAuth } = require('../middlewares/authMiddleware');
const { createMongoStore } = require('../middlewares/rateLimitPerUser');
const User = require('../models/User');
const UserBlock = require('../models/UserBlock');
const Note = require('../models/ProfileNote');
const Report = require('../models/ProfileNoteReport');
const Audit = require('../models/ProfileNoteAudit');

const router = express.Router();
const validId = value => mongoose.isObjectIdOrHexString(value);
const same = (a, b) => String(a) === String(b);
const fail = (res, status, message) => res.status(status).json({ message });
const missing = res => fail(res, 404, 'Recado não encontrado.');
const wrap = handler => (req, res, next) => Promise.resolve(handler(req, res)).catch(next);
const limiter = (name, max) => rateLimit({
  windowMs: 60_000, max, standardHeaders: true, legacyHeaders: false,
  store: createMongoStore({ collectionName: 'rate_limits', expireTimeMs: 60_000 }),
  keyGenerator: req => `recados:${name}:${req.user._id}`,
  message: { message: 'Aguarde um pouco antes de tentar novamente.' },
});
const blocked = (a, b) => UserBlock.exists({ $or: [
  { blocker: a, blocked: b }, { blocker: b, blocked: a },
] });
const participant = (note, id) => id && (same(note.sender, id) || same(note.recipient, id));
const readable = (note, id) => !note.moderatedHidden && (
  (note.visibility === 'public' && !note.hiddenFromWall) || participant(note, id)
);
const publicPerson = person => person && ({ username: person.username, avatarUrl: person.avatarUrl || null });
const present = (note, viewer) => ({
  id: note._id, text: note.text, visibility: note.visibility, createdAt: note.createdAt,
  sender: publicPerson(note.sender), recipient: publicPerson(note.recipient),
  ...(same(note.sender?._id, viewer) && note.hiddenFromWall ? { hiddenFromWall: true } : {}),
  isSender: same(note.sender?._id, viewer), isRecipient: same(note.recipient?._id, viewer),
  ...(participant({ sender: note.sender?._id, recipient: note.recipient?._id }, viewer) && note.visibility === 'private'
    ? { publicationRequested: !!note.publicationRequest?.by,
      canConsent: !!note.publicationRequest?.by && !same(note.publicationRequest.by, viewer) } : {}),
});
const populate = query => query.populate('sender recipient', 'username avatarUrl');

router.get('/wall/:username', optionalAuth, wrap(async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  const username = String(req.params.username).toLowerCase();
  if (!/^[a-z0-9_]{3,20}$/.test(username)) return missing(res);
  const owner = await User.findOne({ username }).select('_id').lean();
  if (!owner) return missing(res);
  const viewer = req.user?._id;
  if (viewer && !same(viewer, owner._id) && await blocked(viewer, owner._id)) return res.json({ notes: [], next: null });
  const blockedIds = viewer ? await UserBlock.find({ $or: [{ blocker: viewer }, { blocked: viewer }] })
    .select('blocker blocked').lean() : [];
  const excluded = blockedIds.map(pair => same(pair.blocker, viewer) ? pair.blocked : pair.blocker);
  const cursor = req.query.cursor;
  if (cursor && !validId(cursor)) return fail(res, 400, 'Página inválida.');
  const query = {
    recipient: owner._id, moderatedHidden: { $ne: true }, sender: { $nin: excluded },
    ...(cursor ? { _id: { $lt: cursor } } : {}),
    $or: [
      { visibility: 'public', hiddenFromWall: { $ne: true } },
      ...(viewer ? [
        { visibility: 'private', hiddenFromWall: { $ne: true }, $or: [{ sender: viewer }, { recipient: viewer }] },
        { sender: viewer, hiddenFromWall: true },
      ] : []),
    ],
  };
  const notes = await populate(Note.find(query).sort({ _id: -1 }).limit(21)).lean();
  return res.json({ notes: notes.slice(0, 20).map(note => present(note, viewer)),
    next: notes.length > 20 ? notes[19]._id : null });
}));

router.get('/capabilities', protect, wrap(async (req, res) => {
  const allowed = await User.exists({ _id: req.user._id, role: { $in: ['moderator', 'admin'] }, recadosModerationAllowed: true });
  res.set('Cache-Control', 'private, no-store').json({ canModerate: !!allowed });
}));

async function moderate(req, res, next) {
  try {
    const allowed = await User.exists({ _id: req.user._id, role: { $in: ['moderator', 'admin'] }, recadosModerationAllowed: true });
    return allowed ? next() : fail(res, 403, 'Permissão específica necessária.');
  } catch (error) { return next(error); }
}
const reasonText = value => typeof value === 'string' ? value.trim() : '';
router.get('/moderation/reports', protect, moderate, wrap(async (_req, res) => {
  res.set('Cache-Control', 'private, no-store');
  const reports = await Report.find({ status: 'pending' }).select('_id createdAt status').sort({ _id: -1 }).limit(50).lean();
  return res.json({ reports });
}));
router.post('/moderation/reports/:id/:action', protect, moderate, wrap(async (req, res) => {
  const reason = reasonText(req.body.reason);
  if (!validId(req.params.id) || !['open', 'resolve', 'hide'].includes(req.params.action) || reason.length < 5 || reason.length > 300)
    return fail(res, 400, 'Informe um motivo de 5 a 300 caracteres.');
  const report = await Report.findById(req.params.id).select('+evidence');
  if (!report) return missing(res);
  await Audit.create({ actor: req.user._id, report: report._id, action: req.params.action === 'open' ? 'view' : 'resolve', reason });
  res.set('Cache-Control', 'private, no-store');
  if (req.params.action === 'open') return res.json({ evidence: report.evidence, reason: report.reason, status: report.status });
  if (req.params.action === 'hide') await Note.updateOne({ _id: report.note }, { $set: { moderatedHidden: true } });
  await Report.updateOne({ _id: report._id }, { $set: { status: 'resolved', reviewedBy: req.user._id } });
  return res.json({ success: true });
}));

router.post('/wall/:username', protect, limiter('send', 8), wrap(async (req, res) => {
  const text = reasonText(req.body.text);
  if (!/^[a-zA-Z0-9_]{3,20}$/.test(req.params.username) || !text || Array.from(text).length > 500
    || (req.body.visibility !== undefined && !['private', 'public'].includes(req.body.visibility)))
    return fail(res, 400, 'Informe um recado de até 500 caracteres e uma visibilidade válida.');
  const recipient = await User.findOne({ username: req.params.username.toLowerCase() }).select('_id');
  if (!recipient) return missing(res);
  if (same(recipient._id, req.user._id)) return fail(res, 400, 'Não é possível enviar recado para si.');
  if (await blocked(req.user._id, recipient._id)) return fail(res, 403, 'Não é possível enviar este recado.');
  const note = await Note.create({ sender: req.user._id, recipient: recipient._id, text, visibility: req.body.visibility || 'private' });
  return res.status(201).json({ id: note._id });
}));

router.post('/:id/report', protect, limiter('report', 5), wrap(async (req, res) => {
  if (!validId(req.params.id)) return missing(res);
  const note = await Note.findById(req.params.id);
  if (!note || !readable(note, req.user._id)) return missing(res);
  if (!participant(note, req.user._id) && (await blocked(req.user._id, note.sender) || await blocked(req.user._id, note.recipient))) return missing(res);
  const reason = reasonText(req.body.reason);
  if (reason.length < 5 || reason.length > 500) return fail(res, 400, 'Informe um motivo de 5 a 500 caracteres.');
  try { await Report.create({ note: note._id, reporter: req.user._id, reason, evidence: note.text }); }
  catch (error) { if (error.code === 11000) return fail(res, 409, 'Recado já denunciado.'); throw error; }
  return res.status(201).json({ success: true });
}));

router.post('/:id/:action', protect, wrap(async (req, res) => {
  if (!validId(req.params.id)) return missing(res);
  const note = await Note.findById(req.params.id);
  if (!note || !participant(note, req.user._id) || note.moderatedHidden || note.hiddenFromWall) return missing(res);
  if (await blocked(note.sender, note.recipient)) return missing(res);
  if (note.visibility !== 'private') return fail(res, 409, 'O recado já é público.');
  if (req.params.action === 'publication-request') {
    const updated = await Note.updateOne({ _id: note._id, visibility: 'private', 'publicationRequest.by': { $exists: false }, hiddenFromWall: false, moderatedHidden: false },
      { $set: { 'publicationRequest.by': req.user._id, 'publicationRequest.at': new Date() } });
    return updated.modifiedCount ? res.json({ success: true }) : fail(res, 409, 'Solicitação já existente.');
  }
  if (req.params.action === 'publication-consent') {
    const updated = await Note.updateOne({ _id: note._id, visibility: 'private', hiddenFromWall: false, moderatedHidden: false,
      'publicationRequest.by': { $exists: true, $ne: req.user._id } },
    { $set: { visibility: 'public', 'publicationRequest.consentBy': req.user._id, 'publicationRequest.consentAt': new Date() } });
    return updated.modifiedCount ? res.json({ success: true }) : fail(res, 409, 'É necessário o consentimento da outra pessoa.');
  }
  return missing(res);
}));
router.delete('/:id/:action', protect, wrap(async (req, res) => {
  if (!validId(req.params.id)) return missing(res);
  const note = await Note.findById(req.params.id);
  if (!note) return missing(res);
  if (req.params.action === 'sent' && same(note.sender, req.user._id)) {
    await Note.deleteOne({ _id: note._id, sender: req.user._id });
  } else if (req.params.action === 'wall' && same(note.recipient, req.user._id)) {
    await Note.updateOne({ _id: note._id, recipient: req.user._id }, { $set: { hiddenFromWall: true } });
  } else return missing(res);
  return res.json({ success: true });
}));
module.exports = router;
