const express = require('express');
const moderationController = require('../controllers/moderationController');
const verificationController = require('../controllers/verificationController');
const { protect } = require('../middlewares/authMiddleware');
const { requireAdmin } = require('../middlewares/requireAdmin');
const { validateObjectIdParam } = require('../middlewares/validateObjectIdParam');

const router = express.Router();

router.use(protect, requireAdmin);
router.get('/reports', moderationController.getContentReports);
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
