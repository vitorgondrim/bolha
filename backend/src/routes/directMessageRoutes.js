const express = require('express');
const multer = require('multer');
const { protect } = require('../middlewares/authMiddleware');
const { limits } = require('../middlewares/rateLimitPerUser');
const controller = require('../controllers/directMessageController');
const { blockInLeanMode } = require('../config/experienceMode');

const messageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, callback) => {
    const allowed = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp']);
    callback(allowed.has(file.mimetype) ? null : new multer.MulterError('LIMIT_UNEXPECTED_FILE', file.fieldname), allowed.has(file.mimetype));
  },
});
const parseMessageMedia = (req, res, next) => messageUpload.single('media')(req, res, (error) => {
  if (!error) return next();
  if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({ message: 'A imagem deve ter até 5 MB.' });
  }
  if (error instanceof multer.MulterError) return res.status(400).json({ message: 'Envie uma imagem JPG, PNG, GIF ou WEBP.' });
  return next(error);
});

const router = express.Router();
router.use(protect);
router.get('/notice', controller.notice);
router.post('/notice/accept', controller.acceptNotice);
router.get('/people', limits.directMessageSearch, controller.searchEligiblePeople);
router.get('/unread-count', limits.directMessageSearch, controller.unreadCount);
router.get('/conversations', controller.listConversations);
router.post('/conversations', blockInLeanMode, limits.directMessage, controller.startConversation);
router.get('/conversations/:id/messages', limits.directMessage, controller.getMessages);
router.post('/conversations/:id/messages', blockInLeanMode, limits.directMessage, parseMessageMedia, controller.sendMessage);
router.post('/conversations/:id/messages/:messageId/open-once', limits.directMessage, controller.openOnceMessage);
router.post('/conversations/:id/messages/:messageId/close-once', limits.directMessage, controller.closeOnceMessage);
router.get('/conversations/:id/messages/:messageId/media', controller.getMessageMedia);
router.post('/conversations/:id/messages/:messageId/reports', limits.directMessageReport, controller.reportMessage);

module.exports = router;
