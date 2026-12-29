const mongoose = require('mongoose');
const User = require('../models/User');
const UserBlock = require('../models/UserBlock');
const Follow = require('../models/Follow');
const Conversation = require('../models/DirectMessageConversation');
const DirectMessage = require('../models/DirectMessage');
const AccessLog = require('../models/DirectMessageAccessLog');
const reportModel = require('../models/DirectMessageReport');
const { storeMessageMedia, deleteMessageMedia, openMessageMedia } = require('../services/directMessageMediaStorage');

const { DirectMessageReport, DIRECT_MESSAGE_REPORT_REASONS, DIRECT_MESSAGE_REPORT_STATUSES } = reportModel;
const NOTICE = 'As mensagens diretas não são públicas. A equipe autorizada pode consultar mensagens denunciadas para analisar a denúncia. Evite compartilhar senhas, dados bancários ou outras informações sensíveis.';
const fail = (res, status, message) => res.status(status).json({ message });
const validId = (value) => mongoose.isObjectIdOrHexString(value);
const imageSignatureMatches = (file) => {
  if (!file?.buffer) return false;
  const bytes = file.buffer;
  if (file.mimetype === 'image/jpeg') return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (file.mimetype === 'image/png') return bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (file.mimetype === 'image/gif') return ['GIF87a', 'GIF89a'].includes(bytes.subarray(0, 6).toString('ascii'));
  if (file.mimetype === 'image/webp') return bytes.subarray(0, 4).toString('ascii') === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WEBP';
  return false;
};
const normalizeReason = (value) => typeof value === 'string' ? value.trim() : '';
const requireAdmin = (req, res) => {
  if (req.user?.role === 'admin') return true;
  fail(res, 403, 'Acesso restrito a administradores.');
  return false;
};

const conversationForParticipant = async (conversationId, userId) => Conversation.findOne({
  _id: conversationId,
  participants: userId,
}).populate('participants', 'username avatarUrl').lean();

const serializeConversation = (conversation, currentUserId) => ({
  id: String(conversation._id),
  participants: (conversation.participants || []).map((participant) => ({
    id: String(participant._id),
    username: participant.username,
    avatarUrl: participant.avatarUrl || null,
  })),
  lastMessageAt: conversation.lastMessageAt,
  updatedAt: conversation.updatedAt,
  currentUserId: String(currentUserId),
});

const durationMs = { '24h': 24 * 60 * 60 * 1000, '1h': 60 * 60 * 1000, once: 24 * 60 * 60 * 1000 };

const hasMutualFollow = async (firstId, secondId) => {
  const [firstFollows, secondFollows] = await Promise.all([
    Follow.exists({ follower: firstId, following: secondId }),
    Follow.exists({ follower: secondId, following: firstId }),
  ]);
  return Boolean(firstFollows && secondFollows);
};

const touchReadState = async (conversationId, userId, readAt = new Date()) => {
  const updated = await Conversation.updateOne(
    { _id: conversationId, 'readStates.user': userId },
    { $set: { 'readStates.$.readAt': readAt } },
  );
  if (!updated.matchedCount) {
    await Conversation.updateOne({ _id: conversationId }, {
      $push: { readStates: { user: userId, readAt } },
    });
  }
};

const serializeMessage = (message, currentUserId) => {
  const isOnce = message.duration === 'once';
  const isRecipient = String(message.sender?._id || message.sender) !== String(currentUserId);
  const consumed = Boolean(message.openedAt);
  return {
    id: String(message._id),
    conversationId: String(message.conversation),
    sender: message.sender && message.sender.username
      ? { id: String(message.sender._id), username: message.sender.username, avatarUrl: message.sender.avatarUrl || null }
      : { id: String(message.sender?._id || message.sender), username: null, avatarUrl: null },
    content: isOnce ? null : message.content,
    duration: message.duration || '24h',
    expiresAt: message.expiresAt || new Date(new Date(message.createdAt).getTime() + durationMs['24h']),
    createdAt: message.createdAt,
    oneTimeState: isOnce ? (consumed ? 'opened' : isRecipient ? 'closed' : 'sent') : null,
    canOpenOnce: Boolean(currentUserId) && isOnce && isRecipient && !consumed,
    hasMedia: Boolean(message.mediaFileId),
    mediaUrl: message.mediaFileId && (!isOnce || (consumed && String(message.openedBy) === String(currentUserId)))
      ? `/messages/conversations/${message.conversation}/messages/${message._id}/media`
      : null,
  };
};

const readMessagePage = async (conversationId, before, currentUserId) => {
  const now = new Date();
  const query = {
    conversation: conversationId,
    $or: [
      { expiresAt: { $gt: now } },
      { expiresAt: { $exists: false }, createdAt: { $gt: new Date(now.getTime() - durationMs['24h']) } },
    ],
  };
  if (before) query._id = { $lt: before };
  const docs = await DirectMessage.find(query)
    .populate('sender', 'username avatarUrl')
    .sort({ _id: -1 })
    .limit(30)
    .lean();
  return docs.reverse().map((message) => serializeMessage(message, currentUserId));
};

exports.notice = (_req, res) => res.json({
  accepted: Boolean(_req.user?.directMessageNoticeAcceptedAt),
  notice: NOTICE,
});

exports.acceptNotice = async (req, res, next) => {
  try {
    const user = await User.findByIdAndUpdate(req.user._id, {
      $set: { directMessageNoticeAcceptedAt: new Date() },
    }, { returnDocument: 'after' }).select('directMessageNoticeAcceptedAt');
    if (!user) return fail(res, 404, 'Usuário não encontrado.');
    return res.json({ accepted: true, notice: NOTICE });
  } catch (error) { return next(error); }
};

exports.listConversations = async (req, res, next) => {
  try {
    const userId = req.user._id;
    const now = new Date();
    const activeLatest = await DirectMessage.aggregate([
      { $match: { $or: [
        { expiresAt: { $gt: now } },
        { expiresAt: { $exists: false }, createdAt: { $gt: new Date(now.getTime() - durationMs['24h']) } },
      ] } },
      { $sort: { createdAt: -1, _id: -1 } },
      { $group: { _id: '$conversation', message: { $first: '$$ROOT' } } },
      { $sort: { 'message.createdAt': -1 } },
      { $limit: 100 },
    ]);
    const latestByConversation = new Map(activeLatest.map(({ _id, message }) => [String(_id), message]));
    const conversations = await Conversation.find({ participants: userId })
      .populate('participants', 'username avatarUrl')
      .sort({ lastMessageAt: -1, _id: -1 }).limit(100).lean();
    const serialized = conversations.filter((item) => latestByConversation.has(String(item._id)) || !item.lastMessageAt).map((item) => {
      const message = latestByConversation.get(String(item._id));
      if (!message) return { ...serializeConversation(item, userId), lastMessage: null };
      const state = item.readStates?.find((entry) => String(entry.user) === String(userId));
      const isUnread = String(message.sender) !== String(userId)
        && (!state?.readAt || new Date(message.createdAt) > new Date(state.readAt));
      const onceMessage = message.duration === 'once';
      return {
        ...serializeConversation(item, userId),
        lastMessage: {
          id: String(message._id),
          preview: onceMessage ? 'Mensagem de visualização única' : message.content,
          createdAt: message.createdAt,
          duration: message.duration || '24h',
          expiresAt: message.expiresAt || new Date(new Date(message.createdAt).getTime() + durationMs['24h']),
          unread: isUnread,
        },
      };
    }).sort((first, second) => new Date(second.lastMessageAt || 0) - new Date(first.lastMessageAt || 0));
    return res.json({ conversations: serialized });
  } catch (error) { return next(error); }
};

exports.unreadCount = async (req, res, next) => {
  try {
    const now = new Date();
    const latest = await DirectMessage.aggregate([
      { $match: { $or: [
        { expiresAt: { $gt: now } },
        { expiresAt: { $exists: false }, createdAt: { $gt: new Date(now.getTime() - durationMs['24h']) } },
      ] } },
      { $sort: { createdAt: -1, _id: -1 } },
      { $group: { _id: '$conversation', sender: { $first: '$sender' }, createdAt: { $first: '$createdAt' } } },
    ]);
    const conversations = await Conversation.find({
      _id: { $in: latest.map((item) => item._id) }, participants: req.user._id,
    }).select('readStates').lean();
    const states = new Map(conversations.map((conversation) => [
      String(conversation._id), conversation.readStates?.find((state) => String(state.user) === String(req.user._id))?.readAt || null,
    ]));
    const count = latest.filter((message) => String(message.sender) !== String(req.user._id)
      && (!states.get(String(message._id)) || new Date(message.createdAt) > new Date(states.get(String(message._id))))).length;
    return res.json({ count });
  } catch (error) { return next(error); }
};

exports.searchEligiblePeople = async (req, res, next) => {
  try {
    const search = typeof req.query.q === 'string' ? req.query.q.trim().replace(/^@/, '') : '';
    if (search.length > 50) return fail(res, 422, 'A busca deve ter no máximo 50 caracteres.');
    const followed = await Follow.find({ follower: req.user._id }).select('following').limit(1000).lean();
    const followedIds = followed.map((item) => item.following);
    if (!followedIds.length) return res.json({ people: [] });
    const mutual = await Follow.find({ follower: { $in: followedIds }, following: req.user._id })
      .select('follower').limit(1000).lean();
    const eligibleIds = mutual.map((item) => item.follower).filter((id) => String(id) !== String(req.user._id));
    if (!eligibleIds.length) return res.json({ people: [] });
    const filter = { _id: { $in: eligibleIds } };
    if (search) filter.username = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    const people = await User.find(filter).select('_id username avatarUrl').sort({ username: 1 }).limit(30).lean();
    return res.json({ people: people.map((person) => ({
      id: String(person._id), username: person.username, avatarUrl: person.avatarUrl || null,
    })) });
  } catch (error) { return next(error); }
};

exports.startConversation = async (req, res, next) => {
  try {
    const username = typeof req.body?.username === 'string' ? req.body.username.trim().replace(/^@/, '').toLowerCase() : '';
    if (!/^[a-z0-9_]{3,20}$/.test(username)) return fail(res, 422, 'Informe um @usuário válido.');
    const target = await User.findOne({ username }).select('_id username avatarUrl');
    if (!target) return fail(res, 404, 'Usuário não encontrado.');
    if (String(target._id) === String(req.user._id)) return fail(res, 422, 'Não é possível iniciar uma conversa consigo mesmo.');
    if (!await hasMutualFollow(req.user._id, target._id)) return fail(res, 403, 'Vocês precisam se seguir para conversar.');
    const blocked = await UserBlock.exists({ $or: [
      { blocker: req.user._id, blocked: target._id },
      { blocker: target._id, blocked: req.user._id },
    ] });
    if (blocked) return fail(res, 403, 'Não é possível iniciar esta conversa devido às configurações de bloqueio.');
    const participantIds = [String(req.user._id), String(target._id)].sort();
    const participantKey = `${participantIds.join(':')}:${new mongoose.Types.ObjectId()}`;
    const now = new Date();
    const conversation = await Conversation.create({
      participantKey,
      participants: participantIds,
      readStates: participantIds.map((user) => ({ user, readAt: now })),
    });
    const hydrated = await Conversation.findById(conversation._id).populate('participants', 'username avatarUrl').lean();
    return res.status(200).json({ conversation: serializeConversation(hydrated, req.user._id) });
  } catch (error) { return next(error); }
};

exports.getMessages = async (req, res, next) => {
  try {
    if (!validId(req.params.id)) return fail(res, 404, 'Conversa não encontrada.');
    const conversation = await conversationForParticipant(req.params.id, req.user._id);
    if (!conversation) return fail(res, 404, 'Conversa não encontrada.');
    const before = req.query.before;
    if (before && !validId(before)) return fail(res, 422, 'Cursor inválido.');
    const messages = await readMessagePage(conversation._id, before, req.user._id);
    const unopenedOnce = messages.some((message) => message.canOpenOnce);
    if (!unopenedOnce) await touchReadState(conversation._id, req.user._id);
    const otherParticipantIds = conversation.participants
      .map((participant) => participant._id)
      .filter((id) => String(id) !== String(req.user._id));
    const [mutualFollow, blocked] = await Promise.all([
      otherParticipantIds.length ? hasMutualFollow(req.user._id, otherParticipantIds[0]) : false,
      UserBlock.exists({ $or: [
        { blocker: req.user._id, blocked: { $in: otherParticipantIds } },
        { blocker: { $in: otherParticipantIds }, blocked: req.user._id },
      ] }),
    ]);
    return res.json({ messages, nextCursor: messages.length === 30 ? messages[0].id : null, canSend: Boolean(mutualFollow && !blocked), blocked: Boolean(blocked) });
  } catch (error) { return next(error); }
};

exports.sendMessage = async (req, res, next) => {
  try {
    if (!req.user.directMessageNoticeAcceptedAt) return fail(res, 428, 'Confirme o aviso de privacidade antes de enviar sua primeira mensagem.');
    if (!validId(req.params.id)) return fail(res, 404, 'Conversa não encontrada.');
    const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
    if ((!content && !req.file) || content.length > 2000) return fail(res, 422, 'A mensagem precisa de texto ou uma imagem; o texto pode ter até 2000 caracteres.');
    if (req.file && !imageSignatureMatches(req.file)) return fail(res, 422, 'O arquivo não corresponde a uma imagem JPG, PNG, GIF ou WEBP válida.');
    const duration = req.body?.duration || '24h';
    if (!['24h', '1h', 'once'].includes(duration)) return fail(res, 422, 'Escolha uma duração válida para a mensagem.');
    const conversation = await conversationForParticipant(req.params.id, req.user._id);
    if (!conversation) return fail(res, 404, 'Conversa não encontrada.');
    const otherParticipant = conversation.participants.find((participant) => String(participant._id) !== String(req.user._id));
    if (!otherParticipant || !await hasMutualFollow(req.user._id, otherParticipant._id)) {
      return fail(res, 403, 'Vocês precisam se seguir para conversar.');
    }
    const otherParticipantIds = conversation.participants.map((participant) => participant._id).filter((id) => String(id) !== String(req.user._id));
    const blocked = await UserBlock.exists({ $or: [
      { blocker: req.user._id, blocked: { $in: otherParticipantIds } },
      { blocker: { $in: otherParticipantIds }, blocked: req.user._id },
    ] });
    if (blocked) return fail(res, 403, 'Esta conversa está indisponível devido às configurações de bloqueio.');
    let mediaFileId = null;
    let createdMessage = null;
    try {
      if (req.file) mediaFileId = await storeMessageMedia({ buffer: req.file.buffer, mimeType: req.file.mimetype });
      const createdAt = new Date();
      createdMessage = await DirectMessage.create({
        conversation: conversation._id, sender: req.user._id, content, duration, mediaFileId,
        mediaMimeType: req.file?.mimetype || null,
        createdAt, expiresAt: new Date(createdAt.getTime() + durationMs[duration]),
      });
      await Conversation.updateOne({ _id: conversation._id }, {
        $set: { lastMessageAt: createdMessage.createdAt, lastMessageSender: req.user._id },
      });
      return res.status(201).json({ message: {
        ...serializeMessage(createdMessage.toObject(), req.user._id),
        sender: { id: String(req.user._id), username: req.user.username },
        content: duration === 'once' ? null : createdMessage.content,
      } });
    } catch (error) {
      if (createdMessage) await DirectMessage.deleteOne({ _id: createdMessage._id }).catch(() => {});
      if (mediaFileId) {
        try { await deleteMessageMedia(mediaFileId); } catch { /* cleanup job handles retained message media */ }
      }
      throw error;
    }
  } catch (error) { return next(error); }
};

exports.openOnceMessage = async (req, res, next) => {
  try {
    if (!validId(req.params.id) || !validId(req.params.messageId)) return fail(res, 404, 'Mensagem não encontrada.');
    const conversation = await conversationForParticipant(req.params.id, req.user._id);
    if (!conversation) return fail(res, 404, 'Conversa não encontrada.');
    const now = new Date();
    const message = await DirectMessage.findOneAndUpdate({
      _id: req.params.messageId,
      conversation: conversation._id,
      duration: 'once',
      sender: { $ne: req.user._id },
      openedAt: null,
      expiresAt: { $gt: now },
    }, { $set: { openedAt: now, openedBy: req.user._id, content: '' } }, { returnDocument: 'before' }).lean();
    if (!message) return fail(res, 410, 'Esta mensagem já foi aberta ou expirou.');
    await touchReadState(conversation._id, req.user._id, now);
    return res.json({ message: {
      id: String(message._id),
      conversationId: String(message.conversation),
      sender: { id: String(message.sender), username: null },
      content: message.content,
      duration: 'once',
      expiresAt: message.expiresAt,
      createdAt: message.createdAt,
      hasMedia: Boolean(message.mediaFileId),
      mediaUrl: message.mediaFileId ? `/messages/conversations/${conversation._id}/messages/${message._id}/media` : null,
    } });
  } catch (error) { return next(error); }
};

exports.closeOnceMessage = async (req, res, next) => {
  try {
    if (!validId(req.params.id) || !validId(req.params.messageId)) return fail(res, 404, 'Mensagem não encontrada.');
    const conversation = await conversationForParticipant(req.params.id, req.user._id);
    if (!conversation) return fail(res, 404, 'Conversa não encontrada.');
    const message = await DirectMessage.findOne({
      _id: req.params.messageId,
      conversation: conversation._id,
      duration: 'once',
      openedBy: req.user._id,
    }).select('mediaFileId').lean();
    if (!message) return fail(res, 404, 'Mensagem não encontrada.');
    if (message.mediaFileId) await deleteMessageMedia(message.mediaFileId);
    await DirectMessage.updateOne({ _id: message._id, openedBy: req.user._id }, {
      $unset: { mediaFileId: 1, mediaMimeType: 1 },
    });
    return res.status(204).end();
  } catch (error) { return next(error); }
};

exports.getMessageMedia = async (req, res, next) => {
  try {
    if (!validId(req.params.id) || !validId(req.params.messageId)) return fail(res, 404, 'Mídia não encontrada.');
    const conversation = await Conversation.findOne({ _id: req.params.id, participants: req.user._id }).select('_id').lean();
    if (!conversation) return fail(res, 404, 'Mídia não encontrada.');
    const now = new Date();
    let message = await DirectMessage.findOne({
      _id: req.params.messageId,
      conversation: conversation._id,
      expiresAt: { $gt: now },
      mediaFileId: { $ne: null },
    }).select('sender duration openedBy openedAt mediaFileId mediaMimeType mediaAccessedAt').lean();
    if (!message) return fail(res, 404, 'Mídia não encontrada.');
    if (message.duration === 'once') {
      if (String(message.openedBy) !== String(req.user._id) || String(message.sender) === String(req.user._id)) {
        return fail(res, 404, 'Mídia não encontrada.');
      }
      message = await DirectMessage.findOneAndUpdate({
        _id: message._id, openedBy: req.user._id, mediaAccessedAt: null, expiresAt: { $gt: now },
      }, { $set: { mediaAccessedAt: now } }, { returnDocument: 'before' }).select('mediaFileId mediaMimeType').lean();
      if (!message) return fail(res, 410, 'A mídia de visualização única já foi aberta.');
    }
    res.set({
      'Cache-Control': 'private, no-store, max-age=0',
      'X-Content-Type-Options': 'nosniff',
      'Content-Type': message.mediaMimeType || 'application/octet-stream',
      'Content-Disposition': 'inline; filename="bolha-message-media"',
    });
    const stream = openMessageMedia(message.mediaFileId);
    stream.on('error', (error) => {
      if (!res.headersSent) fail(res, 404, 'Mídia não encontrada.');
      else next(error);
    });
    return stream.pipe(res);
  } catch (error) { return next(error); }
};

exports.reportMessage = async (req, res, next) => {
  try {
    const { reason, details = '' } = req.body || {};
    if (!validId(req.params.id) || !validId(req.params.messageId)) return fail(res, 404, 'Mensagem não encontrada.');
    if (!DIRECT_MESSAGE_REPORT_REASONS.includes(reason)) return fail(res, 422, 'Selecione um motivo válido para a denúncia.');
    if (typeof details !== 'string' || details.length > 500) return fail(res, 422, 'Os detalhes devem ter no máximo 500 caracteres.');
    const conversation = await Conversation.findOne({ _id: req.params.id, participants: req.user._id }).select('_id').lean();
    if (!conversation) return fail(res, 404, 'Conversa não encontrada.');
    const messageExists = await DirectMessage.exists({
      _id: req.params.messageId, conversation: conversation._id,
      $or: [{ expiresAt: { $gt: new Date() } }, { expiresAt: { $exists: false }, createdAt: { $gt: new Date(Date.now() - durationMs['24h']) } }],
    });
    if (!messageExists) return fail(res, 404, 'Mensagem não encontrada.');
    const report = await DirectMessageReport.create({
      reporter: req.user._id, conversation: conversation._id, message: req.params.messageId,
      reason, details: details.trim(),
    });
    return res.status(201).json({ success: true, reportId: report._id, message: 'Denúncia enviada para análise.' });
  } catch (error) {
    if (error.code === 11000) return fail(res, 409, 'Você já denunciou esta mensagem.');
    return next(error);
  }
};

exports.searchAdminConversations = async (req, res, next) => {
  try {
    if (!requireAdmin(req, res)) return;
    const query = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
    const reason = normalizeReason(req.body?.reason);
    const page = Number.parseInt(req.body?.page, 10) || 1;
    const pageSize = 50;
    if (page < 1) return fail(res, 422, 'Página de consulta inválida.');
    if (!reason || reason.length > 500) return fail(res, 422, 'Informe um motivo (máximo 500 caracteres) antes de consultar.');
    // Staff may inspect only conversations with an unresolved report.
    const reportedIds = await DirectMessageReport.distinct('conversation', { status: { $in: ['pending', 'in_review'] } });
    let conversations;
    let total = 0;
    let conversationFilter;
    if (validId(query)) {
      conversationFilter = { _id: { $eq: query, $in: reportedIds } };
    } else {
      const username = query.replace(/^@/, '').toLowerCase();
      if (!/^[a-z0-9_]{3,20}$/.test(username)) return fail(res, 422, 'Informe um @usuário ou ID de conversa válido.');
      const user = await User.findOne({ username }).select('_id').lean();
      conversationFilter = { _id: { $in: reportedIds }, participants: user?._id || null };
    }
    [conversations, total] = await Promise.all([
      Conversation.find(conversationFilter).populate('participants', 'username avatarUrl')
        .sort({ lastMessageAt: -1, _id: -1 }).skip((page - 1) * pageSize).limit(pageSize).lean(),
      Conversation.countDocuments(conversationFilter),
    ]);
    try {
      await Promise.all(conversations.map((conversation) => AccessLog.create({
        administrator: req.user._id, conversation: conversation._id, reason, action: 'search',
      })));
    } catch {
      return fail(res, 503, 'Não foi possível registrar a consulta administrativa. Nenhuma conversa foi exibida.');
    }
    return res.json({
      conversations: conversations.map((item) => serializeConversation(item, req.user._id)),
      page, total, hasMore: page * pageSize < total,
    });
  } catch (error) { return next(error); }
};

exports.getAdminMessages = async (req, res, next) => {
  try {
    if (!requireAdmin(req, res)) return;
    if (!validId(req.params.id)) return fail(res, 404, 'Conversa não encontrada.');
    const reason = normalizeReason(req.body?.reason);
    if (!reason || reason.length > 500) return fail(res, 422, 'Informe o motivo da consulta (máximo 500 caracteres).');
    const before = req.body?.before;
    if (before && !validId(before)) return fail(res, 422, 'Cursor inválido.');
    const reports = await DirectMessageReport.find({
      conversation: req.params.id, status: { $in: ['pending', 'in_review'] },
    }).select('message').lean();
    if (!reports.length) return fail(res, 404, 'Não há denúncia aberta para esta conversa.');
    const conversation = await Conversation.findById(req.params.id)
      .populate('participants', 'username avatarUrl').lean();
    if (!conversation) return fail(res, 404, 'Conversa não encontrada.');
    try {
      await AccessLog.create({
        administrator: req.user._id, conversation: conversation._id, reason,
        action: before ? 'paginate' : 'read',
      });
    } catch {
      return fail(res, 503, 'Não foi possível registrar o acesso administrativo. Nenhuma mensagem foi exibida.');
    }
    const now = new Date();
    const filter = {
      conversation: conversation._id, _id: { $in: reports.map(report => report.message) },
      $or: [{ expiresAt: { $gt: now } }, { expiresAt: { $exists: false }, createdAt: { $gt: new Date(now.getTime() - durationMs['24h']) } }],
    };
    if (before) filter._id.$lt = before;
    const docs = await DirectMessage.find(filter).populate('sender', 'username avatarUrl')
      .sort({ _id: -1 }).limit(30).lean();
    const messages = docs.reverse().map(message => ({ ...serializeMessage(message, null), mediaUrl: null }));
    return res.json({ conversation: serializeConversation(conversation, req.user._id), messages, nextCursor: messages.length === 30 ? messages[0].id : null });
  } catch (error) { return next(error); }
};

exports.getDirectMessageReports = async (req, res, next) => {
  try {
    if (!requireAdmin(req, res)) return;
    const reason = normalizeReason(req.body?.reason);
    if (!reason || reason.length > 500) return fail(res, 422, 'Informe o motivo da consulta administrativa.');
    const status = req.body?.status || 'pending';
    if (!DIRECT_MESSAGE_REPORT_STATUSES.includes(status)) return fail(res, 422, 'Status inválido.');
    const reports = await DirectMessageReport.find({ status })
      .populate('reporter', 'username')
      .sort({ createdAt: -1 }).limit(50).lean();
    try {
      await Promise.all([...new Set(reports.map((report) => String(report.conversation)))].map((conversation) => AccessLog.create({
        administrator: req.user._id, conversation, reason, action: 'read',
      })));
    } catch {
      return fail(res, 503, 'Não foi possível registrar o acesso administrativo. Nenhuma mensagem foi exibida.');
    }
    const reportMessages = ['pending', 'in_review'].includes(status) ? await DirectMessage.find({
      _id: { $in: reports.map((report) => report.message) },
      $or: [{ expiresAt: { $gt: new Date() } }, { expiresAt: { $exists: false }, createdAt: { $gt: new Date(Date.now() - durationMs['24h']) } }],
    })
      .populate('sender', 'username').lean() : [];
    const messagesById = new Map(reportMessages.map((message) => [String(message._id), message]));
    return res.json({ reports: reports.map((report) => ({
      id: String(report._id), reason: report.reason,
      ...(['pending', 'in_review'].includes(status) ? { details: report.details } : {}), status: report.status,
      createdAt: report.createdAt, reporter: report.reporter?.username,
      conversationId: String(report.conversation),
      message: messagesById.has(String(report.message)) ? {
        content: messagesById.get(String(report.message)).duration === 'once' ? null : messagesById.get(String(report.message)).content,
        sender: messagesById.get(String(report.message)).sender?.username,
        createdAt: messagesById.get(String(report.message)).createdAt,
      } : null,
    })) });
  } catch (error) { return next(error); }
};
