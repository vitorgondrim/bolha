const express = require('express');
const { protect } = require('../middlewares/authMiddleware');
const { limits } = require('../middlewares/rateLimitPerUser');
const controller = require('../controllers/directMessageController');

const router = express.Router();
router.use(protect);
router.get('/notice', controller.notice);
router.post('/notice/accept', controller.acceptNotice);
router.get('/conversations', controller.listConversations);
router.post('/conversations', limits.directMessage, controller.startConversation);
router.get('/conversations/:id/messages', limits.directMessage, controller.getMessages);
router.post('/conversations/:id/messages', limits.directMessage, controller.sendMessage);
router.post('/conversations/:id/messages/:messageId/reports', limits.directMessageReport, controller.reportMessage);

module.exports = router;
