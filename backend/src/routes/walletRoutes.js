const express = require('express');
const walletController = require('../controllers/walletController');
const { protect } = require('../middlewares/authMiddleware');

const router = express.Router();

router.get('/status', protect, walletController.getStatus);
router.post('/checkout', protect, walletController.createCheckout);

module.exports = router;
