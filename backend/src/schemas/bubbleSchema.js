// ============================================================
// BOLHA - REDE SOCIAL EFÊMERA
// Arquivo: src/schemas/bubbleSchema.js
// Propósito: Schema de validação Zod para Bolhas (Cópia local)
//
// NOTA: Este arquivo é uma cópia local de shared/schemas/bubbleSchema.js
// para garantir que o deploy no Render funcione independentemente
// da estrutura do monorepo. Ambos os arquivos devem ser mantidos
// em sincronia.
// ============================================================

const { z } = require('zod');

const bubbleSchema = z.object({
  title: z.string()
    .min(1, 'O titulo e obrigatorio')
    .max(60, 'Titulo: maximo 60 caracteres')
    .transform(val => val.trim()),

  content: z.string()
    .min(1, 'O pensamento nao pode estar vazio')
    .max(500, 'Maximo de 500 caracteres permitido')
    .refine(val => val.trim().length > 0, 'Nao pode ser apenas espacos')
    .transform(val => val.trim()),

  subject: z.string()
    .trim()
    .max(24, 'Assunto: maximo 24 caracteres')
    .refine(value => !value || (value.match(/\p{L}/gu) || []).length >= 2, 'Assunto: use pelo menos 2 letras')
    .optional()
    .transform(val => val?.trim() || undefined),

  location: z.object({
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180)
  }).optional(),

  // Aceita false de clientes antigos, mas nunca cria uma publicação anônima.
  isAnonymous: z.boolean().refine(value => !value, 'Novas bolhas são públicas e identificadas.').optional().default(false)
});

module.exports = { bubbleSchema };
