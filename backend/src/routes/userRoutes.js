// ============================================================
// BOLHA - REDE SOCIAL EFÊMERA
// Arquivo: src/routes/userRoutes.js
// ============================================================

const express = require('express');
const router = express.Router();
const userController = require('../controllers/userController');
const { protect, optionalAuth } = require('../middlewares/authMiddleware');
const { validateObjectIdParam } = require('../middlewares/validateObjectIdParam');

// 1. ROTAS ESTÁTICAS E ESPECÍFICAS
router.get('/me', protect, userController.getOwnProfile);
router.patch('/update', protect, userController.updateProfile);
router.get('/search', optionalAuth, userController.searchPublicUsers);

// 2. RELACIONAMENTOS
router.post('/follow/:id', protect, userController.toggleFollow);
router.post('/block/:id', protect, validateObjectIdParam('id', 'Usuário'), userController.blockUser);
router.delete('/block/:id', protect, validateObjectIdParam('id', 'Usuário'), userController.unblockUser);

// 3. ROTAS DINÂMICAS / PÚBLICAS
router.get('/profile-by-id/:id', optionalAuth, userController.getPublicProfileById);
router.get('/:username', optionalAuth, userController.getPublicProfile);

module.exports = router;
