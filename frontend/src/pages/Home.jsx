// ============================================================
// PÁGINA: HOME (LANDING PAGE)
// Rota: /
//
// Página inicial para visitantes não autenticados.
// Layout único: apresentação e entrada na mesma página.
//
// Funcionalidades:
//   - Formulário de entrada e login Google na própria página inicial
//   - Cadastro disponível em uma página separada
//
// Design:
//   - Fundo escuro com gradientes radiais
//   - Card de ação com efeito vidro (backdrop-blur)
//   - Layout responsivo (split em desktop, empilhado em mobile)
// ============================================================

import { Link } from 'react-router-dom';
import { ArrowUpRight, Clock3, MessagesSquare } from 'lucide-react';
import PublicLayout from '../components/layout/PublicLayout';
import AuthForm from '../components/AuthForm';

// ============================================================
// COMPONENTE PRINCIPAL
// ============================================================
export default function Home() {
  return (
    <PublicLayout actionLabel="Criar conta" actionTo="/register">
      <section className="landing-layout">
        <div className="landing-copy">
          <p className="landing-kicker">
            <span className="landing-kicker__dot" aria-hidden="true" />
            Uma rede social feita para o presente
          </p>
          <h1 className="landing-title">
            O agora
            <br />
            merece
            <span>espaço.</span>
          </h1>
          <p className="landing-description">
            Compartilhe uma ideia, encontre pessoas com interesses em comum e
            participe de conversas que crescem com a interação e podem acumular até 48 horas restantes.
          </p>

          <div className="landing-actions">
            <Link to="/register" className="btn-primary">
              Criar conta
              <ArrowUpRight size={17} aria-hidden="true" />
            </Link>
          </div>

          <div className="landing-meta">
            <span><Clock3 size={15} aria-hidden="true" /> Até 48 horas restantes no contador</span>
            <span><MessagesSquare size={15} aria-hidden="true" /> Converse sem pressão para ficar</span>
          </div>
        </div>

        <div className="landing-visual">
          <AuthForm />
        </div>
      </section>
    </PublicLayout>
  );
}
