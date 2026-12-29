const mongoose = require('mongoose');
const Bubble = require('../models/Bubble');
const { ContentReport, REPORT_REASONS, REPORT_STATUSES } = require('../models/ContentReport');
const { withLiveMutation } = require('../utils/bubbleLifecycle');

async function reserveReport(bubbleId, liveOnly) {
  const token = new mongoose.Types.ObjectId();
  const query = { _id: bubbleId, purgeStartedAt: null };
  const result = await Bubble.updateOne(liveOnly ? withLiveMutation(query) : query,
    { $addToSet: { retentionHolds: token } }, { timestamps: false });
  return result.matchedCount ? token : null;
}

async function releaseReport(bubbleId, token) {
  if (token) await Bubble.updateOne({ _id: bubbleId }, { $pull: { retentionHolds: token } }, { timestamps: false });
}

const applyModerationAction = async (report, action, moderatorId) => {
  if (action === 'none') return true;

  const isHidden = action === 'hide';
  const hiddenAt = isHidden ? new Date() : null;
  const hiddenBy = isHidden ? moderatorId : null;

  if (report.targetType === 'bubble') {
    const result = await Bubble.updateOne(
      { _id: report.bubble },
      { $set: { isHiddenByModeration: isHidden, hiddenAt, hiddenBy } }
    );
    return result.matchedCount > 0;
  }

  const bubble = await Bubble.findOne({
    _id: report.bubble,
    'comments._id': report.targetId,
  }).select('comments');
  const comment = bubble?.comments.id(report.targetId);
  if (!comment) return false;
  if (comment.isHiddenByModeration === isHidden) return true;

  const result = await Bubble.updateOne(
    {
      _id: report.bubble,
      comments: {
        $elemMatch: {
          _id: report.targetId,
          isHiddenByModeration: isHidden ? { $ne: true } : true,
        },
      },
    },
    {
      $set: {
        'comments.$.isHiddenByModeration': isHidden,
        'comments.$.hiddenAt': hiddenAt,
        'comments.$.hiddenBy': hiddenBy,
      },
      $inc: { hiddenCommentsCount: isHidden ? 1 : -1 },
    }
  );
  if (result.matchedCount > 0) return true;

  const updatedBubble = await Bubble.findOne({
    _id: report.bubble,
    'comments._id': report.targetId,
  }).select('comments');
  return updatedBubble?.comments.id(report.targetId)?.isHiddenByModeration === isHidden;
};

exports.createContentReport = async (req, res, next) => {
  let hold;
  try {
    const { targetType = 'bubble', targetId, reason, details = '' } = req.body || {};
    if (!['bubble', 'comment'].includes(targetType)) {
      return res.status(422).json({ message: 'Tipo de conteúdo inválido.' });
    }
    if (!REPORT_REASONS.includes(reason)) {
      return res.status(422).json({ message: 'Selecione um motivo válido para a denúncia.' });
    }
    if (typeof details !== 'string' || details.length > 500) {
      return res.status(422).json({ message: 'Os detalhes devem ter no máximo 500 caracteres.' });
    }
    if (targetType === 'comment' && !mongoose.isObjectIdOrHexString(targetId)) {
      return res.status(422).json({ message: 'Comentário inválido.' });
    }

    hold = await reserveReport(req.params.id, true);
    if (!hold) return res.status(404).json({ message: 'Conteúdo não encontrado ou já expirou.' });
    const bubble = await Bubble.findById(req.params.id)
      .select('title content author isAnonymous expiresAt diedAt comments');
    if (!bubble || bubble.expiresAt <= new Date() || bubble.diedAt) {
      return res.status(404).json({ message: 'Conteúdo não encontrado ou já expirou.' });
    }

    let reportTargetId = bubble._id;
    let reportTargetAuthor = bubble.author;
    let reportTargetContent = `${bubble.title}\n${bubble.content}`;
    if (targetType === 'comment') {
      const comment = bubble.comments.id(targetId);
      if (!comment) {
        return res.status(404).json({ message: 'Comentário não encontrado nesta bolha.' });
      }
      reportTargetId = comment._id;
      reportTargetAuthor = comment.author;
      reportTargetContent = comment.text;
    }

    try {
      const report = await ContentReport.create({
        reporter: req.user._id,
        targetType,
        targetId: reportTargetId,
        bubble: bubble._id,
        targetAuthor: reportTargetAuthor,
        targetTitle: bubble.title,
        targetContent: reportTargetContent,
        reason,
        details: details.trim(),
      });

      return res.status(201).json({
        success: true,
        message: 'Denúncia enviada para análise.',
        reportId: report._id,
      });
    } catch (error) {
      if (error.code === 11000) {
        return res.status(409).json({ message: 'Você já denunciou este conteúdo.' });
      }
      throw error;
    }
  } catch (error) {
    return next(error);
  } finally {
    await releaseReport(req.params.id, hold).catch(() => {});
  }
};

exports.getContentReports = async (req, res, next) => {
  try {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, Number.parseInt(req.query.limit, 10) || 20));
    const status = req.query.status || 'pending';
    if (!REPORT_STATUSES.includes(status)) {
      return res.status(400).json({ message: 'Status de denúncia inválido.' });
    }

    const query = { status };
    const [reports, total] = await Promise.all([
      ContentReport.find(query)
        .populate('reporter', 'username')
        .populate('targetAuthor', 'username')
        .populate('bubble', 'isAnonymous')
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      ContentReport.countDocuments(query),
    ]);

    return res.json({
      reports: reports.map(report => ({
        _id: report._id, targetType: report.targetType, status: report.status,
        reason: report.reason, moderationAction: report.moderationAction,
        createdAt: report.createdAt, reporter: report.reporter
          ? { username: report.reporter.username } : null,
        ...(['pending', 'in_review'].includes(status) ? {
          targetTitle: report.targetTitle, targetContent: report.targetContent, details: report.details,
          targetAuthor: !report.bubble || report.bubble.isAnonymous
            ? { username: 'Anônimo' } : report.targetAuthor ? { username: report.targetAuthor.username } : null,
        } : {}),
      })),
      page,
      total,
      totalPages: Math.ceil(total / limit),
    });
  } catch (error) {
    return next(error);
  }
};

// Evidência restrita à equipe enquanto a denúncia estiver aberta.
exports.getPendingReportEvidence = async (req, res, next) => {
  try {
    const report = await ContentReport.findOne({
      _id: req.params.id, status: { $in: ['pending', 'in_review'] },
    }).select('bubble targetType targetTitle targetContent').lean();
    if (!report) return res.status(404).json({ message: 'Evidência indisponível.' });
    const bubble = await Bubble.findById(report.bubble).select('mediaUrl mediaType').lean();
    if (!bubble) return res.status(404).json({ message: 'Evidência indisponível.' });
    res.set('Cache-Control', 'no-store');
    return res.json({ title: report.targetTitle, content: report.targetContent,
      ...(report.targetType === 'bubble' ? { mediaUrl: bubble.mediaUrl, mediaType: bubble.mediaType } : {}) });
  } catch (error) { return next(error); }
};

exports.updateContentReport = async (req, res, next) => {
  let hold;
  let bubbleId;
  try {
    const { status, reviewNote = '' } = req.body || {};
    if (!REPORT_STATUSES.includes(status)) {
      return res.status(422).json({ message: 'Status de revisão inválido.' });
    }
    if (typeof reviewNote !== 'string' || reviewNote.length > 500) {
      return res.status(422).json({ message: 'A observação deve ter no máximo 500 caracteres.' });
    }

    const report = await ContentReport.findById(req.params.id);
    if (!report) return res.status(404).json({ message: 'Denúncia não encontrada.' });
    bubbleId = report.bubble;
    hold = await reserveReport(bubbleId, false);
    if (!hold) return res.status(404).json({ message: 'Conteúdo já removido pela retenção.' });

    const action = req.body?.action ?? report.moderationAction;
    if (!['none', 'hide', 'restore'].includes(action)) {
      return res.status(422).json({ message: 'Ação de moderação inválida.' });
    }
    const targetUpdated = await applyModerationAction(report, action, req.user._id);
    if (!targetUpdated) {
      return res.status(404).json({ message: 'O conteúdo denunciado não está mais disponível.' });
    }

    const updatedReport = await ContentReport.findByIdAndUpdate(
      report._id,
      {
        $set: {
          status,
          moderationAction: action,
          reviewNote: reviewNote.trim(),
          reviewedBy: req.user._id,
          reviewedAt: new Date(),
        },
      },
      { returnDocument: 'after', runValidators: true }
    );

    return res.json({ success: true, report: { _id: updatedReport._id, status: updatedReport.status,
      moderationAction: updatedReport.moderationAction } });
  } catch (error) {
    return next(error);
  } finally {
    await releaseReport(bubbleId, hold).catch(() => {});
  }
};
