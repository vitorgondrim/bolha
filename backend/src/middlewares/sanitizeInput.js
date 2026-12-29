// ============================================================
// BOLHA - REDE SOCIAL EFÊMERA
// Arquivo: middlewares/sanitizeInput.js
// Propósito: Blindagem e Sanitização Avançada de Payloads (Sênior)
// ============================================================

const { body, validationResult } = require('express-validator');
const validator = require('validator');
const normalizeEmail = require('../utils/normalizeEmail');

/**
 * Função Auxiliar Sênior (DRY): Centraliza a interceptação de erros do express-validator.
 * Formata os erros de maneira limpa para o frontend.
 */
const validateResultInterceptor = (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    // Retorna um status 422 (Unprocessable Entity) ou 400. 422 é semanticamente perfeito para erros de validação.
    return res.status(422).json({
      success: false,
      errors: errors.array().map(err => ({
        field: err.path,
        message: err.msg
      }))
    });
  }
  return next();
};

// ============================================================
// 1. VALIDAÇÃO: CRIAÇÃO DE BOLHA
// ============================================================
const validateBubble = [
  body('title')
    .trim()
    .notEmpty().withMessage('Título é obrigatório')
    .isLength({ max: 60 }).withMessage('Título: máximo 60 caracteres'),
  
    body('content')
    .trim()
    .notEmpty().withMessage('Conteúdo é obrigatório')
    .isLength({ max: 500 }).withMessage('Conteúdo: máximo 500 caracteres')
    .custom((value) => {
      if (!value || value.trim().length === 0) {
        throw new Error('Conteúdo não pode ser apenas espaços em branco');
      }
      return true;
    }),
  
  body('subject')
    .optional({ checkFalsy: true })
    .trim()
    .isLength({ max: 24 }).withMessage('Assunto: máximo 24 caracteres')
    .custom(value => (value.match(/\p{L}/gu) || []).length >= 2)
    .withMessage('Assunto: use pelo menos 2 letras'),
  
  body('mediaUrl')
    .optional({ checkFalsy: true })
    .trim()
    .isURL({ require_protocol: true }).withMessage('URL de mídia inválida')
    .custom((value) => {
      // Sênior: Regex seguro contra ataques ReDoS (Regex Denial of Service)
      const allowedDomainsAndExtensions = /^(https?:\/\/)?(i\.imgur\.com|media\d?\.giphy\.com|[\w-]+(\.[\w-]+)+)(\/[\w-./?%&=]*)?\.(jpg|jpeg|png|gif|webp)$/i;
      if (!allowedDomainsAndExtensions.test(value)) {
        throw new Error('Hospedagem de imagem ou formato de arquivo não permitido.');
      }
      return true;
    }),
  
  validateResultInterceptor
];

// ============================================================
// 2. VALIDAÇÃO: COMENTÁRIO
// ============================================================
const validateComment = [
  body('text')
    .trim()
    .notEmpty().withMessage('Comentário não pode estar vazio')
    .isLength({ max: 280 }).withMessage('Comentário: máximo 280 caracteres'),
  
  validateResultInterceptor
];

// ============================================================
// 3. VALIDAÇÃO: REGISTRO
// ============================================================
const validateRegister = [
  body('username')
    .trim()
    .notEmpty().withMessage('Username é obrigatório')
    .isLength({ min: 3, max: 20 }).withMessage('Username deve ter entre 3 e 20 caracteres')
    .matches(/^[a-zA-Z0-9_]+$/).withMessage('Username deve conter apenas letras, números e underlines (_)'),
  
  body('email')
    .trim()
    .notEmpty().withMessage('Email é obrigatório')
    .isEmail().withMessage('Por favor, insira um email válido')
    .customSanitizer(normalizeEmail), // Mantém a normalização igual nos fluxos locais e Google.

  // A senha só é recebida e definida na confirmação do código.
  validateResultInterceptor
];

const validateConfirmation = [
  body('email').trim().isEmail().withMessage('Informe um e-mail válido.').customSanitizer(normalizeEmail),
  body('code').isString().matches(/^\d{6}$/).withMessage('Informe o código de 6 dígitos.'),
  body('password')
    .custom((value) => {
      if (typeof value !== 'string' || !value || /\s/.test(value) || Buffer.byteLength(value, 'utf8') > 72) {
        throw new Error('Use uma senha sem espaços e com até 72 bytes.');
      }
      return true;
    })
    .isLength({ min: 6 }).withMessage('Senha deve ter no mínimo 6 caracteres')
    .matches(/^(?=.*[a-z])(?=.*\d)/i).withMessage('A senha deve conter pelo menos uma letra e um número'),
  
  validateResultInterceptor
];

const validateEmailRequest = [
  body('email').trim().isEmail().withMessage('Informe um e-mail válido.').customSanitizer(normalizeEmail),
  validateResultInterceptor
];

// ============================================================
// 4. VALIDAÇÃO: LOGIN
// ============================================================
const validateLogin = [
  body('email')
    .trim()
    .notEmpty().withMessage('E-mail ou @usuário é obrigatório')
    .customSanitizer((value) => {
      const identifier = value.toLowerCase();
      if (identifier.startsWith('@')) return identifier.slice(1);
      return identifier.includes('@') ? normalizeEmail(value) : identifier.replace(/^@/, '');
    })
    .custom((value) => {
      if (value.includes('@')) {
        if (!validator.isEmail(value)) throw new Error('E-mail inválido');
        return true;
      }
      if (!/^[a-z0-9_]{3,20}$/.test(value)) throw new Error('@usuário inválido');
      return true;
    }),
  
  body('password')
    .notEmpty().withMessage('Senha é obrigatória'),
  
  validateResultInterceptor
];

module.exports = {
  validateBubble,
  validateComment,
  validateRegister,
  validateConfirmation,
  validateEmailRequest,
  validateLogin
};
