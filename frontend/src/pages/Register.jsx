import AuthForm from '../components/AuthForm';
import PublicLayout from '../components/layout/PublicLayout';

export default function Register() {
  return (
    <PublicLayout actionLabel="Entrar" actionTo="/">
      <section className="auth-layout">
        <aside className="auth-story">
          <span className="auth-kicker">Bolha · rede social efêmera</span>
          <h1>
            Chegue para a conversa.
            <span>Fique pelo que importa.</span>
          </h1>
          <p>
            Crie seu perfil para compartilhar ideias, encontrar pessoas e
            participar de conversas que crescem com a interação e acumulam até 48 horas restantes.
          </p>
        </aside>
        <AuthForm mode="register" />
      </section>
    </PublicLayout>
  );
}
