const express = require('express');
const moderationController = require('../controllers/moderationController');
const verificationController = require('../controllers/verificationController');
const directMessageController = require('../controllers/directMessageController');
const { protect } = require('../middlewares/authMiddleware');
const { requireAdmin } = require('../middlewares/requireAdmin');
const { validateObjectIdParam } = require('../middlewares/validateObjectIdParam');

const router = express.Router();

router.use(protect, requireAdmin);
router.post('/direct-messages/search', directMessageController.searchAdminConversations);
router.post('/direct-messages/:id/messages', directMessageController.getAdminMessages);
router.post('/direct-message-reports', directMessageController.getDirectMessageReports);
router.get('/reports', moderationController.getContentReports);
router.get('/reports/:id/evidence', validateObjectIdParam('id', 'Denúncia'), moderationController.getPendingReportEvidence);
router.patch(
  '/reports/:id',
  validateObjectIdParam('id', 'Denúncia'),
  moderationController.updateContentReport
);
router.get('/verifications', verificationController.searchUsers);
router.patch(
  '/verifications/:id',
  validateObjectIdParam('id', 'Usuário'),
  verificationController.updateNetworkVerification
);

module.exports = router;
