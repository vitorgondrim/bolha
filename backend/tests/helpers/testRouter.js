// ============================================================
// BOLHA - TEST HELPER: Lightweight Router Builder
// Builds an Express router for bubble routes WITHOUT the real
// rate limit or upload middlewares (which require Cloudinary/MongoDB).
// ============================================================

const express = require('express');
const bubbleController = require('../../src/controllers/bubbleController');
const moderationController = require('../../src/controllers/moderationController');
const { protect, optionalAuth } = require('../../src/middlewares/authMiddleware');
const { bubbleExistsAndAlive } = require('../../src/middlewares/bubbleMiddleware');
const { validateObjectIdParam } = require('../../src/middlewares/validateObjectIdParam');
const { uploadBubbleMedia } = require('../../src/middlewares/uploadMiddleware');
const { validateBubble } = require('../../src/middlewares/sanitizeInput');

// ─── Pass-through stubs ──────────────────────────────────────
const noOp = (req, res, next) => next();

/**
 * Creates a test-ready bubble router.
 * Uses real auth, upload, and bubble middleware while stubbing rate limits.
 */
function createTestBubbleRouter() {
  const router = express.Router();

  // Public / hybrid routes
  router.get('/', optionalAuth, (req, res, next) => req.user ? bubbleController.getAllBubbles(req, res, next) : bubbleController.getPublicMapBubbles(req, res, next));
  router.get('/leaked', protect, bubbleController.getLeakedBubbles);

  // Protected routes (stubbed rate limit; upload middleware is exercised)
  router.post('/', protect, noOp, uploadBubbleMedia, validateBubble, bubbleController.createBubble);
  router.get('/my', protect, bubbleController.getMyBubbles);
  router.get('/profile', protect, bubbleController.getProfile);
  router.get('/following', protect, bubbleController.getFollowingFeed);

  // Parameterized routes
  router.get('/user/:userId', validateObjectIdParam('userId', 'Usuário'), protect, bubbleController.getUserBubbles);
  router.get('/:id/comments', validateObjectIdParam('id', 'Bolha'), protect, bubbleController.getBubbleComments);
  router.post(
    '/:id/reports',
    protect,
    noOp,
    validateObjectIdParam('id', 'Bolha'),
    moderationController.createContentReport
  );
  router.get('/:id', validateObjectIdParam('id', 'Bolha'), protect, bubbleController.getBubbleById);
  router.delete('/:id', protect, bubbleExistsAndAlive, bubbleController.deleteBubble);

  // Interactions (stubbed rate-limit)
  router.patch('/:id/like', protect, noOp, bubbleExistsAndAlive, bubbleController.toggleLike);
  router.patch('/:id/dislike', protect, noOp, bubbleExistsAndAlive, bubbleController.toggleDislike);
  router.post('/:id/sopro', protect, noOp, bubbleExistsAndAlive, bubbleController.useSopro);
  router.post('/:id/comment', protect, noOp, noOp, bubbleExistsAndAlive, bubbleController.addComment);
  router.post('/:id/pop', protect, noOp, bubbleExistsAndAlive, bubbleController.popBubble);

  return router;
}

module.exports = { createTestBubbleRouter };
