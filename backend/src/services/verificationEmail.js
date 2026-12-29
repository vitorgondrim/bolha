// Transactional email transport. No code or provider response is logged.
async function sendVerificationEmail(email, code) {
  const apiKey = process.env.BREVO_API_KEY;
  const sender = process.env.BREVO_SENDER_EMAIL;
  if (!apiKey || !sender) {
    const error = new Error('Email verification delivery is not configured');
    error.code = 'EMAIL_DELIVERY_UNAVAILABLE';
    throw error;
  }
  let response;
  try {
    response = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': apiKey, 'content-type': 'application/json', accept: 'application/json' },
    signal: AbortSignal.timeout(10000),
    body: JSON.stringify({
      sender: { name: 'Bolha', email: sender },
      to: [{ email }],
      subject: 'Confirme seu e-mail na Bolha',
      textContent: 'Seu código de confirmação da Bolha: ' + code + '. Expira em 10 minutos. Digite apenas na tela em que solicitou o código. Não compartilhe. Se você não solicitou, ignore este e-mail.',
    }),
    });
  } catch {
    const error = new Error('Email verification delivery failed');
    error.code = 'EMAIL_DELIVERY_UNAVAILABLE';
    throw error;
  }
  if (!response.ok) {
    const error = new Error('Email verification delivery failed');
    error.code = 'EMAIL_DELIVERY_UNAVAILABLE';
    throw error;
  }
}
module.exports = { sendVerificationEmail };
