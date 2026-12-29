// ============================================================
// BOLHA - REDE SOCIAL EFÊMERA
// Arquivo: components/ErrorBoundary.jsx
// Propósito: Captura erros de renderização React e exibe fallback
// ============================================================

import { Component } from 'react';
import BrandMark from './BrandMark';

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch() {
    // Em produção, envia para serviço de error monitoring (Sentry, etc.)
    // Em desenvolvimento, loga no console para debug
    if (import.meta.env.DEV) {
      console.error('[ErrorBoundary] Falha ao renderizar a página.');
    }
    // TODO: Integrar com Sentry ou serviço similar em produção
    // Sentry.captureException(error, { extra: errorInfo });
  }

  handleReset = () => {
    // Força reload completo para limpar estado do React Query e hooks
    window.location.reload();
  };

  handleGoHome = () => {
    // Força navegação limpa — sem setState para evitar race condition
    window.location.href = '/feed';
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="app-loader">
          <section className="glass-card app-error__card space-y-6" role="alert">
            <BrandMark />

            <div>
              <h1 className="mb-2 text-xl font-semibold text-white">
                Não foi possível carregar esta página
              </h1>
              <p className="text-sm text-slate-400">
                Ocorreu um erro inesperado. Tente novamente ou volte ao feed.
              </p>
            </div>

            <div className="flex gap-3 justify-center">
              <button
                onClick={this.handleReset}
                className="btn-secondary"
              >
                Tentar novamente
              </button>
              <button
                onClick={this.handleGoHome}
                className="btn-primary"
              >
                Ir para o feed
              </button>
            </div>
          </section>
        </div>
      );
    }

    return this.props.children;
  }
}
