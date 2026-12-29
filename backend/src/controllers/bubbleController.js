// ============================================================
// BOLHA - REDE SOCIAL EFÊMERA
// Arquivo: controllers/bubbleController.js
// Propósito: Controle de Bolhas de Alta Performance e Resiliência (Sênior)
// ============================================================

const mongoose = require('mongoose');
const { getBubbleCommentsPage } = require('../services/bubbleCommentQuery');
const { receiptExpression, archiveBubbleReceipts, tryArchiveBubbleReceipts } = require('../services/profileInteractionHistory');
const Bubble = require('../models/Bubble');
const User = require('../models/User');
const { ContentReport } = require('../models/ContentReport');

const UserBlock = require('../models/UserBlock');
const Notification = require('../models/Notification');
const Wallet = require('../models/Wallet');
const { resetDailySoprosIfNeeded, DAILY_FREE_SOPROS, DAILY_VERIFIED_SOPROS } = require('../utils/soproUtils');


const logger = require('../utils/logger');
const { resolveMedia, claimMedia, releaseMedia } = require('../services/ownedMedia');
const { createNotification, createNotificationsBulk } = require('../services/notificationService');
const { OXYGEN } = require('../services/bubbleService');
const { confirmedLifetimeGain } = require('../utils/lifetimeGain');
const { bubbleSchema } = require('../schemas/bubbleSchema');
const { getVerificationTypes } = require('../services/verificationService');
const {
  maskAnonymousBubbleAuthor,
} = require('../utils/bubblePrivacy');
const { buildSubjectVector, findSimilarTopics, selectTopicMother } = require('../utils/topicMatching');
const {
  MAX_REMAINING_LIFETIME_MS,
  withActiveCycle,
  withLiveMutation,
} = require('../utils/bubbleLifecycle');

const LEAK_SCORE_THRESHOLD = parseInt(process.env.LEAK_SCORE_THRESHOLD, 10) || 12;
const LEAK_AUDIENCE_WAVE_SIZE = 20;
const LEAK_AUDIENCE_MAX_WAVES = 5;
const LEAK_AUDIENCE_COOLDOWN_MS = 2 * 60 * 1000;
const LEAK_AUDIENCE_CANDIDATE_LIMIT = 500;
const LIKE_LIFETIME_MS = 30 * 1000;
const COMMENT_LIFETIME_MS = 60 * 1000;
const getVitalityForExpiryChange = (deltaMs, now) => {
  const nextExpiresAt = { $add: ['$expiresAt', deltaMs] };
  const expiresAt = {
    $min: [
      { $add: [now, MAX_REMAINING_LIFETIME_MS] },
      { $max: [now, nextExpiresAt] },
    ],
  };
  const maxOxygen = { $ifNull: ['$maxOxygen', OXYGEN.MAX_DEFAULT] };
  const decayRate = { $divide: [maxOxygen, MAX_REMAINING_LIFETIME_MS / (60 * 60 * 1000)] };
  return {
    expiresAt,
    oxygenLevel: {
      $min: [
        maxOxygen,
        {
          $max: [
            0,
            {
                $multiply: [{ $divide: [{ $subtract: [expiresAt, now] }, 60 * 60 * 1000] }, decayRate],
            },
          ],
        },
      ],
    },
    oxygenDecayRate: decayRate,
    lastOxygenDecayCheck: now,
  };
};

const applyReactionToggle = async ({
  bubbleId,
  userId,
  reactionField,
  oppositeField,
  addExpirationMs,
}) => {
  const now = new Date();
  const bubble = await Bubble.findById(bubbleId).select(`${reactionField} expiresAt`);

  if (!bubble || bubble.expiresAt <= now) return null;

  const wasActive = bubble[reactionField].some(
    (reactionUserId) => reactionUserId.toString() === userId.toString()
  );
  const removeUser = (field) => ({
    $filter: {
      input: { $ifNull: [`$${field}`, []] },
      as: 'reactionUser',
      cond: { $ne: ['$$reactionUser', { $literal: userId }] },
    },
  });
  const reactionValue = wasActive
    ? removeUser(reactionField)
    : {
      $concatArrays: [
        { $ifNull: [`$${reactionField}`, []] },
        [{ $literal: userId }],
      ],
    };

  const updatedBubble = await Bubble.findOneAndUpdate(
    withLiveMutation({
      _id: bubbleId,
      expiresAt: { $gt: now },
      [reactionField]: wasActive ? userId : { $ne: userId },
    }, now),
    [{
      $set: {
        [reactionField]: reactionValue,
        [oppositeField]: wasActive
          ? { $ifNull: [`$${oppositeField}`, []] }
          : removeUser(oppositeField),
        ...(!wasActive && reactionField === 'likes' && {
          profileReceipts: receiptExpression('likes', { actor: userId, id: userId }),
        }),
        ...getVitalityForExpiryChange(wasActive ? -addExpirationMs : addExpirationMs, now),
      },
    }],
    { returnDocument: reactionField === 'likes' ? 'before' : 'after', updatePipeline: true }
  )
    .select('author likes dislikes sopros commentsCount hasLeaked topicGroupId createdAt expiresAt oxygenLevel isAnonymous')
    .exec();

  if (updatedBubble) {
    if (reactionField === 'likes') {
      const lifetimeAddedMs = wasActive ? 0 : confirmedLifetimeGain(updatedBubble.expiresAt, now, addExpirationMs);
      const after = await Bubble.findById(bubbleId)
        .select('author likes dislikes sopros commentsCount hasLeaked topicGroupId createdAt expiresAt oxygenLevel isAnonymous');
      return { bubble: after || updatedBubble, changed: true, wasActive, lifetimeAddedMs };
    }
    return { bubble: updatedBubble, changed: true, wasActive };
  }

  const currentBubble = await Bubble.findById(bubbleId)
    .select('author likes dislikes sopros commentsCount hasLeaked topicGroupId createdAt expiresAt')
    .lean();

  if (!currentBubble || currentBubble.expiresAt <= new Date()) return null;

  const isActive = (currentBubble[reactionField] || []).some(
    (reactionUserId) => reactionUserId.toString() === userId.toString()
  );
  return { bubble: currentBubble, changed: false, wasActive: isActive };
};

const reconcileTopicGroup = async (bubble) => {
  const now = new Date();
  const filter = withActiveCycle(bubble.topicGroupId
    ? { topicGroupId: bubble.topicGroupId, diedAt: null, expiresAt: { $gt: now }, isHiddenByModeration: { $ne: true } }
    : { _id: bubble._id, diedAt: null, expiresAt: { $gt: now }, isHiddenByModeration: { $ne: true } }, now);
  const [mother, aggregate] = await Promise.all([
    Bubble.findOne(filter).select('_id author isAnonymous subject topicGroupId').sort({ commentsCount: -1, createdAt: 1 }).lean(),
    Bubble.aggregate([
      { $match: filter },
      {
        $group: {
          _id: null,
          totalComments: {
            $sum: {
              $cond: [
                { $gt: [{ $ifNull: ['$commentsCount', 0] }, 0] },
                '$commentsCount',
                { $size: { $ifNull: ['$comments', []] } },
              ],
            },
          },
        },
      },
    ]),
  ]);
  if (!mother) return null;
  const totalComments = aggregate[0]?.totalComments || 0;

  if (bubble.topicGroupId) {
    await Bubble.updateMany(
      withLiveMutation({ topicGroupId: bubble.topicGroupId, _id: { $ne: mother._id } }),
      { $set: { parentBubble: mother._id, depthLevel: 1 } }
    );
    await Bubble.updateOne(
      withLiveMutation({ _id: mother._id }),
      { $set: { parentBubble: null, depthLevel: 0 } }
    );
  }

  return { mother, totalComments, filter };
};

const claimLeakAudienceWave = async (groupId, now = new Date()) => {
  const cooldownBefore = new Date(now.getTime() - LEAK_AUDIENCE_COOLDOWN_MS);
  const claim = await Bubble.findOneAndUpdate(
    withLiveMutation({
      _id: groupId,
      hasLeaked: true,
      $and: [
        { $or: [{ leakAudienceWavesSent: { $lt: LEAK_AUDIENCE_MAX_WAVES } }, { leakAudienceWavesSent: { $exists: false } }] },
        { $or: [{ lastLeakAudienceWaveAt: null }, { lastLeakAudienceWaveAt: { $lte: cooldownBefore } }] },
      ],
    }),
    {
      $inc: { leakAudienceWavesSent: 1 },
      $set: { lastLeakAudienceWaveAt: now },
    },
    { returnDocument: 'after' }
  ).select('_id').lean();
  return Boolean(claim);
};

const notifyOutsideTopicAudience = async ({ groupId, mother, io }) => {
  try {
    const now = new Date();
    if (!await claimLeakAudienceWave(groupId, now)) return 0;

    const membershipFilter = mother.topicGroupId
      ? { topicGroupId: groupId }
      : { _id: groupId };
    const [groupAuthors, previousNotifications] = await Promise.all([
      Bubble.distinct('author', membershipFilter),
      Notification.find({ type: 'leak', leakGroupKey: groupId }).select('recipient').lean(),
    ]);
    const excludedAuthors = [...new Set([
      ...groupAuthors.map((id) => id.toString()),
      mother.author.toString(),
    ])];
    const priorAudienceSize = previousNotifications.filter((notification) => (
      !excludedAuthors.includes(notification.recipient.toString())
    )).length;
    if (priorAudienceSize >= LEAK_AUDIENCE_WAVE_SIZE * LEAK_AUDIENCE_MAX_WAVES) return 0;
    const previouslyNotified = previousNotifications.map((notification) => notification.recipient.toString());
    const excludedIds = [...new Set([...excludedAuthors, ...previouslyNotified])]
      .map((id) => new mongoose.Types.ObjectId(id));

    const activeTopicBubbles = await Bubble.find(withActiveCycle({
      author: { $nin: excludedIds },
      subject: { $exists: true, $ne: mother.subject },
      diedAt: null,
      expiresAt: { $gt: now },
      isHiddenByModeration: { $ne: true },
    }, now))
      .select('author subject commentsCount createdAt')
      .sort({ commentsCount: -1, createdAt: -1 })
      .limit(LEAK_AUDIENCE_CANDIDATE_LIMIT)
      .lean();

    const recipients = [];
    const seenRecipients = new Set();
    for (const candidate of activeTopicBubbles) {
      const recipientId = candidate.author.toString();
      if (seenRecipients.has(recipientId)) continue;
      seenRecipients.add(recipientId);
      recipients.push(candidate.author);
      if (recipients.length >= LEAK_AUDIENCE_WAVE_SIZE) break;
    }
    if (!recipients.length) return 0;

    const blockedRelations = await UserBlock.find({
      $or: [
        { blocker: mother.author, blocked: { $in: recipients } },
        { blocker: { $in: recipients }, blocked: mother.author },
      ],
    }).select('blocker blocked').lean();
    const blockedIds = new Set(blockedRelations.map((relation) => (
      relation.blocker.toString() === mother.author.toString()
        ? relation.blocked.toString()
        : relation.blocker.toString()
    )));
    const safeRecipients = recipients.filter((recipient) => !blockedIds.has(recipient.toString()));
    const subject = mother.subject?.trim() || 'uma conversa';

    await createNotificationsBulk(io, safeRecipients.map((recipientId) => ({
      recipientId,
      type: 'leak',
      bubbleId: mother._id,
      leakGroupKey: groupId,
      isAnonymousBubble: mother.isAnonymous,
      content: `Uma conversa sobre “${subject}” está despertando curiosidade fora do seu assunto. Veja o que chamou atenção.`,
    })));
    return safeRecipients.length;
  } catch (error) {
    logger.warn('Falha ao distribuir um vazamento para outros assuntos.', { error: error.message });
    return 0;
  }
};

const checkForLeak = async (bubble, io, actorId, { allowExpansion = true } = {}) => {
  const group = await reconcileTopicGroup(bubble);
  if (!group) return;

  const { mother, totalComments, filter } = group;
  const score = totalComments * 3;
  const leakedGroupExists = await Bubble.exists({ ...filter, hasLeaked: true });
  if (!leakedGroupExists && score < LEAK_SCORE_THRESHOLD) return;

  let newlyLeaked = false;
  if (!leakedGroupExists) {
    const result = await Bubble.updateMany(
      withLiveMutation({ ...filter, hasLeaked: false }),
      { $set: { hasLeaked: true, leakAudienceWavesSent: 0, lastLeakAudienceWaveAt: null } }
    );
    newlyLeaked = result.modifiedCount > 0;
  }

  const groupId = bubble.topicGroupId || mother._id;
  if (newlyLeaked) {
    await User.findByIdAndUpdate(mother.author, { $inc: { timesLeaked: 1 } });
    await createNotification(io, {
      recipient: mother.author,
      type: 'leak',
      bubbleId: mother._id,
      leakGroupKey: groupId,
      isAnonymousBubble: mother.isAnonymous,
      content: `Sua conversa sobre “${mother.subject || 'um assunto'}” vazou para pessoas de outros temas após ${totalComments} comentários.`,
    });
    await notifyOutsideTopicAudience({ groupId, mother, io });
    if (io) {
      io.emit('bubble_leaked', {
        bubbleId: mother._id,
        topicGroupId: groupId,
        score,
        threshold: LEAK_SCORE_THRESHOLD,
      });
    }
    return;
  }

  if (!allowExpansion || !actorId) return;
  const actorIsInTopicGroup = await Bubble.exists({ ...filter, author: actorId, diedAt: null });
  if (!actorIsInTopicGroup) {
    await notifyOutsideTopicAudience({ groupId, mother, io });
  }
};

const updateSurvivorRecord = async (user, bubble) => {
  const ageInMinutes = (Date.now() - new Date(bubble.createdAt).getTime()) / (1000 * 60);
  const survivorRecord = Math.floor(ageInMinutes);
  if (survivorRecord > (user.maxBubbleLifeMinutes || 0)) {
    await User.findByIdAndUpdate(user._id, { $max: { maxBubbleLifeMinutes: survivorRecord } });
  }
};

// ============================================================
// 1. CRIAR BOLHA
// ============================================================
exports.createBubble = async (req, res, next) => {
  try {
    const { mediaUrl, mediaType, parentBubble } = req.body;

    const parsed = bubbleSchema.safeParse({
      title: req.body.title,
      content: req.body.content,
      subject: req.body.subject,
      isAnonymous: req.body.isAnonymous,
    });

    if (!parsed.success) {
      const errors = parsed.error.issues.map(i => ({
        field: i.path.join('.'),
        message: i.message,
      }));
      return res.status(422).json({ success: false, errors });
    }

    const { title, content, subject } = parsed.data;

    const createdAt = new Date();
    const bubbleId = new mongoose.Types.ObjectId();
    const bubbleData = {
      _id: bubbleId,
      title,
      subject: subject || 'Geral',
      content,
      author: req.user._id,
      isAnonymous: false,
      createdAt,
      expiresAt: new Date(createdAt.getTime() + OXYGEN.INITIAL_LIFETIME_HOURS * 60 * 60 * 1000),
      oxygenLevel: OXYGEN.MAX_DEFAULT * (OXYGEN.INITIAL_LIFETIME_HOURS / 48),
      subjectVector: buildSubjectVector({ subject: subject || 'Geral', title, content }),
    };
    
    // Verifica a mídia antes de qualquer atualização de agrupamento.
    let resolvedMedia;
    if (req.file?.mediaAssetId || mediaUrl) {
      if (!req.file?.mediaAssetId && typeof mediaUrl !== 'string') {
        return res.status(400).json({ message: 'Imagem inválida.' });
      }
      resolvedMedia = await resolveMedia({ owner: req.user._id,
        ...(req.file?.mediaAssetId ? { assetId: req.file.mediaAssetId } : { url: mediaUrl.trim() }) });
      bubbleData.mediaUrl = resolvedMedia.url;
      bubbleData.mediaType = req.file?.mediaAssetId
        ? (req.file.mimetype?.includes('gif') ? 'gif' : 'image')
        : (mediaType || (resolvedMedia.url.includes('.gif') ? 'gif' : 'image'));
    }
    
    if (parentBubble) {
      let current = await Bubble.findOne(withActiveCycle({
        _id: parentBubble,
        expiresAt: { $gt: new Date() },
      })).select('parentBubble topicGroupId createdAt').lean();
      if (!current) {
        return res.status(400).json({ message: 'Bolha mãe não encontrada ou já expirou.' });
      }

      let depthLevel = 1;
      const visited = new Set([current._id.toString()]);
      while (current.parentBubble) {
        if (depthLevel >= OXYGEN.MAX_DEPTH) {
          return res.status(400).json({ message: 'Profundidade máxima da hierarquia de bolhas excedida.' });
        }

        const ancestorId = current.parentBubble.toString();
        if (visited.has(ancestorId)) {
          return res.status(400).json({ message: 'Hierarquia da bolha inválida.' });
        }
        visited.add(ancestorId);

        current = await Bubble.findOne(withActiveCycle({ _id: ancestorId }))
          .select('parentBubble topicGroupId createdAt').lean();
        if (!current) {
          return res.status(400).json({ message: 'Hierarquia da bolha inválida.' });
        }
        depthLevel += 1;
      }

      bubbleData.parentBubble = parentBubble;
      bubbleData.depthLevel = depthLevel;
      const topicGroupId = current.topicGroupId || current._id;
      await Bubble.updateOne({ _id: current._id }, { $set: { topicGroupId } });
      await Bubble.updateMany(
        { parentBubble: current._id, topicGroupId: null, diedAt: null },
        { $set: { topicGroupId } }
      );
      bubbleData.topicGroupId = topicGroupId;
    } else {
      const keywords = bubbleData.subjectVector.map(({ keyword }) => keyword);
      const now = new Date();
      const candidates = await Bubble.find(withActiveCycle({
        parentBubble: null,
        diedAt: null,
        expiresAt: { $gt: now },
        $or: [
          { subject: bubbleData.subject },
          { 'subjectVector.keyword': { $in: keywords } },
        ],
      }, now))
        .select('_id topicGroupId subject title content subjectVector commentsCount hasLeaked createdAt')
        .sort({ commentsCount: -1, createdAt: 1 })
        .limit(100)
        .lean();

      const relatedTopics = findSimilarTopics(candidates, bubbleData);
      let mother = selectTopicMother(candidates, bubbleData);
      if (mother) {
        const relatedIds = relatedTopics.map((topic) => topic._id);
        let topicAlreadyLeaked = relatedTopics.some((topic) => topic.hasLeaked);
        const groupIds = [...new Set(relatedTopics.map((topic) =>
          String(topic.topicGroupId || topic._id)
        ))].map((id) => new mongoose.Types.ObjectId(id));
        const groupMembers = await Bubble.find(withActiveCycle({
          $or: [
            { topicGroupId: { $in: groupIds } },
            { _id: { $in: relatedIds } },
            { parentBubble: { $in: relatedIds } },
          ],
          diedAt: null,
          expiresAt: { $gt: now },
        }, now)).select('_id topicGroupId commentsCount hasLeaked createdAt').lean();

        if (groupMembers.length) {
          groupMembers.sort((a, b) =>
            (b.commentsCount || 0) - (a.commentsCount || 0) ||
            new Date(a.createdAt || 0) - new Date(b.createdAt || 0)
          );
          mother = groupMembers[0];
          topicAlreadyLeaked ||= groupMembers.some((member) => member.hasLeaked);
          const memberIds = groupMembers.map((member) => member._id);
          const topicGroupId = mother.topicGroupId || mother._id;
          await Bubble.updateMany(
            withLiveMutation({ _id: { $in: memberIds, $ne: mother._id } }),
            { $set: { topicGroupId, parentBubble: mother._id, depthLevel: 1 } }
          );
          await Bubble.updateOne(
            withLiveMutation({ _id: mother._id }),
            { $set: { topicGroupId, parentBubble: null, depthLevel: 0 } }
          );
          if (topicAlreadyLeaked) {
            await Bubble.updateMany(
              withLiveMutation({ _id: { $in: memberIds } }),
              { $set: { hasLeaked: true } }
            );
          }
        }

        bubbleData.parentBubble = mother._id;
        bubbleData.topicGroupId = mother.topicGroupId || mother._id;
        bubbleData.depthLevel = 1;
        bubbleData.hasLeaked = topicAlreadyLeaked;
      } else {
        bubbleData.topicGroupId = bubbleId;
      }
    }

    if (resolvedMedia) {
      bubbleData.mediaBinding = await claimMedia({ owner: req.user._id, asset: resolvedMedia.asset,
        targetType: 'bubble', targetId: bubbleId, field: 'media' });
    }
    let newBubble;
    try {
      newBubble = await Bubble.create(bubbleData);
    } catch (error) {
      if (error.name === 'ValidationError' || error.code === 11000) {
        await releaseMedia({ owner: req.user._id, binding: bubbleData.mediaBinding,
          targetType: 'bubble', targetId: bubbleId, field: 'media' }).catch(() => {});
      }
      throw error;
    }
    await User.findByIdAndUpdate(req.user._id, { $inc: { totalBubblesCreated: 1 } });
    
    const populated = await newBubble.populate('author', 'username displayName avatarUrl');
    const publicBubble = maskAnonymousBubbleAuthor(populated);
    
    if (req.io) {
      if (bubbleData.parentBubble) {
        req.io.to(bubbleData.parentBubble.toString()).emit('new_child_bubble', publicBubble);
      }
      req.io.emit('new_bubble', publicBubble);
    }
    
    return res.status(201).json({
      success: true,
      message: '💨 Ideia criada! Interações mantêm a conversa viva, até 48 horas restantes.',
      bubble: maskAnonymousBubbleAuthor(populated, req.user._id),
    });
  } catch (error) {
    if (error.code === 'MEDIA_NOT_ALLOWED') return res.status(403).json({ message: error.message });
    if (error.name === 'ValidationError') {
      return res.status(400).json({ errors: Object.values(error.errors).map(e => e.message) });
    }
    return next(error);
  }
};

// ============================================================
// 2. EXCLUIR BOLHA
// ============================================================
exports.deleteBubble = async (req, res, next) => {
  try {
    // CORREÇÃO: Usar req.params.id e req.bubbleMeta (definido pelo middleware) 
    // em vez de req.bubble (que não é definido pelo middleware bubbleExistsAndAlive)
    const bubbleId = req.params.id;
    const bubbleMeta = req.bubbleMeta;
    
    if (!bubbleMeta) {
      return res.status(404).json({ message: 'Bolha não encontrada.' });
    }
    
    if (bubbleMeta.author.toString() !== req.user._id.toString()) {
      return res.status(403).json({ message: 'Apenas o autor pode excluir esta bolha.' });
    }

    // Uma exclusão manual interrompida não bloqueia a bolha viva para sempre.
    // A exclusão anterior exige a marca exata e falha se ela tiver sido removida.
    await Bubble.updateOne({ _id: bubbleId, author: req.user._id,
      purgeStartedAt: { $lte: new Date(Date.now() - 10 * 60 * 1000) }, expiresAt: { $gt: new Date() },
    }, { $unset: { purgeStartedAt: '' } }, { timestamps: false });
    const purgeClaim = new Date();
    const claim = await Bubble.updateOne(withLiveMutation({
      _id: bubbleId, author: req.user._id, 'retentionHolds.0': { $exists: false },
    }), { $set: { purgeStartedAt: purgeClaim } }, { timestamps: false });
    if (!claim.matchedCount) return res.status(409).json({ message: 'Esta bolha está em processamento.' });
    try {
      if (await ContentReport.exists({ bubble: bubbleId, status: { $in: ['pending', 'in_review'] } })) {
        return res.status(409).json({ message: 'Esta bolha tem uma denúncia em análise.' });
      }
      await ContentReport.updateMany({ bubble: bubbleId, status: { $in: ['resolved', 'dismissed'] } }, {
        $unset: { targetTitle: '', targetContent: '', details: '', reviewNote: '' },
      });

      // Recupera o vínculo confiável antes de excluir a publicação.
      const bubbleData = await Bubble.findOne({ _id: bubbleId, author: req.user._id }).select('+mediaBinding').lean();
      const receiptCount = await archiveBubbleReceipts(bubbleId);
      const deletion = await Bubble.deleteOne({ _id: bubbleId, author: req.user._id, purgeStartedAt: purgeClaim,
        $expr: { $eq: [{ $size: { $ifNull: ['$profileReceipts', []] } }, receiptCount] } });
      if (!deletion.deletedCount) return res.status(409).json({ message: 'A bolha mudou. Tente excluir novamente.' });

      // Libera somente a referência desta publicação.
      try {
        await releaseMedia({ owner: req.user._id, binding: bubbleData?.mediaBinding,
          targetType: 'bubble', targetId: bubbleId, field: 'media' });
      } catch { logger.warn('Falha ao liberar mídia da bolha.', { category: 'media_reference' }); }

      if (req.io) req.io.emit('bubble_deleted', { bubbleId });
      return res.json({ success: true, message: 'Bolha excluída com sucesso.' });
    } finally {
      await Bubble.updateOne({ _id: bubbleId, purgeStartedAt: purgeClaim },
        { $unset: { purgeStartedAt: '' } }, { timestamps: false }).catch(() => {});
    }
  } catch (error) {
    return next(error);
  }
};

Object.assign(exports, require('./bubbleFeedController'), require('./bubbleReadController'));

// ============================================================
// 7. LIKE (TOGGLE ATÔMICO)
// ============================================================
exports.toggleLike = async (req, res, next) => {
  try {
    const bubbleId = req.params.id;
    const userId = req.user._id;

    const result = await applyReactionToggle({
      bubbleId,
      userId,
      reactionField: 'likes',
      oppositeField: 'dislikes',
      addExpirationMs: LIKE_LIFETIME_MS,
    });

    if (!result) {
      return res.status(410).json({ message: 'A bolha estourou antes da sua interação!' });
    }

    const { bubble: updatedBubble, changed, wasActive } = result;
    if (changed && !wasActive) await tryArchiveBubbleReceipts(bubbleId);
    const hasLiked = updatedBubble.likes.some(
      (reactionUserId) => reactionUserId.toString() === userId.toString()
    );

    if (changed) {
      await checkForLeak(updatedBubble, req.io, userId);
      await updateSurvivorRecord(req.user, updatedBubble);
    }

    if (changed && !wasActive && updatedBubble.author.toString() !== userId.toString()) {
      await createNotification(req.io, {
        recipient: updatedBubble.author,
        sender: userId,
        type: 'trending',
        bubbleId: updatedBubble._id,
        isAnonymousBubble: updatedBubble.isAnonymous,
        content: '❤️ Alguém curtiu sua bolha! +30 segundos de vida.'
      });
    }
    
    const updatePayload = {
      bubbleId: updatedBubble._id,
      likesCount: updatedBubble.likes?.length || 0,
      dislikesCount: updatedBubble.dislikes?.length || 0,
      expiresAt: updatedBubble.expiresAt,
      hasLeaked: updatedBubble.hasLeaked,
    };

    if (changed && req.io) req.io.to(updatedBubble._id.toString()).emit('bubble_updated', updatePayload);
    
    return res.json({
      message: changed
        ? (wasActive ? 'Like removido.' : '❤️ Curtida! +30 segundos de vida.')
        : (hasLiked ? 'Curtida já registrada.' : 'Like já removido.'),
      lifetimeAddedMs: result.lifetimeAddedMs || 0,
      ...updatePayload
    });
  } catch (error) {
    return next(error);
  }
};

// ============================================================
// 8. DISLIKE (TOGGLE ATÔMICO)
// ============================================================
exports.toggleDislike = async (req, res, next) => {
  try {
    const bubbleId = req.params.id;
    const userId = req.user._id;

    const result = await applyReactionToggle({
      bubbleId,
      userId,
      reactionField: 'dislikes',
      oppositeField: 'likes',
      addExpirationMs: -15 * 60 * 1000,
    });

    if (!result) {
      return res.status(410).json({ message: 'A bolha estourou antes do dislike!' });
    }

    const { bubble: updatedBubble, changed, wasActive } = result;
    const hasDisliked = updatedBubble.dislikes.some(
      (reactionUserId) => reactionUserId.toString() === userId.toString()
    );

    if (changed) {
      await checkForLeak(updatedBubble, req.io, userId, { allowExpansion: false });
      await updateSurvivorRecord(req.user, updatedBubble);
    }
    
    const updatePayload = {
      bubbleId: updatedBubble._id,
      likesCount: updatedBubble.likes?.length || 0,
      dislikesCount: updatedBubble.dislikes?.length || 0,
      expiresAt: updatedBubble.expiresAt,
      hasLeaked: updatedBubble.hasLeaked,
    };

    if (changed && req.io) req.io.to(updatedBubble._id.toString()).emit('bubble_updated', updatePayload);
    
    return res.json({
      message: changed
        ? (wasActive ? 'Dislike removido.' : '👎 Dislike aplicado. -15 minutos.')
        : (hasDisliked ? 'Dislike já registrado.' : 'Dislike já removido.'),
      ...updatePayload
    });
  } catch (error) {
    return next(error);
  }
};

// ============================================================
// 9. SOPRO (REFATORADO: OPERAÇÃO ATÔMICA VIA SERVICE LAYER)
// ============================================================
exports.useSopro = async (req, res, next) => {
  let usedDailySopro = false;
  let usedPurchasedSopro = false;
  let userCountersReserved = false;
  let soproCommitted = false;

  try {
    const bubbleId = req.params.id;
    const userId = req.user._id;

    // Validação de autor (regra de negócio estável, sem condição de corrida)
    const bubbleMeta = req.bubbleMeta;
    if (bubbleMeta.author.toString() === userId.toString()) {
      return res.status(400).json({ message: 'Você não pode usar sopro na sua própria bolha.' });
    }

    // ============================================================
    // FASE 1: RESETA CONTADOR DIÁRIO SE NECESSÁRIO
    // ============================================================
    const userDoc = req.user;
    if (!userDoc) {
      return res.status(404).json({ message: 'Usuário não encontrado.' });
    }
    await resetDailySoprosIfNeeded(userDoc);

    // ============================================================
    // FASE 2: DESCOBRE LIMITE DIÁRIO (considerando VIP da Wallet)
    // ============================================================
    let dailyLimit = DAILY_FREE_SOPROS;
    let applyVipMultiplier = false;
    let walletOxygenMultiplier = 1.0;

    try {
      const wallet = await Wallet.findOne({ user: userId }).lean();
      const isVipActive = wallet &&
        wallet.vipStatus !== 'none' &&
        wallet.vipExpiresAt &&
        new Date() <= new Date(wallet.vipExpiresAt);

      if (isVipActive) {
        dailyLimit = wallet.dailySoproLimit || DAILY_FREE_SOPROS;
        applyVipMultiplier = true;
        walletOxygenMultiplier = wallet.oxygenMultiplier || 1.0;
      }
    } catch (walletErr) {
      logger.warn('Falha ao buscar Wallet para limite VIP, usando padrao:', { userId, error: walletErr.message });
    }
    if (getVerificationTypes(userDoc).includes('purchased')) {
      dailyLimit = Math.max(dailyLimit, DAILY_VERIFIED_SOPROS);
    }

    // ============================================================
    // FASE 3: TENTATIVA ATÔMICA — Prioridade: Diário > Comprado
    // ============================================================

    // 3a. Tenta usar sopro diário (findOneAndUpdate com barreira $lt)
    let updatedUser = await User.findOneAndUpdate(
      {
        _id: userId,
        dailySoprosUsed: { $lt: dailyLimit },
      },
      {
        $inc: { dailySoprosUsed: 1, totalSoprosGiven: 1 },
      },
      { returnDocument: 'after' }
    );

    usedDailySopro = Boolean(updatedUser);
    userCountersReserved = usedDailySopro;

    // 3b. Com o limite diário esgotado, a Wallet é a única fonte do saldo comprado.
    if (!updatedUser) {
      usedPurchasedSopro = true;
      updatedUser = await User.findByIdAndUpdate(
        userId,
        { $inc: { totalSoprosGiven: 1 } },
        { returnDocument: 'after' }
      );
      userCountersReserved = Boolean(updatedUser);
    }

    // 3c. Se ambos falharam, retorna erro
    if (!updatedUser) {
      return res.status(404).json({ message: 'Usuário não encontrado.' });
    }

    // ============================================================
    // FASE 4: Usa o bubbleService.injectOxygen para injeção atômica
    // ============================================================
    const { injectOxygen } = require('../services/bubbleService');

    const injectionResult = await injectOxygen({
      bubbleId,
      userId,
      source: 'sopro',
      deductFromWallet: usedPurchasedSopro,
      applyVipMultiplier: applyVipMultiplier && usedPurchasedSopro,
      addToSoprosArray: true,
      reportLifetimeGain: true,
    });
    const updatedBubble = injectionResult?.bubble;

    // ─── CONFLICT / ERROR DETECTION ────────────────────────────
    if (!updatedBubble) {
      // Estorna os contadores do usuário (rollback)
      if (userCountersReserved) {
        await rollbackUserCounters(userId, usedDailySopro);
        userCountersReserved = false;
      }

      logger.warn('Sopro rejeitado — bolha morta ou ja soprada:', { userId, bubbleId });
      return res.status(409).json({
        message: 'Você já soprou nesta bolha ou ela não está mais ativa.',
        code: 'DUPLICATE_SOPRO',
      });
    }

    soproCommitted = true;
    await tryArchiveBubbleReceipts(bubbleId);

    // Determina a quantidade real de oxigênio injetada
    const soproMinutes = OXYGEN.SOPRO_LIFETIME_MINUTES * (
      applyVipMultiplier && usedPurchasedSopro ? walletOxygenMultiplier : 1
    );
    const oxygenAmount = Number(
      ((soproMinutes / 60) * (updatedBubble.oxygenDecayRate || OXYGEN.DECAY_RATE_DEFAULT)).toFixed(4)
    );

    // ============================================================
    // FASE 5: NOTIFICAÇÕES E EFEITOS SECUNDÁRIOS
    // ============================================================

    await createNotification(req.io, {
      recipient: bubbleMeta.author,
      sender: userId,
      type: 'sopro',
      bubbleId: bubbleId,
      isAnonymousBubble: bubbleMeta.isAnonymous,
      content: `💨 Sua bolha recebeu um sopro! Até +${soproMinutes} min de vida.`
    });

    const maxOxygen = updatedBubble.maxOxygen || OXYGEN.MAX_DEFAULT;
    const oxygenBeforeSopro = updatedBubble.oxygenLevel - oxygenAmount * (maxOxygen / OXYGEN.MAX_DEFAULT);
    const wasCritical = maxOxygen > 0 && (oxygenBeforeSopro / maxOxygen) * 100 <= 25;
    if (wasCritical && !updatedBubble.hasLeaked && userDoc) {
      await createNotification(req.io, {
        recipient: bubbleMeta.author,
        sender: userId,
        type: 'saved_from_expiry',
        bubbleId: bubbleId,
        isAnonymousBubble: bubbleMeta.isAnonymous,
        content: bubbleMeta.isAnonymous ? 'Sua bolha foi salva no último minuto!'
          : `🎉 MILAGRE! ${userDoc.username} salvou sua bolha no último minuto!`
      });
    }

    await checkForLeak(updatedBubble, req.io, userId);

    // Atualiza recorde de sobrevivência do autor
    const authorUser = await User.findById(bubbleMeta.author);
    if (authorUser) {
      await updateSurvivorRecord(authorUser, updatedBubble);
    }

    // ============================================================
    // FASE 6: RESPOSTA
    // ============================================================
    const soprosCount = updatedBubble.sopros?.length || 0;
    const updatePayload = {
      bubbleId: updatedBubble._id,
      soprosCount,
      oxygenLevel: updatedBubble.oxygenLevel,
      expiresAt: updatedBubble.expiresAt,
      hasLeaked: updatedBubble.hasLeaked,
      vipMultiplierApplied: applyVipMultiplier && usedPurchasedSopro,
    };

    const currentWallet = await Wallet.findOne({ user: userId }).select('balance').lean();

    if (req.io) req.io.to(updatedBubble._id.toString()).emit('bubble_updated', updatePayload);

    return res.json({
      success: true,
      lifetimeAddedMs: injectionResult.lifetimeAddedMs,
      message: usedPurchasedSopro
        ? `💨 Sopro VIP usado! Até +${soproMinutes} min de vida.`
        : `💨 Sopro usado! Até +${soproMinutes} min de vida.`,
      ...updatePayload,
      remainingDaily: Math.max(0, dailyLimit - (updatedUser.dailySoprosUsed || 0)),
      purchasedSopros: currentWallet?.balance || 0,
      dailySoprosUsed: updatedUser.dailySoprosUsed || 0,
    });
  } catch (error) {
    if (userCountersReserved && !soproCommitted) {
      await rollbackUserCounters(req.user?._id, usedDailySopro);
    }

    if (error.code === 'INSUFFICIENT_WALLET_BALANCE') {
      return res.status(400).json({ message: 'Sem sopros disponíveis. Compre mais!' });
    }
    if (error.code === 'SELF_SOPRO') {
      return res.status(400).json({ message: error.message });
    }
    if (error.code === 'LIFETIME_AT_CAP') {
      return res.status(409).json({ message: error.message, code: error.code });
    }

    logger.error('Erro no uso de sopro:', { userId: req.user?._id, bubbleId: req.params.id, error: error.message });
    return next(error);
  }
};

/**
 * Função auxiliar para estornar contadores do usuário em caso de rollback.
 */
const rollbackUserCounters = async (userId, usedDailySopro) => {
  if (!userId) return;
  try {
    const increments = { totalSoprosGiven: -1 };
    if (usedDailySopro) {
      increments.dailySoprosUsed = -1;
    }
    await User.findByIdAndUpdate(userId, { $inc: increments });
  } catch (rollbackErr) {
    logger.error('Falha no rollback de contadores do usuario:', { userId, error: rollbackErr.message });
  }
};

// ============================================================
// 10. COMENTÁRIO
// ============================================================
exports.addComment = async (req, res, next) => {
  try {
    const bubbleId = req.params.id; // CORRECAO: Usar req.params.id
    const { text, parentCommentId } = req.body;
    const userId = req.user._id;
    
    if (typeof text !== 'string' || !text.trim()) {
      return res.status(400).json({ message: 'Comentário não pode estar vazio.' });
    }
    if (text.trim().length > 280) {
      return res.status(422).json({ message: 'Comentário: máximo 280 caracteres.' });
    }
    if (parentCommentId != null &&
      (typeof parentCommentId !== 'string' || !/^[a-f\d]{24}$/i.test(parentCommentId))) {
      return res.status(400).json({ message: 'Comentário pai inválido.' });
    }
    const parentId = parentCommentId ? new mongoose.Types.ObjectId(parentCommentId) : null;

    const now = new Date();
    const commentObj = {
      _id: new mongoose.Types.ObjectId(),
      author: userId,
      text: text.trim(),
      createdAt: now,
      ...(parentId ? { parentCommentId: parentId } : {}),
    };
    const timeChange = COMMENT_LIFETIME_MS;
    const cooldownPath = `lastCommentAtByAuthor.${userId.toString()}`;
    const updatedBubble = await Bubble.findOneAndUpdate(
      withLiveMutation({
        _id: bubbleId,
        expiresAt: { $gt: now },
        ...(parentId ? { comments: { $elemMatch: { _id: parentId, isHiddenByModeration: { $ne: true } } } } : {}),
        $or: [
          { [cooldownPath]: { $exists: false } },
          { [cooldownPath]: { $lte: new Date(now.getTime() - 30000) } },
        ],
      }, now),
      [{
        $set: {
          comments: {
            $concatArrays: [
              { $ifNull: ['$comments', []] },
              [{ $literal: commentObj }],
            ],
          },
          profileReceipts: receiptExpression('comments', { actor: userId, id: commentObj._id }),
          commentsCount: {
            $add: [
              { $ifNull: ['$commentsCount', { $size: { $ifNull: ['$comments', []] } }] },
              1,
            ],
          },
          ...getVitalityForExpiryChange(timeChange, now),
          [cooldownPath]: { $literal: now },
        },
      }],
      { returnDocument: 'after', updatePipeline: true }
    )
      .select('author likes dislikes sopros commentsCount hasLeaked topicGroupId createdAt expiresAt oxygenLevel isAnonymous')
      .lean();

    if (!updatedBubble) {
      const activeBubble = await Bubble.exists(withActiveCycle({ _id: bubbleId, expiresAt: { $gt: now } }, now));
      if (!activeBubble) {
        return res.status(410).json({ message: 'A bolha estourou antes do envio do comentário!' });
      }
      if (parentId && !await Bubble.exists({
        _id: bubbleId,
        comments: { $elemMatch: { _id: parentId, isHiddenByModeration: { $ne: true } } },
      })) {
        return res.status(404).json({ message: 'Comentário pai não encontrado nesta bolha.' });
      }
      return res.status(429).json({ message: 'Aguarde 30 segundos para comentar novamente.' });
    }
    
    await tryArchiveBubbleReceipts(bubbleId);
    if (updatedBubble.author.toString() !== userId.toString()) {
      await createNotification(req.io, {
        recipient: updatedBubble.author,
        sender: userId,
        type: 'comment',
        bubbleId: updatedBubble._id,
        isAnonymousBubble: updatedBubble.isAnonymous,
        content: '💬 Comentaram na sua bolha! +1 minuto de vida.'
      });
    }
    
    await checkForLeak(updatedBubble, req.io, userId);
    await updateSurvivorRecord(req.user, updatedBubble);
    
    if (req.io) {
      req.io.to(updatedBubble._id.toString()).emit('bubble_updated', {
        bubbleId: updatedBubble._id,
        commentsCount: updatedBubble.commentsCount,
        expiresAt: updatedBubble.expiresAt,
        hasLeaked: updatedBubble.hasLeaked,
      });
    }

    const commentsPage = await getBubbleCommentsPage(updatedBubble._id, 1);
    if (!commentsPage) {
      return res.status(404).json({ message: 'Bolha não encontrada ou já estourou.' });
    }
    
    return res.status(201).json({
      success: true,
      message: 'Comentário adicionado! +1 minuto de vida.',
      comments: commentsPage.comments,
      commentsCount: commentsPage.commentsCount,
      commentsPage: commentsPage.page,
      commentsHasMore: commentsPage.hasMore,
      hasLeaked: updatedBubble.hasLeaked,
    });
  } catch (error) {
    return next(error);
  }
};

// ============================================================
// 10.5 ESTOURAR BOLHA (POP)
// ============================================================
exports.popBubble = async (req, res, next) => {
  try {
    const bubbleId = req.params.id; // CORRECAO: Usar req.params.id
    const userId = req.user._id;

    const bubble = await Bubble.findById(bubbleId);
    if (!bubble || bubble.diedAt || bubble.expiresAt <= new Date()) {
      return res.status(410).json({ message: 'Esta bolha já não existe para ser estourada.' });
    }

    const updatedBubble = await Bubble.findOneAndUpdate(
      withLiveMutation({ _id: bubbleId, poppedBy: { $ne: userId } }),
      {
        $addToSet: { poppedBy: userId },
        $inc: { popCount: 1 },
      },
      { returnDocument: 'after' }
    );

    if (!updatedBubble) {
      return res.status(400).json({ message: 'Você já estourou esta bolha!' });
    }

    if (req.io) {
      req.io.to(updatedBubble._id.toString()).emit('bubble_popped', {
        bubbleId: updatedBubble._id,
        popCount: updatedBubble.popCount
      });
    }

    return res.status(200).json({
      success: true,
      message: '💥 Bolha estourada!',
      popCount: updatedBubble.popCount
    });
  } catch (error) {
    return next(error);
  }
};
