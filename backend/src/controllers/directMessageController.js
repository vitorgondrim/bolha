const mongoose = require('mongoose');
const User = require('../models/User');
const UserBlock = require('../models/UserBlock');
const Conversation = require('../models/DirectMessageConversation');
const DirectMessage = require('../models/DirectMessage');
const AccessLog = require('../models/DirectMessageAccessLog');
const reportModel = require('../models/DirectMessageReport');

const { DirectMessageReport, DIRECT_MESSAGE_REPORT_REASONS, DIRECT_MESSAGE_REPORT_STATUSES } = reportModel;
const NOTICE = 'As mensagens diretas não são públicas. Administradores do Bolha podem consultar qualquer conversa para fins de segurança e moderação, mesmo sem denúncia. Evite compartilhar senhas, dados bancários ou outras informações sensíveis.';
const fail = (res, status, message) => res.status(status).json({ message });
const validId = (value) => mongoose.isObjectIdOrHexString(value);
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

const readMessagePage = async (conversationId, before) => {
  const query = { conversation: conversationId };
  if (before) query._id = { $lt: before };
  const docs = await DirectMessage.find(query)
    .populate('sender', 'username avatarUrl')
    .sort({ _id: -1 })
    .limit(30)
    .lean();
  return docs.reverse().map((message) => ({
    id: String(message._id),
    conversationId: String(message.conversation),
    sender: message.sender ? { id: String(message.sender._id), username: message.sender.username, avatarUrl: message.sender.avatarUrl || null } : null,
    content: message.content,
    createdAt: message.createdAt,
  }));
};

exports.notice = (_req, res) => res.json({
  accepted: Boolean(_req.user?.directMessageNoticeAcceptedAt),
  notice: NOTICE,
});

exports.acceptNotice = async (req, res, next) => {
  try {
    const user = await User.findByIdAndUpdate(req.user._id, {
      $set: { directMessageNoticeAcceptedAt: new Date() },
    }, { new: true }).select('directMessageNoticeAcceptedAt');
    if (!user) return fail(res, 404, 'Usuário não encontrado.');
    return res.json({ accepted: true, notice: NOTICE });
  } catch (error) { return next(error); }
};

exports.listConversations = async (req, res, next) => {
  try {
    const conversations = await Conversation.find({ participants: req.user._id })
      .populate('participants', 'username avatarUrl')
      .sort({ lastMessageAt: -1, _id: -1 })
      .limit(100)
      .lean();
    return res.json({ conversations: conversations.map((item) => serializeConversation(item, req.user._id)) });
  } catch (error) { return next(error); }
};

exports.startConversation = async (req, res, next) => {
  try {
    const username = typeof req.body?.username === 'string' ? req.body.username.trim().replace(/^@/, '').toLowerCase() : '';
    if (!/^[a-z0-9_]{3,20}$/.test(username)) return fail(res, 422, 'Informe um @usuário válido.');
    const target = await User.findOne({ username }).select('_id username avatarUrl');
    if (!target) return fail(res, 404, 'Usuário não encontrado.');
    if (String(target._id) === String(req.user._id)) return fail(res, 422, 'Não é possível iniciar uma conversa consigo mesmo.');
    const blocked = await UserBlock.exists({ $or: [
      { blocker: req.user._id, blocked: target._id },
      { blocker: target._id, blocked: req.user._id },
    ] });
    if (blocked) return fail(res, 403, 'Não é possível iniciar esta conversa devido às configurações de bloqueio.');
    const participantIds = [String(req.user._id), String(target._id)].sort();
    const participantKey = participantIds.join(':');
    let conversation;
    try {
      conversation = await Conversation.findOneAndUpdate(
        { participantKey },
        { $setOnInsert: { participantKey, participants: participantIds } },
        { upsert: true, new: true, setDefaultsOnInsert: true },
      );
    } catch (error) {
      if (error.code !== 11000) throw error;
      conversation = await Conversation.findOne({ participantKey });
    }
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
    const messages = await readMessagePage(conversation._id, before);
    return res.json({ messages, nextCursor: messages.length === 30 ? messages[0].id : null });
  } catch (error) { return next(error); }
};

exports.sendMessage = async (req, res, next) => {
  try {
    if (!req.user.directMessageNoticeAcceptedAt) return fail(res, 428, 'Confirme o aviso de privacidade antes de enviar sua primeira mensagem.');
    if (!validId(req.params.id)) return fail(res, 404, 'Conversa não encontrada.');
    const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
    if (!content || content.length > 2000) return fail(res, 422, 'A mensagem deve ter entre 1 e 2000 caracteres.');
    const conversation = await conversationForParticipant(req.params.id, req.user._id);
    if (!conversation) return fail(res, 404, 'Conversa não encontrada.');
    const otherParticipantIds = conversation.participants.map((participant) => participant._id).filter((id) => String(id) !== String(req.user._id));
    const blocked = await UserBlock.exists({ $or: [
      { blocker: req.user._id, blocked: { $in: otherParticipantIds } },
      { blocker: { $in: otherParticipantIds }, blocked: req.user._id },
    ] });
    if (blocked) return fail(res, 403, 'Esta conversa está indisponível devido às configurações de bloqueio.');
    const message = await DirectMessage.create({ conversation: conversation._id, sender: req.user._id, content });
    await Conversation.updateOne({ _id: conversation._id }, { $set: { lastMessageAt: message.createdAt } });
    return res.status(201).json({ message: {
      id: String(message._id), conversationId: String(message.conversation),
      sender: { id: String(req.user._id), username: req.user.username }, content: message.content, createdAt: message.createdAt,
    } });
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
    const messageExists = await DirectMessage.exists({ _id: req.params.messageId, conversation: conversation._id });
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
    let conversations;
    let total = 0;
    if (validId(query)) {
      const found = await Conversation.findById(query).populate('participants', 'username avatarUrl').lean();
      conversations = found ? [found] : [];
      total = conversations.length;
    } else {
      const username = query.replace(/^@/, '').toLowerCase();
      if (!/^[a-z0-9_]{3,20}$/.test(username)) return fail(res, 422, 'Informe um @usuário ou ID de conversa válido.');
      const user = await User.findOne({ username }).select('_id').lean();
      const conversationFilter = user ? { participants: user._id } : { _id: null };
      [conversations, total] = await Promise.all([
        Conversation.find(conversationFilter).populate('participants', 'username avatarUrl')
          .sort({ lastMessageAt: -1, _id: -1 }).skip((page - 1) * pageSize).limit(pageSize).lean(),
        Conversation.countDocuments(conversationFilter),
      ]);
    }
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
    const messages = await readMessagePage(conversation._id, before);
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
    const reportMessages = await DirectMessage.find({ _id: { $in: reports.map((report) => report.message) } })
      .populate('sender', 'username').lean();
    const messagesById = new Map(reportMessages.map((message) => [String(message._id), message]));
    return res.json({ reports: reports.map((report) => ({
      id: String(report._id), reason: report.reason, details: report.details, status: report.status,
      createdAt: report.createdAt, reporter: report.reporter?.username,
      conversationId: String(report.conversation),
      message: messagesById.has(String(report.message)) ? {
        content: messagesById.get(String(report.message)).content,
        sender: messagesById.get(String(report.message)).sender?.username,
        createdAt: messagesById.get(String(report.message)).createdAt,
      } : null,
    })) });
  } catch (error) { return next(error); }
};
