const identity = value => value && String(value._id || value);
const pick = (source, keys) => Object.fromEntries(keys
  .filter(key => source[key] !== undefined)
  .map(key => [key, source[key]]));
const publicAuthor = author => {
  if (!author || typeof author !== 'object' || typeof author.toHexString === 'function') return author;
  return pick(author, ['_id', 'username', 'displayName', 'avatarUrl']);
};

const maskAnonymousCommentAuthor = (comment, bubble, viewerId) => {
  const source = typeof comment?.toObject === 'function' ? comment.toObject() : comment;
  if (!source) return source;
  const result = pick(source, ['_id', 'text', 'createdAt', 'parentCommentId', 'isHiddenByModeration']);
  result.author = publicAuthor(source.author);
  if (bubble?.isAnonymous && identity(source.author) === identity(bubble.author) &&
    identity(viewerId) !== identity(bubble.author)) result.author = { username: 'Anônimo' };
  return result;
};

const bubbleFields = [
  '_id', 'id', 'title', 'subject', 'content', 'mediaUrl', 'mediaType', 'expiresAt',
  'createdAt', 'updatedAt', 'cycleStartedAt', 'cycleExpiresAt', 'parentBubble',
  'topicGroupId', 'hasLeaked', 'isAnonymous', 'isHiddenByModeration', 'diedAt',
  'depthLevel', 'isOrphan', 'promotedFromChild', 'oxygenLevel', 'maxOxygen',
  'oxygenDecayRate', 'oxygenPercentage', 'isCritical', 'isDead', 'popCount',
  'commentsCount', 'likeCount', 'dislikeCount', 'soproCount', 'commentCount',
];

const maskAnonymousBubbleAuthor = (bubble, viewerId) => {
  if (!bubble) return bubble;
  const source = typeof bubble.toObject === 'function' ? bubble.toObject() : bubble;
  const result = pick(source, bubbleFields);
  if (source.author !== undefined) result.author = publicAuthor(source.author);
  if (source.hiddenCommentsCount) {
    result.commentsCount = Math.max(0, (source.commentsCount ?? source.comments?.length ?? 0) - source.hiddenCommentsCount);
    result.commentCount = result.commentsCount;
  }
  // Preserve counts and the current viewer's state without disclosing other accounts.
  for (const field of ['likes', 'dislikes', 'sopros', 'poppedBy']) {
    if (Array.isArray(source[field])) result[field] = source[field].map(id =>
      viewerId && identity(id) === identity(viewerId) ? id : null);
  }
  if (Array.isArray(source.comments)) {
    result.comments = source.comments.map(comment => maskAnonymousCommentAuthor(comment, source, viewerId));
  }
  if (source.isAnonymous) {
    result.author = { username: 'Anônimo' };
    if (viewerId && identity(source.author) === identity(viewerId)) result.author._id = source.author?._id || source.author;
  }
  return result;
};

const maskAnonymousBubbleAuthors = (bubbles, viewerId) =>
  bubbles.map(bubble => maskAnonymousBubbleAuthor(bubble, viewerId));

module.exports = { maskAnonymousCommentAuthor, maskAnonymousBubbleAuthor, maskAnonymousBubbleAuthors };
