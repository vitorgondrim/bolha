const maskAnonymousBubbleAuthor = (bubble, viewerId) => {
  if (!bubble) return bubble;

  const bubbleData = typeof bubble.toObject === 'function' ? bubble.toObject() : bubble;
  const commentsCount = bubbleData.commentsCount ?? bubbleData.comments?.length ?? 0;
  const hiddenCommentsCount = bubbleData.hiddenCommentsCount || 0;
  let publicBubbleData = bubbleData;
  if (Object.prototype.hasOwnProperty.call(bubbleData, 'hiddenCommentsCount')) {
    publicBubbleData = { ...bubbleData };
    delete publicBubbleData.hiddenCommentsCount;
  }
  const bubbleWithVisibleCommentCount = hiddenCommentsCount
    ? { ...publicBubbleData, commentsCount: Math.max(0, commentsCount - hiddenCommentsCount) }
    : publicBubbleData;
  if (!bubbleData.isAnonymous) return bubbleWithVisibleCommentCount;

  const authorId = bubbleData.author?._id || bubbleData.author;
  const viewerIsAuthor = viewerId && authorId && String(viewerId) === String(authorId);
  const author = { username: 'Anônimo' };

  if (viewerIsAuthor) {
    author._id = authorId;
  }

  return { ...bubbleWithVisibleCommentCount, author };
};

const maskAnonymousBubbleAuthors = (bubbles, viewerId) => (
  bubbles.map((bubble) => maskAnonymousBubbleAuthor(bubble, viewerId))
);

module.exports = {
  maskAnonymousBubbleAuthor,
  maskAnonymousBubbleAuthors,
};
