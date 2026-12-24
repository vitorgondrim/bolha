const express = require('express');
const verificationController = require('../controllers/verificationController');
const { protect } = require('../middlewares/authMiddleware');
const { blockInLeanMode } = require('../config/experienceMode');

const router = express.Router();

router.post('/webhook', verificationController.handleWebhook);
router.get('/status', protect, verificationController.getStatus);
router.post('/checkout', protect, blockInLeanMode, verificationController.createCheckout);
router.post('/cancel', protect, verificationController.cancelSubscription);

module.exports = router;
