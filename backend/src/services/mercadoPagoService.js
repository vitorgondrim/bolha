const crypto = require('node:crypto');

const getCheckoutConfig = (frontendUrl) => {
  const webhookUrl = process.env.MERCADO_PAGO_WEBHOOK_URL;
  if (
    !process.env.MERCADO_PAGO_ACCESS_TOKEN
    || !process.env.MERCADO_PAGO_WEBHOOK_SECRET
    || !webhookUrl
    || !frontendUrl
  ) {
    const error = new Error('O provedor de pagamentos não está configurado no servidor.');
    error.code = 'MERCADO_PAGO_NOT_CONFIGURED';
    throw error;
  }

  try {
    const notificationUrl = new URL(webhookUrl);
    const frontend = new URL(frontendUrl);
    if (notificationUrl.protocol !== 'https:' || !['https:', 'http:'].includes(frontend.protocol)) {
      throw new Error('URL inválida.');
    }
    return { notificationUrl: notificationUrl.toString(), frontend };
  } catch {
    const error = new Error('As URLs de pagamento não estão configuradas corretamente.');
    error.code = 'MERCADO_PAGO_NOT_CONFIGURED';
    throw error;
  }
};

const parseSignatureHeader = (header) => {
  if (typeof header !== 'string') return {};
  return Object.fromEntries(
    header.split(',').map((part) => {
      const separatorIndex = part.indexOf('=');
      if (separatorIndex < 0) return ['', ''];
      return [
        part.slice(0, separatorIndex).trim(),
        part.slice(separatorIndex + 1).trim(),
      ];
    }).filter(([key, value]) => key && value)
  );
};

const validateMercadoPagoSignature = ({ signature, requestId, dataId, secret }) => {
  if (!secret) return { isValid: false, failureCategory: null };
  if (!signature) return { isValid: false, failureCategory: 'missing_field:x-signature' };
  if (!requestId) return { isValid: false, failureCategory: 'missing_field:x-request-id' };
  if (!dataId) return { isValid: false, failureCategory: 'missing_field:data.id' };

  const { ts, v1 } = parseSignatureHeader(signature);
  if (!ts || !v1 || !/^[a-f0-9]{64}$/i.test(v1)) {
    return { isValid: false, failureCategory: 'malformed_signature' };
  }

  const manifest = `id:${String(dataId).toLowerCase()};request-id:${requestId};ts:${ts};`;
  const expected = crypto.createHmac('sha256', secret).update(manifest).digest();
  const received = Buffer.from(v1, 'hex');
  const isValid = received.length === expected.length && crypto.timingSafeEqual(received, expected);
  return {
    isValid,
    failureCategory: isValid ? null : 'hmac_mismatch',
  };
};

const verifyMercadoPagoSignature = (input) => validateMercadoPagoSignature(input).isValid;

const mercadoPagoRequest = async (path, { method = 'GET', body, idempotencyKey } = {}) => {
  const accessToken = process.env.MERCADO_PAGO_ACCESS_TOKEN;
  if (!accessToken) {
    const error = new Error('O Mercado Pago não está configurado no servidor.');
    error.code = 'MERCADO_PAGO_NOT_CONFIGURED';
    throw error;
  }

  const response = await fetch(`https://api.mercadopago.com${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(idempotencyKey ? { 'X-Idempotency-Key': idempotencyKey } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(10000),
  });

  let responseBody;
  try {
    responseBody = await response.json();
  } catch {
    throw new Error(`O Mercado Pago retornou uma resposta inválida (HTTP ${response.status}).`);
  }

  if (!response.ok) {
    const error = new Error(`A solicitação ao Mercado Pago falhou (HTTP ${response.status}).`);
    error.code = 'MERCADO_PAGO_REQUEST_FAILED';
    error.status = response.status;
    throw error;
  }
  return responseBody;
};

const isMercadoPagoCheckoutUrl = (value) => {
  try {
    const url = new URL(value);
    const hostname = url.hostname.toLowerCase();
    return url.protocol === 'https:'
      && (
        hostname === 'mercadopago.com.br'
        || hostname.endsWith('.mercadopago.com.br')
        || hostname === 'mercadopago.com'
        || hostname.endsWith('.mercadopago.com')
      );
  } catch {
    return false;
  }
};

const createMercadoPagoPreference = (purchase, user, frontendUrl) => {
  const { notificationUrl, frontend } = getCheckoutConfig(frontendUrl);
  const amount = purchase.amountCents / 100;
  const backUrl = (result) => {
    const url = new URL('/wallet', frontend);
    url.searchParams.set('checkout', result);
    return url.toString();
  };

  return mercadoPagoRequest('/checkout/preferences', {
    method: 'POST',
    idempotencyKey: purchase._id.toString(),
    body: {
      items: [{
        id: `sopro-${purchase.pack}`,
        title: `Pacote Bolha: ${purchase.sopros} sopros`,
        quantity: 1,
        unit_price: amount,
        currency_id: 'BRL',
      }],
      payer: { email: user.email },
      external_reference: purchase.externalReference,
      notification_url: notificationUrl,
      back_urls: {
        success: backUrl('success'),
        pending: backUrl('pending'),
        failure: backUrl('failure'),
      },
      auto_return: 'approved',
      metadata: {
        purchase_type: 'sopro_credit',
        purchase_id: purchase._id.toString(),
        pack: purchase.pack,
      },
    },
  });
};

const getMercadoPagoPayment = (paymentId) => (
  mercadoPagoRequest(`/v1/payments/${encodeURIComponent(paymentId)}`)
);

module.exports = {
  getCheckoutConfig,
  verifyMercadoPagoSignature,
  validateMercadoPagoSignature,
  mercadoPagoRequest,
  isMercadoPagoCheckoutUrl,
  createMercadoPagoPreference,
  getMercadoPagoPayment,
};
