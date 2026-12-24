const express = require('express');
const walletController = require('../controllers/walletController');
const { protect } = require('../middlewares/authMiddleware');
const { blockInLeanMode } = require('../config/experienceMode');

const router = express.Router();

router.get('/status', protect, walletController.getStatus);
router.post('/checkout', protect, blockInLeanMode, walletController.createCheckout);

module.exports = router;
