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

  isAnonymous: z.boolean().refine(value => !value, 'Novas bolhas são públicas e identificadas.').optional().default(false)
});

module.exports = { bubbleSchema };
