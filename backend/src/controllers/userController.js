const User = require('../models/User');
const mongoose = require('mongoose');
const Bubble = require('../models/Bubble');
const Follow = require('../models/Follow');
const UserBlock = require('../models/UserBlock');
const Notification = require('../models/Notification');
const { calculateBadges } = require('../utils/badgeUtils');
const { resetDailySoprosIfNeeded } = require('../utils/soproUtils');
const { formatUserResponse } = require('../utils/formatUserResponse');
const { maskAnonymousBubbleAuthors } = require('../utils/bubblePrivacy');
const { createNotification } = require('../services/notificationService');
const { validateProfileUpdate } = require('../validations/profileValidation');
const logger = require('../utils/logger');

const escapeSearchRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

exports.searchPublicUsers = async (req, res, next) => {
  try {
    if (typeof req.query.q !== 'string') {
      return res.status(400).json({ message: 'O termo de busca deve ser texto.' });
    }
    const query = req.query.q.trim().replace(/^@/, '');
    if (query.length < 2) return res.json({ users: [] });
    if (query.length > 80) return res.status(422).json({ message: 'A busca deve ter no máximo 80 caracteres.' });

    const blockedIds = req.user?._id
      ? await UserBlock.distinct('blocked', { blocker: req.user._id })
      : [];
    const users = await User.find({
      username: new RegExp(escapeSearchRegex(query), 'i'),
      ...(req.user?._id ? { _id: { $ne: req.user._id, $nin: blockedIds } } : {}),
    })
      .select('_id username avatarUrl')
      .sort({ username: 1 })
      .limit(10)
      .lean();

    return res.json({ users });
  } catch (error) {
    return next(error);
  }
};

exports.getOwnProfile = async (req, res, next) => {
  try {
    const user = await User.findById(req.user._id).select('-password');
    if (!user) return res.status(404).json({ message: 'Usuário não encontrado.' });
    await resetDailySoprosIfNeeded(user);
    const activeBubbles = await Bubble.find({ author: req.user._id, expiresAt: { $gt: new Date() } }).select('-comments').sort({ expiresAt: 1 }).limit(50).lean();
    const badges = calculateBadges(user);
    const hasLeakedBubble = activeBubbles.some(b => b.hasLeaked === true);
    return res.json({
      user: formatUserResponse(user, hasLeakedBubble),
      activeBubbles: maskAnonymousBubbleAuthors(activeBubbles, req.user._id),
      badges,
    });
  } catch (error) { return next(error); }
};

exports.updateProfile = async (req, res, next) => {
  try {
    const validation = validateProfileUpdate(req.body);
    if (validation.error) return res.status(400).json({ message: validation.error });

    const user = await User.findByIdAndUpdate(
      req.user._id,
      { $set: validation.data },
      { returnDocument: 'after', runValidators: true }
    ).select('-password');
    if (!user) return res.status(404).json({ message: 'Usuário não encontrado.' });
    return res.json({ message: 'Perfil atualizado!', user: formatUserResponse(user) });
  } catch (error) { return next(error); }
};

exports.toggleFollow = async (req, res, next) => {
  try {
    const targetUserId = req.params.id;
    const myId = req.user._id;
    if (targetUserId === myId.toString()) return res.status(400).json({ message: 'Você não pode seguir a si mesmo.' });
    if (!mongoose.isValidObjectId(targetUserId)) {
      return res.status(400).json({ message: 'Usuário inválido.' });
    }

    const targetUser = await User.findById(targetUserId).select('_id followersCount');
    if (!targetUser) return res.status(404).json({ message: 'Usuário não encontrado.' });

    const relation = { follower: myId, following: targetUserId };
    const existingFollow = await Follow.findOne(relation).select('_id').lean();
    if (existingFollow) {
      const deletion = await Follow.deleteOne(relation);
      if (deletion.deletedCount === 0) {
        const [isFollowing, currentTarget] = await Promise.all([
          Follow.exists(relation),
          User.findById(targetUserId).select('followersCount').lean(),
        ]);
        return res.json({
          success: true,
          isFollowing: !!isFollowing,
          followerCount: currentTarget?.followersCount || 0,
        });
      }

      await User.findByIdAndUpdate(myId, { $inc: { followingCount: -1 } });
      const updatedTarget = await User.findByIdAndUpdate(targetUserId, { $inc: { followersCount: -1 } }, { returnDocument: 'after' });
      return res.json({ success: true, isFollowing: false, followerCount: updatedTarget?.followersCount || 0 });
    } else {
      try {
        await Follow.create(relation);
      } catch (error) {
        // O índice único pode vencer uma corrida entre dois pedidos de follow.
        if (error.code !== 11000) throw error;
        const currentTarget = await User.findById(targetUserId).select('followersCount').lean();
        return res.json({
          success: true,
          isFollowing: true,
          followerCount: currentTarget?.followersCount || 0,
        });
      }

      await User.findByIdAndUpdate(myId, { $inc: { followingCount: 1 } });
      const updatedTarget = await User.findByIdAndUpdate(targetUserId, { $inc: { followersCount: 1 } }, { returnDocument: 'after' });
      await createNotification(req.io, { recipient: targetUserId, sender: myId, type: 'follow', content: `👥 ${req.user.username} começou a seguir você!` });
      return res.json({ success: true, isFollowing: true, followerCount: updatedTarget?.followersCount || 0 });
    }
  } catch (error) { return next(error); }
};

exports.blockUser = async (req, res, next) => {
  try {
    const targetUserId = req.params.id;
    const blockerId = req.user._id;
    if (String(targetUserId) === String(blockerId)) {
      return res.status(400).json({ message: 'Você não pode ocultar seu próprio perfil.' });
    }

    const targetExists = await User.exists({ _id: targetUserId });
    if (!targetExists) return res.status(404).json({ message: 'Usuário não encontrado.' });

    try {
      await UserBlock.create({ blocker: blockerId, blocked: targetUserId });
    } catch (error) {
      if (error.code !== 11000) throw error;
    }

    return res.json({ success: true, isBlocked: true });
  } catch (error) {
    return next(error);
  }
};

exports.unblockUser = async (req, res, next) => {
  try {
    await UserBlock.deleteOne({ blocker: req.user._id, blocked: req.params.id });
    return res.json({ success: true, isBlocked: false });
  } catch (error) {
    return next(error);
  }
};

exports.getPublicProfile = async (req, res, next) => {
  try {
    // 🔥 Normaliza o parâmetro: pode ser username ou _id (fallback legado)
    let user;
    const param = req.params?.username?.toLowerCase().trim();
    if (!param) return res.status(400).json({ message: 'Parâmetro de usuário inválido.' });

    // Tenta buscar por username primeiro
    user = await User.findOne({ username: param }).select('-password');

    // Fallback: se não achou por username, tenta por _id (para compatibilidade)
    if (!user && /^[0-9a-fA-F]{24}$/.test(param)) {
      user = await User.findById(param).select('-password');
    }

    if (!user) return res.status(404).json({ message: 'Usuário não encontrado.' });
    
    // CORREÇÃO: Verificar se req.user existe antes de acessar req.user._id
    // O middleware optionalAuth não garante que req.user esteja definido
    const userId = req.user?._id || null;
    let isFollowingRelation = false;
    let isBlocked = false;
    if (userId) {
      [isFollowingRelation, isBlocked] = await Promise.all([
        Follow.exists({ follower: userId, following: user._id }),
        UserBlock.exists({ blocker: userId, blocked: user._id }),
      ]);
    }
    
    const canSeeHidden = req.user?.role === 'admin' || String(req.user?._id) === String(user._id);
    const bubbleQuery = {
      author: user._id,
      isAnonymous: { $ne: true },
      expiresAt: { $gt: new Date() },
      ...(!canSeeHidden ? { isHiddenByModeration: { $ne: true } } : {}),
    };
    const activeBubbles = await Bubble.find(bubbleQuery)
      .select('-comments').sort({ expiresAt: 1 }).limit(50).lean();
    const badges = calculateBadges(user);
    const hasLeakedBubble = activeBubbles.some(b => b.hasLeaked === true);
    return res.json({
      user: {
        ...formatUserResponse(user, hasLeakedBubble),
        isFollowing: !!isFollowingRelation,
        isBlocked: !!isBlocked,
      },
      activeBubbles: maskAnonymousBubbleAuthors(activeBubbles, req.user?._id),
      badges,
    });
  } catch (error) { return next(error); }
};

exports.getPublicProfileById = async (req, res, next) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) {
          return res.status(400).json({ message: 'Identificador de usuario invalido.' });
        }
        const user = await User.findById(req.params.id).select('-password');
        if (!user) return res.status(404).json({ message: 'Usuário não encontrado.' });
        const isBlocked = req.user?._id
          ? await UserBlock.exists({ blocker: req.user._id, blocked: user._id })
          : false;
        const canSeeHidden = req.user?.role === 'admin' || String(req.user?._id) === String(user._id);
        const bubbleQuery = {
          author: user._id,
          isAnonymous: { $ne: true },
          expiresAt: { $gt: new Date() },
          ...(!canSeeHidden ? { isHiddenByModeration: { $ne: true } } : {}),
        };
        const activeBubbles = await Bubble.find(bubbleQuery)
          .select('-comments').sort({ expiresAt: 1 }).limit(50).lean();
        const badges = calculateBadges(user);
        const hasLeakedBubble = activeBubbles.some(b => b.hasLeaked === true);
        return res.json({
          user: { ...formatUserResponse(user, hasLeakedBubble), isBlocked: !!isBlocked },
          activeBubbles: maskAnonymousBubbleAuthors(activeBubbles, req.user?._id),
          badges,
        });
    } catch (error) { return next(error); }
};
