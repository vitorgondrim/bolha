import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Eye, EyeOff } from 'lucide-react';
import useAuth from '../hooks/useAuth';
import useToast from '../hooks/useToast';
import { API_BASE_URL } from '../services/api';

export default function AuthForm({ mode = 'login' }) {
  const isRegister = mode === 'register';
  const { login, register } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');

    if (isRegister && username.trim().length < 3) {
      setError('Usuário deve ter pelo menos 3 caracteres');
      return;
    }
    if (!email.includes('@')) {
      setError('Informe um e-mail válido');
      return;
    }
    if (password.length < 6) {
      setError('Senha deve ter pelo menos 6 caracteres');
      return;
    }

    setLoading(true);
    const result = isRegister
      ? await register(username, email, password)
      : await login(email, password);

    if (result.success) {
      navigate('/feed');
    } else {
      setError(result.message);
    }
    setLoading(false);
  };

  return (
    <section className="glass-card auth-card" aria-labelledby="auth-heading">
      <header className="auth-card__header">
        <p className="auth-kicker">Sua conta Bolha</p>
        <h2 id="auth-heading">{isRegister ? 'Criar Conta' : 'Entrar na Bolha'}</h2>
        <p className="mt-1 text-sm text-slate-400">
          {isRegister
            ? 'Crie seu perfil e participe das conversas.'
            : 'Acesse sua conta para continuar.'}
        </p>
      </header>

      {error && (
        <div className="badge-rose mb-5 w-full justify-center py-2" role="alert">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-3.5">
        {isRegister && (
          <div>
            <label className="auth-field-label" htmlFor="username">
              Nome de usuário
            </label>
            <input
              id="username"
              type="text"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              className="input-bubble"
              placeholder="ex: vitor_bolha"
              required
              autoComplete="username"
            />
          </div>
        )}

        <div>
          <label className="auth-field-label" htmlFor="email">
            E-mail
          </label>
          <input
            id="email"
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            className="input-bubble"
            placeholder="voce@exemplo.com"
            required
            autoComplete="email"
          />
        </div>

        <div>
          <label className="auth-field-label" htmlFor="password">
            Senha
          </label>
          <div className="relative">
            <input
              id="password"
              type={showPassword ? 'text' : 'password'}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="input-bubble pr-10"
              placeholder="••••••••"
              required
              autoComplete={isRegister ? 'new-password' : 'current-password'}
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              className="auth-password-toggle"
              aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
              aria-pressed={showPassword}
            >
              {showPassword
                ? <EyeOff size={17} aria-hidden="true" />
                : <Eye size={17} aria-hidden="true" />}
            </button>
          </div>
        </div>

        {!isRegister && (
          <div className="text-right">
            <button
              type="button"
              onClick={() => toast.info('Em breve!')}
              className="auth-text-button"
            >
              Esqueci a senha
            </button>
          </div>
        )}

        <button
          type="submit"
          disabled={loading}
          className="btn-primary auth-submit mt-2 w-full text-sm disabled:opacity-50"
        >
          {loading ? 'Aguarde...' : isRegister ? 'Criar conta' : 'Entrar'}
        </button>
      </form>

      <div className="relative my-6">
        <div className="divider-neon" />
        <div className="relative -mt-2.5 flex justify-center">
          <span className="auth-divider-label">ou</span>
        </div>
      </div>

      <button
        type="button"
        onClick={() => {
          window.location.href = `${API_BASE_URL}/auth/google`;
        }}
        className="btn-secondary inline-flex w-full items-center justify-center gap-3 text-sm"
      >
        <svg className="h-5 w-5" viewBox="0 0 24 24" aria-hidden="true">
          <path fill="currentColor" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
          <path fill="currentColor" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
          <path fill="currentColor" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
          <path fill="currentColor" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
        </svg>
        Continuar com Google
      </button>

      <p className="auth-terms">
        {isRegister ? 'Já tem uma conta? ' : 'Ainda não tem uma conta? '}
        <Link to={isRegister ? '/' : '/register'}>
          {isRegister ? 'Entrar' : 'Criar conta'}
        </Link>
      </p>
      <p className="auth-terms">
        Ao continuar, você aceita nossos <a href="#">Termos</a>.
      </p>
    </section>
  );
}
