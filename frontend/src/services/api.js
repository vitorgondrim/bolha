// ============================================================
// SERVIÇO: API (AXIOS)
// Configuração centralizada do cliente HTTP.
//
// Responsabilidades:
//   - Definir a URL base da API
//   - Enviar cookies httpOnly automaticamente (withCredentials)
//   - Timeout de 30 segundos para todas as requisições
//   - Interceptor de refresh token automático
//   - Fila de requisições durante o refresh (evita múltiplos refreshes)
//
// Fluxo do interceptor:
//   1. Requisição falha com 401 (token expirado)
//   2. Tenta renovar o token via POST /auth/refresh-token
//   3. Se sucesso: reexecuta a requisição original
//   4. Se falha: redireciona para /login
//   5. Requisições simultâneas: entram em fila e são resolvidas juntas
// ============================================================

import axios from 'axios';

// ============================================================
// CONFIGURAÇÃO DA API
// ============================================================

// URL base (lê do .env ou usa fallback local em desenvolvimento)
const envApiBaseUrl = typeof import.meta.env.VITE_API_BASE_URL === 'string'
  ? import.meta.env.VITE_API_BASE_URL.trim()
  : '';

// Em desenvolvimento nunca encaminhe o login para uma API remota por engano.
const localDevApi = (() => {
  if (!import.meta.env.DEV || !envApiBaseUrl) return null;
  try {
    const url = new URL(envApiBaseUrl);
    return ['localhost', '127.0.0.1'].includes(url.hostname) ? envApiBaseUrl : null;
  } catch { return null; }
})();
const rawApiBaseUrl = import.meta.env.DEV
  ? (localDevApi || 'http://localhost:5000/api')
  : envApiBaseUrl || null;

if (import.meta.env.PROD && !rawApiBaseUrl) {
  throw new Error(
    'VITE_API_BASE_URL não definido em produção. Defina-o no painel da Vercel para apontar para o backend, por exemplo: https://bolha-backend.onrender.com/api'
  );
}

let normalizedApiBaseUrl = (rawApiBaseUrl || '').trim();

// Validação: se ainda vazio em produção, erro
if (import.meta.env.PROD && !normalizedApiBaseUrl) {
  throw new Error(
    'VITE_API_BASE_URL está vazio após processamento em produção.'
  );
}

// Garante que termina com /api
if (normalizedApiBaseUrl && !normalizedApiBaseUrl.endsWith('/api')) {
  normalizedApiBaseUrl = normalizedApiBaseUrl.replace(/\/+$|\s+$/g, '');
  normalizedApiBaseUrl += '/api';
}

export const API_BASE_URL = normalizedApiBaseUrl;

// Logs de debug removidos — não expor informações de ambiente no client

const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 30000, // 30 segundos (evita requisições penduradas)
  withCredentials: true, // Envia cookies httpOnly automaticamente
  headers: {
    'Content-Type': 'application/json',
  },
});

// Axios serializa FormData como JSON se o cabeçalho global de JSON continuar
// ativo. Deixe o navegador definir multipart/form-data e o boundary do arquivo.
api.interceptors.request.use((config) => {
  if (typeof FormData !== 'undefined' && config.data instanceof FormData) {
    if (typeof config.headers?.delete === 'function') {
      config.headers.delete('Content-Type');
    } else if (config.headers) {
      delete config.headers['Content-Type'];
      delete config.headers['content-type'];
    }
  }
  return config;
});

// ============================================================
// INTERCEPTOR: REFRESH TOKEN AUTOMÁTICO
// ============================================================

// Estado do refresh (evita múltiplos refreshes simultâneos)
let isRefreshing = false;

// Fila de requisições que falharam enquanto o refresh está em andamento
let failedQueue = [];

/**
 * Processa a fila de requisições pendentes.
 * Se o refresh foi bem-sucedido, resolve todas.
 * Se falhou, rejeita todas.
 */
const processQueue = (error, token = null) => {
  failedQueue.forEach((prom) => {
    if (error) {
      prom.reject(error);
    } else {
      prom.resolve(token);
    }
  });
  failedQueue = [];
};

// ============================================================
// INTERCEPTOR DE RESPOSTA
// ============================================================
api.interceptors.response.use(
  // Sucesso: apenas retorna a resposta
  (response) => response,

  // Erro: tenta refresh token se for 401
  async (error) => {
    const originalRequest = error.config;
    const refreshEndpoint = '/auth/refresh-token';
    const originalRequestUrl = String(originalRequest?.url || '');
    const isRefreshRequest = originalRequestUrl.includes(refreshEndpoint);
    const isCredentialRequest = /(?:^|\/)auth\/(?:login|register)(?:[?#]|$)/.test(originalRequestUrl);

    // Só tenta refresh se:
    // - Erro for 401 (não autorizado)
    // - Não for a requisição de refresh (evita loop)
    // - Ainda não tentou refresh nesta requisição (_retry)
    // Se a requisição explicitamente pediu para pular redirecionamento de auth
    if (originalRequest?.skipAuthRedirect) {
      // Apenas rejeita sem tentar refresh ou redirecionar
      return Promise.reject(error);
    }

    if (
      error.response?.status === 401 &&
      !isRefreshRequest &&
      !isCredentialRequest &&
      !originalRequest._retry
    ) {
      // Se já está refrescando, entra na fila
      if (isRefreshing) {
        return new Promise((resolve, reject) => {
          failedQueue.push({ resolve, reject });
        })
          .then(() => {
            // Refresh concluído: reexecuta a requisição original
            return api(originalRequest);
          })
          .catch((err) => Promise.reject(err));
      }

      // Marca que já tentou refresh (evita loop)
      originalRequest._retry = true;
      isRefreshing = true;

      try {
        // Tenta renovar o token
        await api.post(refreshEndpoint);

        // Sucesso: resolve a fila e reexecuta a requisição
        processQueue(null);
        return api(originalRequest);
      } catch (refreshError) {
        // Falha: rejeita a fila e redireciona para login
        processQueue(refreshError, null);

        // Limpa o estado local e redireciona
        localStorage.removeItem('@Bolha:user');
        window.dispatchEvent(new Event('bolha:session-expired'));

        return Promise.reject(refreshError);
      } finally {
        isRefreshing = false;
      }
    }

    // Se não for 401, apenas rejeita o erro
    return Promise.reject(error);
  }
);

export default api;
