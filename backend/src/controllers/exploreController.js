const Bubble = require('../models/Bubble');
const User = require('../models/User');
const UserBlock = require('../models/UserBlock');
const { buildPublicBubbleQuery, escapeRegex } = require('../utils/bubbleQueryUtils');

const PAGE_SIZE = 3;

exports.searchConstellation = async (req, res, next) => {
  try {
    const raw = req.query.q;
    if (typeof raw !== 'string' || raw.trim().length > 80 ||
      (req.query.theme !== undefined && (typeof req.query.theme !== 'string' || req.query.theme.length > 80))) {
      return res.status(400).json({ message: 'Busca inválida.' });
    }
    const q = raw.trim();
    const page = Number(req.query.page || 1);
    if (!Number.isSafeInteger(page) || page < 1 || page > 1000) return res.status(400).json({ message: 'Página inválida.' });
    if (!q || q === '@') return res.json({ people: [], bubbles: [], themes: [], hasMore: false });
    const theme = (req.query.theme || '').trim();
    const textOnly = req.query.scope === 'text';
    const handleSearch = q.startsWith('@') && !theme && !textOnly;
    const regex = new RegExp(escapeRegex(q), 'i');
    const usernameRegex = new RegExp(escapeRegex(q.replace(/^@/, '')), 'i');
    const relations = await UserBlock.find({ $or: [{ blocker: req.user._id }, { blocked: req.user._id }] })
      .select('blocker blocked').lean();
    const excluded = relations.map(row => String(row.blocker) === String(req.user._id) ? row.blocked : row.blocker);
    const skip = (page - 1) * PAGE_SIZE;
    const handleOwner = handleSearch ? await User.findOne({ username: new RegExp(`^${escapeRegex(q.slice(1))}$`, 'i'),
      _id: { $nin: excluded } }).select('_id').lean() : null;
    const base = buildPublicBubbleQuery({
      ...(handleSearch ? { author: handleOwner?._id || { $in: [] }, isAnonymous: { $ne: true } }
        : theme ? { subject: new RegExp(`^${escapeRegex(theme)}$`, 'i') }
        : { $or: [{ title: regex }, { content: regex }, ...(!textOnly ? [{ subject: regex }] : [])] }),
    }, excluded);
    const [peopleRows, bubbleRows, themeRows] = await Promise.all([
      theme || textOnly ? [] : User.find({ username: usernameRegex, _id: { $nin: excluded } })
        .select('_id username avatarUrl').sort({ username: 1, _id: 1 }).skip(skip).limit(PAGE_SIZE + 1).lean(),
      Bubble.find(base).select('_id title subject content mediaUrl mediaType expiresAt')
        .sort({ createdAt: -1, _id: 1 }).skip(skip).limit(PAGE_SIZE + 1).lean(),
      theme || textOnly || handleSearch ? [] : Bubble.aggregate([
        { $match: buildPublicBubbleQuery({ subject: regex }, excluded) },
        { $group: { _id: { $toLower: '$subject' }, label: { $min: '$subject' } } },
        { $sort: { _id: 1 } }, { $skip: skip }, { $limit: PAGE_SIZE + 1 },
      ]),
    ]);
    return res.json({
      people: peopleRows.slice(0, PAGE_SIZE).map(({ _id, username, avatarUrl }) => ({ _id, username, avatarUrl })),
      bubbles: bubbleRows.slice(0, PAGE_SIZE).map(({ _id, title, subject, content, mediaUrl, mediaType, expiresAt }) => ({
        _id, title, subject, preview: (content || '').slice(0, 120), mediaUrl, mediaType, expiresAt,
      })),
      themes: themeRows.slice(0, PAGE_SIZE).map(row => row.label).filter(Boolean),
      hasMore: [peopleRows, bubbleRows, themeRows].some(rows => rows.length > PAGE_SIZE),
    });
  } catch (error) { return next(error); }
};
