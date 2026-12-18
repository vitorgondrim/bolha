// ============================================================
// PÁGINA: GOOGLE AUTH CALLBACK
// Rota: /auth/google/success
// ============================================================

import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import useAuth from '../hooks/useAuth';
import PublicLayout from '../components/layout/PublicLayout';
import { takeGoogleDestination } from '../utils/accessDestination';

export default function GoogleAuthCallback() {
  const navigate = useNavigate();
  const { user, revalidateAuth } = useAuth();
  const [validating, setValidating] = useState(true);
  const redirected = useRef(false);

  // Revalidar autenticação ao montar
  useEffect(() => {
    const validate = async () => {
      try {
        await revalidateAuth();
      } catch {
        // Erro silenciado — usuário será redirecionado para login
      } finally {
        setValidating(false);
      }
    };
    validate();
  }, [revalidateAuth, navigate]);

  // Redirecionar SOMENTE depois que a validação terminar
  useEffect(() => {
    if (validating || redirected.current) return;
    redirected.current = true;

    if (user) {
      navigate('/access', { replace: true, state: { authTransition: true, returnTo: takeGoogleDestination() } });
    } else {
      const destination = takeGoogleDestination();
      navigate(destination ? '/access?returnTo=' + encodeURIComponent(destination) : '/access', { replace: true });
    }
  }, [user, validating, navigate]);

  return (
    <PublicLayout actionLabel="Voltar ao início" actionTo="/">
      <section
        className="glass-card mx-auto w-full max-w-md p-8 text-center"
        role="status"
        aria-live="polite"
      >
        <p className="auth-kicker justify-center">Autenticação</p>
        <h1 className="mt-3 text-xl font-semibold text-white">Conectando sua conta</h1>
        <p className="mt-2 text-sm text-slate-400">Aguarde enquanto preparamos seu feed.</p>
        <div className="app-loader__orbit mx-auto mt-5" aria-hidden="true">
          <span />
        </div>
      </section>
    </PublicLayout>
  );
}
