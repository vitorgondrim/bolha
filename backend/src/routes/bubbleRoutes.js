// ============================================================
// BOLHA - REDE SOCIAL EFÊMERA
// Arquivo: routes/bubbleRoutes.js
// Propósito: Orquestração de Fluxos, Interações e Linha do Tempo (Sênior)
// ============================================================

const express = require('express');
const router = express.Router();
const bubbleController = require('../controllers/bubbleController');
const { searchConstellation } = require('../controllers/exploreController');
const moderationController = require('../controllers/moderationController');

// Importação Cirúrgica de Middlewares de Segurança e Sessão
const { protect, optionalAuth } = require('../middlewares/authMiddleware');
const { bubbleExistsAndAlive } = require('../middlewares/bubbleMiddleware');
const { limits } = require('../middlewares/rateLimitPerUser');
const { validateBubble, validateComment } = require('../middlewares/sanitizeInput');
const { validateObjectIdParam } = require('../middlewares/validateObjectIdParam');

// Sênior: Importamos os wrappers tratados do Multer para evitar quebras brutas de disco
const { uploadBubbleMedia } = require('../middlewares/uploadMiddleware');

// ============================================================
// 1. ROTAS PÚBLICAS / HÍBRIDAS (Usa optionalAuth para ler estados de curtidas)
// ============================================================

// Feed Geral Vivo: Retorna as bolhas ativas mundiais. OpcionalAuth renderiza se o user curtiu ou não.
router.get('/', optionalAuth, (req, res, next) => (
  req.user ? bubbleController.getAllBubbles(req, res, next) : bubbleController.getPublicMapBubbles(req, res, next)
));
router.get('/commented-subjects', optionalAuth, bubbleController.getCommentedSubjects);
router.get('/explore-search', protect, searchConstellation);

// Feed de Vazadas: Bolhas de alta relevância que furaram a bolha temporal.
router.get('/leaked', protect, bubbleController.getLeakedBubbles);

// ============================================================
// 2. ROTAS PROTEGIDAS (Exigem Autenticação Obrigatória)
// ============================================================

// Criar Bolha: Rate Limiter -> Processamento de arquivo seguro com tratamento -> Validação -> Controller
router.post('/', protect, limits.bubbleCreation, uploadBubbleMedia, validateBubble, bubbleController.createBubble);

// Minhas Bolhas: Histórico de bolhas do próprio usuário (vivas e estouradas de até 7 dias)
router.get('/my', protect, bubbleController.getMyBubbles);

// Perfil do Usuário Logado: Dados consolidados e contadores de medalhas/emblemas
router.get('/profile', protect, bubbleController.getProfile);

// Feed de Seguidos: Sênior - Encaminhado para o Controller para manter as responsabilidades separadas!
router.get('/following', protect, bubbleController.getFollowingFeed);

// ============================================================
// 3. ROTAS COM PARÂMETRO DINÂMICO :id
// ⚠️ Nota de Engenharia: Posicionadas ao final para não colidir com caminhos estáticos.
// ============================================================

// Histórico Público de um Usuário: Permite ver as bolhas ativas de terceiros
router.get('/user/:userId', validateObjectIdParam('userId', 'Usuário'), protect, bubbleController.getUserBubbles);

// Comentários em páginas: evita carregar todo o histórico junto com cada bolha.
router.get('/:id/comments', validateObjectIdParam('id', 'Bolha'), protect, bubbleController.getBubbleComments);
router.get('/:id/comments/:commentId', validateObjectIdParam('id', 'Bolha'), validateObjectIdParam('commentId', 'Comentário'), protect, bubbleController.getBubbleComment);
router.post(
  '/:id/reports',
  protect,
  limits.report,
  validateObjectIdParam('id', 'Bolha'),
  moderationController.createContentReport
);

// Detalhe de uma Bolha específica: Traz a bolha e a página mais recente de comentários.
router.get('/:id', validateObjectIdParam('id', 'Bolha'), protect, bubbleController.getBubbleById);

// Exclusão de uma Bolha: Verifica se ela existe/está viva e deixa o controller validar o dono
router.delete('/:id', protect, bubbleExistsAndAlive, bubbleController.deleteBubble);

// ============================================================
// 4. INTERAÇÕES E ENGAJAMENTO (Protegidas + Rate Limit + Existência Lógica)
// ============================================================
router.patch('/:id/like', protect, limits.like, bubbleExistsAndAlive, bubbleController.toggleLike);
router.patch('/:id/dislike', protect, limits.like, bubbleExistsAndAlive, bubbleController.toggleDislike);
router.post('/:id/sopro', protect, limits.sopro, bubbleExistsAndAlive, bubbleController.useSopro);
router.post('/:id/comment', protect, limits.comment, validateComment, bubbleExistsAndAlive, bubbleController.addComment);

// Estourar Bolha: Interação direta entre usuários (Pop)
router.post('/:id/pop', protect, limits.pop, bubbleExistsAndAlive, bubbleController.popBubble);

module.exports = router;
