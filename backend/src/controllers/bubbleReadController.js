const mongoose = require('mongoose');
const Bubble = require('../models/Bubble');
const BubbleArchive = require('../models/BubbleArchive');
const User = require('../models/User');
const { calculateBadges } = require('../utils/badgeUtils');
const { formatUserResponse } = require('../utils/formatUserResponse');
const { maskAnonymousBubbleAuthor, maskAnonymousBubbleAuthors, maskAnonymousCommentAuthor } = require('../utils/bubblePrivacy');
const { activeCycleCondition, withActiveCycle, withLiveRead } = require('../utils/bubbleLifecycle');
const { COMMENT_PAGE_SIZE, getBubbleCommentsPage } = require('../services/bubbleCommentQuery');

// ============================================================
// 6. BUSCAR BOLHA POR ID
// ============================================================
const buildParentChain = async (bubble, viewerId, includeHidden) => {
  const chain = [];
  let current = bubble;
  let depth = 0;
  
  while (current.parentBubble && depth < 5) {
    const visibilityFilter = includeHidden
      ? {}
      : {
        $or: [
          { isHiddenByModeration: { $ne: true } },
          ...(viewerId ? [{ author: viewerId }] : []),
        ],
      };
    const parent = await Bubble.findOne(withActiveCycle({ _id: current.parentBubble, ...visibilityFilter }))
      .populate('author', 'username displayName avatarUrl')
      .select('content author parentBubble createdAt isAnonymous isHiddenByModeration')
      .lean();
    if (!parent) break;
    chain.unshift(parent);
    current = parent;
    depth++;
  }
  return chain;
};

exports.getBubbleById = async (req, res, next) => {
  try {
    const bubble = await Bubble.findOne(withLiveRead({ _id: req.params.id }))
      .populate('author', 'username displayName avatarUrl')
      .select('-comments');

    const viewerId = req.user?._id;
    const viewerIsAuthor = bubble && String(bubble.author?._id || bubble.author) === String(viewerId);
    const includeHidden = req.user?.role === 'admin';
    if (
      !bubble ||
      bubble.diedAt ||
      bubble.expiresAt <= new Date() ||
      (bubble.isHiddenByModeration && !viewerIsAuthor && !includeHidden)
    ) {
      return res.status(404).json({ message: 'Bolha não encontrada ou já estourou.' });
    }

    const commentsPage = await getBubbleCommentsPage(bubble._id, 1, viewerId, includeHidden);
    if (!commentsPage) {
      return res.status(404).json({ message: 'Bolha não encontrada ou já estourou.' });
    }

    const bubbleResponse = maskAnonymousBubbleAuthor(bubble.toObject(), req.user?._id);
    bubbleResponse.comments = commentsPage.comments;
    bubbleResponse.commentsCount = commentsPage.commentsCount;
    bubbleResponse.commentsPage = commentsPage.page;
    bubbleResponse.commentsHasMore = commentsPage.hasMore;
    
    const parentChain = (await buildParentChain(bubble, viewerId, includeHidden)).map(
      (item) => maskAnonymousBubbleAuthor(item, req.user?._id)
    );
    const childVisibilityFilter = includeHidden
      ? {}
      : {
        $or: [
          { isHiddenByModeration: { $ne: true } },
          ...(viewerId ? [{ author: viewerId }] : []),
        ],
      };
    const childBubbles = (await Bubble.find({
      parentBubble: bubble._id,
      expiresAt: { $gt: new Date() },
      ...activeCycleCondition(),
      ...childVisibilityFilter,
    })
      .populate('author', 'username displayName avatarUrl')
      .select('-comments')
      .sort({ createdAt: -1 })
      .limit(10)
      .lean()).map((item) => maskAnonymousBubbleAuthor(item, req.user?._id));
      
    return res.json({ bubble: bubbleResponse, childBubbles, parentChain });
  } catch (error) {
    return next(error);
  }
};

exports.getBubbleComments = async (req, res, next) => {
  try {
    const parent = req.query.parentCommentId;
    if (parent !== undefined && parent !== 'root' &&
      (typeof parent !== 'string' || !/^[a-f\d]{24}$/i.test(parent))) {
      return res.status(400).json({ message: 'Comentário pai inválido.' });
    }
    const parentId = parent === undefined ? undefined
      : parent === 'root' ? null : new mongoose.Types.ObjectId(parent);
    const page = req.query.page === undefined ? 1 : Number(req.query.page);
    if (!Number.isSafeInteger(page) || page < 1 || page > Math.floor(Number.MAX_SAFE_INTEGER / COMMENT_PAGE_SIZE)) {
      return res.status(400).json({ message: 'Página de comentários inválida.' });
    }

    const bubble = await Bubble.findOne(withLiveRead({ _id: req.params.id }))
      .select('expiresAt diedAt author isHiddenByModeration')
      .lean();

    const viewerIsAuthor = bubble && String(bubble.author) === String(req.user?._id);
    const includeHidden = req.user?.role === 'admin';
    if (
      !bubble ||
      bubble.diedAt ||
      bubble.expiresAt <= new Date() ||
      (bubble.isHiddenByModeration && !viewerIsAuthor && !includeHidden)
    ) {
      return res.status(404).json({ message: 'Bolha não encontrada ou já estourou.' });
    }

    const commentsPage = await getBubbleCommentsPage(bubble._id, page, req.user?._id, includeHidden, parentId);
    if (!commentsPage) {
      return res.status(404).json({ message: 'Bolha não encontrada ou já estourou.' });
    }

    return res.json({
      success: true,
      ...commentsPage,
    });
  } catch (error) {
    return next(error);
  }
};

// O contexto é lido da mesma bolha e respeita a visibilidade de cada comentário.
exports.getBubbleComment = async (req, res, next) => {
  try {
    const bubble = await Bubble.findOne(withLiveRead({ _id: req.params.id }))
      .select('comments expiresAt diedAt author isAnonymous isHiddenByModeration').lean();
    const viewer = String(req.user?._id);
    const admin = req.user?.role === 'admin';
    if (!bubble || bubble.diedAt || bubble.expiresAt <= new Date() ||
      (bubble.isHiddenByModeration && String(bubble.author) !== viewer && !admin)) {
      return res.status(404).json({ message: 'Bolha não encontrada ou já estourou.' });
    }
    const visible = (bubble.comments || []).filter(c =>
      !c.isHiddenByModeration || admin || String(c.author) === viewer);
    const byId = new Map(visible.map(c => [String(c._id), c]));
    const comment = byId.get(req.params.commentId.toLowerCase());
    if (!comment) return res.status(404).json({ message: 'Comentário não encontrado.' });
    const ancestors = [];
    const seen = new Set([String(comment._id)]);
    let parent = comment.parentCommentId;
    while (parent && !seen.has(String(parent))) {
      seen.add(String(parent));
      const item = byId.get(String(parent));
      if (!item) break;
      ancestors.unshift(item);
      parent = item.parentCommentId;
    }
    const publicComment = ({ _id, author, text, createdAt, parentCommentId }) =>
      ({ _id, author, text, createdAt, parentCommentId: parentCommentId || null });
    const context = [comment, ...ancestors].map(publicComment);
    await Bubble.populate(context, { path: 'author', select: 'username' });
    const sanitized = context.map(item => maskAnonymousCommentAuthor(item, bubble, req.user?._id));
    return res.json({ comment: sanitized[0], ancestors: sanitized.slice(1) });
  } catch (error) {
    return next(error);
  }
};

// ============================================================
// 12. PERFIL DO USUÁRIO
// ============================================================
exports.getProfile = async (req, res, next) => {
  try {
    const user = await User.findById(req.user._id).select('-password').lean();
    if (!user) {
      return res.status(404).json({ message: 'Usuário não encontrado.' });
    }

    const activeBubbles = await Bubble.find(withActiveCycle({ author: req.user._id, expiresAt: { $gt: new Date() } }))
      .select('-comments')
      .sort({ expiresAt: 1 })
      .limit(50)
      .lean();
      
    const badges = calculateBadges(user);
    const hasLeakedBubble = activeBubbles.some(bubble => bubble.hasLeaked === true);
    
    return res.json({
        user: {
          ...formatUserResponse(user, hasLeakedBubble),
          receivedInteractions: await require('../services/profileInteractionHistory').safeReceivedProfileCounts(user._id),
          canChangeUsername: user.authProvider === 'google' && user.usernameChangeUsed !== true,
        },
      activeBubbles: maskAnonymousBubbleAuthors(activeBubbles, req.user._id),
      badges
    });
  } catch (error) {
    return next(error);
  }
};

// ============================================================
// 13. HISTÓRICO DE BOLHAS DE UM USUÁRIO
// ============================================================
exports.getUserBubbles = async (req, res, next) => {
  try {
    const userId = req.params.userId;
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, parseInt(req.query.limit, 10) || 20);
    const skip = (page - 1) * limit;

    const canSeeHidden = req.user?.role === 'admin' || String(req.user?._id) === String(userId);
    const visibilityQuery = {
      author: userId,
      isAnonymous: { $ne: true },
      ...(!canSeeHidden ? { isHiddenByModeration: { $ne: true } } : {}),
    };
    const now = new Date();
    const query = withActiveCycle({ ...visibilityQuery, expiresAt: { $gt: now } }, now);
    const bubbles = await Bubble.find(query)
      .populate('author', 'username')
      .select('-comments')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean();
      
    const [total, expiredCount, archivedOnly] = await Promise.all([
      Bubble.countDocuments(query),
      Bubble.countDocuments({ ...visibilityQuery, expiresAt: { $lte: now } }),
      BubbleArchive.aggregate([
        { $match: { ...visibilityQuery, author: new mongoose.Types.ObjectId(userId), expiredAt: { $lte: now } } },
        { $lookup: { from: Bubble.collection.name, localField: '_id', foreignField: '_id', as: 'source' } },
        { $match: { source: { $size: 0 } } }, { $count: 'count' },
      ]),
    ]);
    return res.json({
      page,
      totalPages: Math.ceil(total / limit),
      total,
      expiredCount: expiredCount + (archivedOnly[0]?.count || 0),
      bubbles: maskAnonymousBubbleAuthors(bubbles, req.user?._id),
    });
  } catch (error) {
    return next(error);
  }
};
