const Bubble = require('../models/Bubble');
const { maskAnonymousCommentAuthor } = require('../utils/bubblePrivacy');
const COMMENT_PAGE_SIZE = 20;

const getBubbleCommentsPage = async (bubbleId, page, viewerId, includeHidden = false, parentId = undefined) => {
  const commentConditions = [{ $ne: ['$$comment.isHiddenByModeration', true] }];
  if (viewerId) {
    commentConditions.push({ $eq: ['$$comment.author', { $literal: viewerId }] });
  }
  const commentsExpression = { $ifNull: ['$comments', []] };
  const visibilityExpression = includeHidden
    ? commentsExpression
    : {
      $filter: {
        input: commentsExpression,
        as: 'comment',
        cond: { $or: commentConditions },
      },
    };
  const visibleCommentsExpression = parentId === undefined ? visibilityExpression : {
    $filter: {
      input: visibilityExpression,
      as: 'comment',
      cond: parentId === null
        ? { $eq: [{ $ifNull: ['$$comment.parentCommentId', null] }, null] }
        : { $eq: ['$$comment.parentCommentId', { $literal: parentId }] },
    },
  };

  const [result] = await Bubble.aggregate([
    { $match: { _id: bubbleId, diedAt: null, $expr: { $gt: ['$expiresAt', '$$NOW'] } } },
    {
      $project: {
        author: 1,
        isAnonymous: 1,
        commentsCount: { $size: visibleCommentsExpression },
        comments: {
          $let: {
            vars: {
              visibleComments: visibleCommentsExpression,
              count: { $size: visibleCommentsExpression },
            },
            in: {
              $cond: [
                { $gt: ['$$count', (page - 1) * COMMENT_PAGE_SIZE] },
                {
                  $slice: [
                    '$$visibleComments',
                    { $max: [0, { $subtract: ['$$count', page * COMMENT_PAGE_SIZE] }] },
                    {
                      $min: [
                        COMMENT_PAGE_SIZE,
                        { $subtract: ['$$count', (page - 1) * COMMENT_PAGE_SIZE] },
                      ],
                    },
                  ],
                },
                [],
              ],
            },
          },
        },
      },
    },
  ]);

  if (!result) return null;

  const comments = await Bubble.populate(result.comments, {
    path: 'author',
    select: 'username',
  });

  return {
    comments: comments.map(comment => maskAnonymousCommentAuthor(comment, result, viewerId)),
    commentsCount: result.commentsCount,
    page,
    hasMore: result.commentsCount > page * COMMENT_PAGE_SIZE,
  };
};

module.exports = { COMMENT_PAGE_SIZE, getBubbleCommentsPage };
