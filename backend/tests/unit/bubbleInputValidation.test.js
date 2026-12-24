const express = require('express');
const request = require('supertest');
const { validateBubble } = require('../../src/middlewares/sanitizeInput');

const createValidationApp = () => {
  const app = express();
  app.use(express.json());
  app.post('/bubbles', validateBubble, (req, res) => res.status(201).json({ success: true }));
  return app;
};

describe('bubble creation input validation', () => {
  it('accepts a valid image URL and a free-form subject', async () => {
    const response = await request(createValidationApp())
      .post('/bubbles')
      .send({
        title: 'A ideia do bairro',
        content: 'Vamos transformar a praça em uma quadra comunitária.',
        subject: 'Esporte comunitário',
        mediaUrl: 'https://images.example.com/community-court.png',
      });

    expect(response.status).toBe(201);
  });

  it('rejects data URLs and non-image URLs before bubble creation', async () => {
    const app = createValidationApp();
    const payload = {
      title: 'Conteúdo externo',
      content: 'Texto válido.',
      mediaUrl: 'data:image/svg+xml,<svg onload=alert(1)>',
    };

    const response = await request(app).post('/bubbles').send(payload);

    expect(response.status).toBe(422);
    expect(response.body.errors.some(({ field }) => field === 'mediaUrl')).toBe(true);
  });

  it('rejects subjects longer than the configured limit', async () => {
    const response = await request(createValidationApp()).post('/bubbles').send({
      title: 'A ideia do bairro',
      content: 'Uma ideia válida.',
      subject: 'Esporte comunitário e vida nos bairros',
    });
    expect(response.status).toBe(422);
    expect(response.body.errors.some(({ field }) => field === 'subject')).toBe(true);
  });
});
