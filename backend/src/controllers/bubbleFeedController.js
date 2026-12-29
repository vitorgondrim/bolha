const Bubble = require('../models/Bubble');
const User = require('../models/User');
const Follow = require('../models/Follow');
const { maskAnonymousBubbleAuthor, maskAnonymousBubbleAuthors } = require('../utils/bubblePrivacy');
const { escapeRegex, getBlockedAuthorIds, buildPublicBubbleQuery } = require('../utils/bubbleQueryUtils');
const { withActiveCycle } = require('../utils/bubbleLifecycle');

// ============================================================
// 3. FEED GERAL
// ============================================================
// A resposta anônima é uma lista explícita de campos para o mapa.
const publicMapSummary = (bubble) => ({
  _id: bubble._id,
  title: bubble.title,
  subject: bubble.subject,
  createdAt: bubble.createdAt,
  expiresAt: bubble.expiresAt,
  parentBubble: bubble.parentBubble || null,
  topicGroupId: bubble.topicGroupId || null,
  ...(!bubble.isAnonymous && bubble.author?.username ? { author: {
    username: bubble.author.username, displayName: bubble.author.displayName || '', avatarUrl: bubble.author.avatarUrl || null,
  } } : {}),
  commentsCount: Math.max(0, (bubble.commentsCount || 0) - (bubble.hiddenCommentsCount || 0)),
});

// Sugestões por comentários visíveis em bolhas públicas ainda ativas.
exports.getCommentedSubjects = async (req, res, next) => {
  try {
    const blocked = await getBlockedAuthorIds(req.user?._id);
    const subjects = await Bubble.aggregate([
      { $match: buildPublicBubbleQuery({}, blocked) },
      { $project: {
        label: { $trim: { input: { $ifNull: ['$subject', ''] } } },
        visible: { $max: [0, { $subtract: [
          { $ifNull: ['$commentsCount', { $size: { $ifNull: ['$comments', []] } }] },
          { $ifNull: ['$hiddenCommentsCount', 0] },
        ] }] },
      } },
      { $match: { label: { $ne: '' }, visible: { $gt: 0 } } },
      { $group: { _id: { $toLower: '$label' }, label: { $min: '$label' }, comments: { $sum: '$visible' } } },
      { $sort: { comments: -1, _id: 1 } },
      { $limit: 5 },
      { $project: { _id: 0, label: 1 } },
    ]);
    return res.json({ subjects: subjects.map(item => item.label) });
  } catch (error) {
    return next(error);
  }
};

exports.getPublicMapBubbles = async (req, res, next) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 20));
    if (req.query.q !== undefined && (typeof req.query.q !== 'string' || req.query.q.length > 80)) {
      return res.status(400).json({ message: 'Busca inválida.' });
    }
    if (req.query.subject !== undefined && (typeof req.query.subject !== 'string' || req.query.subject.length > 80)) {
      return res.status(400).json({ message: 'Tema inválido.' });
    }
    const search = (req.query.q || '').trim();
    const subject = (req.query.subject || '').trim();
    const now = new Date();
    const query = buildPublicBubbleQuery({
      expiresAt: { $gt: now },
      ...(subject ? { subject: new RegExp(`^${escapeRegex(subject)}$`, 'i') } : {}),
      ...(search
        ? { $or: [{ title: new RegExp(escapeRegex(search), 'i') }, { subject: new RegExp(escapeRegex(search), 'i') }] }
        : { parentBubble: null }),
    });
    const fields = '_id title subject createdAt expiresAt parentBubble topicGroupId commentsCount hiddenCommentsCount author isAnonymous';
    const [roots, total] = await Promise.all([
      Bubble.find(query).select(fields).populate('author', 'username displayName avatarUrl')
        .sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      Bubble.countDocuments(query),
    ]);
    const children = !search && roots.length
      ? await Bubble.find(buildPublicBubbleQuery({
          parentBubble: { $in: roots.map((bubble) => bubble._id) },
          expiresAt: { $gt: now },
        })).select(fields).populate('author', 'username displayName avatarUrl').sort({ createdAt: -1 }).lean()
      : [];
    const byParent = new Map();
    for (const child of children) {
      const key = String(child.parentBubble);
      if (!byParent.has(key)) byParent.set(key, []);
      byParent.get(key).push(publicMapSummary(child));
    }
    const bubbles = roots.map((bubble) => ({
      ...publicMapSummary(bubble),
      ...(!search ? { children: byParent.get(String(bubble._id)) || [] } : {}),
    }));
    const totalPages = Math.ceil(total / limit);
    return res.json({ page, totalPages, total, count: bubbles.length, bubbles, pagination: { page, limit, hasMore: page < totalPages } });
  } catch (error) {
    return next(error);
  }
};

exports.getAllBubbles = async (req, res, next) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const skip = (page - 1) * limit;
    const blockedAuthorIds = await getBlockedAuthorIds(req.user?._id);

    if (req.query.subject !== undefined) {
      if (typeof req.query.subject !== 'string') {
        return res.status(400).json({ message: 'O tema deve ser texto.' });
      }
      const subject = req.query.subject.trim();
      if (subject.length > 80) return res.status(422).json({ message: 'O tema deve ter no máximo 80 caracteres.' });
      if (!subject) return res.json({ page, totalPages: 0, total: 0, count: 0, bubbles: [], pagination: { page, limit, hasMore: false } });

      const query = buildPublicBubbleQuery({
        subject: new RegExp(`^${escapeRegex(subject)}$`, 'i'),
        expiresAt: { $gt: new Date() },
        diedAt: null,
      }, blockedAuthorIds);
      const [matches, total] = await Promise.all([
        Bubble.find(query)
          .populate('author', 'username displayName avatarUrl')
          .select('-comments')
          .sort({ createdAt: -1 })
          .skip(skip)
          .limit(limit)
          .lean(),
        Bubble.countDocuments(query),
      ]);
      const totalPages = Math.ceil(total / limit);
      return res.json({
        page,
        totalPages,
        total,
        count: matches.length,
        bubbles: maskAnonymousBubbleAuthors(matches, req.user?._id),
        pagination: { page, limit, hasMore: page < totalPages },
      });
    }

    if (req.query.q !== undefined) {
      if (typeof req.query.q !== 'string') {
        return res.status(400).json({ message: 'O termo de busca deve ser texto.' });
      }

      const rawSearch = req.query.q.trim();
      if (rawSearch.length > 80) {
        return res.status(422).json({ message: 'A busca deve ter no máximo 80 caracteres.' });
      }

      if (rawSearch) {
        const isAuthorSearch = rawSearch.startsWith('@');
        const searchTerm = isAuthorSearch ? rawSearch.slice(1).trim() : rawSearch;
        if (!searchTerm) return res.json({
          page, totalPages: 0, total: 0, count: 0, bubbles: [],
          pagination: { page, limit, hasMore: false },
        });

        const searchRegex = new RegExp(escapeRegex(searchTerm), 'i');
        const matchingAuthor = isAuthorSearch
          ? await User.findOne({ username: searchTerm.toLowerCase() }).select('_id').lean()
          : null;
        const query = buildPublicBubbleQuery({
          expiresAt: { $gt: new Date() },
          diedAt: null,
          ...(isAuthorSearch
            ? { author: matchingAuthor?._id || { $in: [] }, isAnonymous: { $ne: true } }
            : {
              $or: [
                { title: searchRegex },
                { content: searchRegex },
                { subject: searchRegex },
              ],
            }),
        }, blockedAuthorIds);
        const [matches, total] = await Promise.all([
          Bubble.find(query)
            .populate('author', 'username displayName avatarUrl')
            .select('-comments')
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limit)
            .lean(),
          Bubble.countDocuments(query),
        ]);
        const totalPages = Math.ceil(total / limit);
        return res.json({
          page,
          totalPages,
          total,
          count: matches.length,
          bubbles: maskAnonymousBubbleAuthors(matches, req.user?._id),
          pagination: { page, limit, hasMore: page < totalPages },
        });
      }
    }
    
    const query = buildPublicBubbleQuery(
      {
        expiresAt: { $gt: new Date() },
        parentBubble: null,
      },
      blockedAuthorIds
    );

    const rootBubbles = await Bubble.find(query)
      .populate('author', 'username displayName avatarUrl')
      .select('-comments') 
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean();

    const children = rootBubbles.length
      ? await Bubble.find(buildPublicBubbleQuery({
          parentBubble: { $in: rootBubbles.map((bubble) => bubble._id) },
          expiresAt: { $gt: new Date() },
        }, blockedAuthorIds))
          .populate('author', 'username displayName avatarUrl')
          .select('-comments')
          .sort({ commentsCount: -1, createdAt: -1 })
          .lean()
      : [];
    const childrenByParent = new Map();
    for (const child of children) {
      const parentId = child.parentBubble.toString();
      const group = childrenByParent.get(parentId) || [];
      group.push(maskAnonymousBubbleAuthor(child, req.user?._id));
      childrenByParent.set(parentId, group);
    }
    const bubbles = rootBubbles.map((bubble) => ({
      ...maskAnonymousBubbleAuthor(bubble, req.user?._id),
      children: childrenByParent.get(bubble._id.toString()) || [],
    }));
      
    const total = await Bubble.countDocuments(query);
    const totalPages = Math.ceil(total / limit);
    
    return res.json({
      page,
      totalPages,
      total,
      count: bubbles.length,
      bubbles,
      pagination: {
        page,
        limit,
        hasMore: page < totalPages,
      },
    });
  } catch (error) {
    return next(error);
  }
};

// ============================================================
// 4. FEED DE SEGUIDOS
// ============================================================
exports.getFollowingFeed = async (req, res, next) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const skip = (page - 1) * limit;

    const listFollowing = await Follow.find({ follower: req.user._id }).select('following').lean();
    const blockedAuthorIds = await getBlockedAuthorIds(req.user._id);
    const blockedAuthorIdSet = new Set(blockedAuthorIds.map((id) => String(id)));
    const followingIds = listFollowing
      .map((follow) => follow.following)
      .filter((userId) => !blockedAuthorIdSet.has(String(userId)));

    if (followingIds.length === 0) {
      return res.json({ page, totalPages: 0, total: 0, bubbles: [], message: "Você não segue ninguém ainda." });
    }

    const query = buildPublicBubbleQuery({
      author: { $in: followingIds },
      isAnonymous: { $ne: true },
      expiresAt: { $gt: new Date() },
      parentBubble: null
    }, blockedAuthorIds);

    const bubbles = await Bubble.find(query)
      .populate('author', 'username displayName avatarUrl')
      .select('-comments')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean();

    const total = await Bubble.countDocuments(query);
    return res.json({
      page,
      totalPages: Math.ceil(total / limit),
      total,
      count: bubbles.length,
      bubbles: maskAnonymousBubbleAuthors(bubbles, req.user?._id),
    });
  } catch (error) {
    return next(error);
  }
};

// ============================================================
// 5. MINHAS BOLHAS
// ============================================================
exports.getMyBubbles = async (req, res, next) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, parseInt(req.query.limit, 10) || 20);
    const skip = (page - 1) * limit;
    
    const query = withActiveCycle({ author: req.user._id });
    const bubbles = await Bubble.find(query)
      .populate('author', 'username displayName avatarUrl')
      .select('-comments')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean();
      
    const total = await Bubble.countDocuments(query);
    return res.json({
      page,
      totalPages: Math.ceil(total / limit),
      total,
      bubbles: maskAnonymousBubbleAuthors(bubbles, req.user._id),
    });
  } catch (error) {
    return next(error);
  }
};

// ============================================================
// 11. BOLHAS VAZADAS
// ============================================================
exports.getLeakedBubbles = async (req, res, next) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, parseInt(req.query.limit, 10) || 15);
    const skip = (page - 1) * limit;
    
    const blockedAuthorIds = await getBlockedAuthorIds(req.user?._id);
    const query = buildPublicBubbleQuery(
      { hasLeaked: true, expiresAt: { $gt: new Date() } },
      blockedAuthorIds
    );

    const leaked = await Bubble.find(query)
      .populate('author', 'username displayName avatarUrl')
      .select('-comments')
      .sort({ updatedAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean();
      
    const total = await Bubble.countDocuments(query);
    return res.json({
      page,
      totalPages: Math.ceil(total / limit),
      total,
      count: leaked.length,
      leaks: maskAnonymousBubbleAuthors(leaked, req.user?._id),
    });
  } catch (error) {
    return next(error);
  }
};

