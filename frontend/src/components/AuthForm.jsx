import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Eye, EyeOff } from 'lucide-react';
import useAuth from '../hooks/useAuth';
import api, { API_BASE_URL } from '../services/api';
import { rememberGoogleDestination } from '../utils/accessDestination';

export function GoogleAuthButton({ className = '', onError, preserveDestination = false }) {
  const [busy, setBusy] = useState(false);
  const start = async () => {
    if (busy) return;
    setBusy(true);
    try {
      if (!preserveDestination) rememberGoogleDestination();
      window.location.href = `${API_BASE_URL}/auth/google`;
    } catch (err) {
      onError?.(err.response?.data?.message || 'Não foi possível iniciar o login com Google.');
      setBusy(false);
    }
  };
  return (
    <button
      type="button"
      onClick={start}
      disabled={busy}
      className={`btn-secondary inline-flex items-center justify-center gap-3 text-sm ${className}`.trim()}
    >
      <svg className="h-5 w-5" viewBox="0 0 24 24" aria-hidden="true">
        <path fill="currentColor" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
        <path fill="currentColor" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
        <path fill="currentColor" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18v2.84C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
        <path fill="currentColor" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
      </svg>
      Continuar com Google
    </button>
  );
}

export default function AuthForm({ mode = 'login', onModeChange, onAuthenticated, authError = '', showGoogle = true, showLoginSignup = true, entryRegistration = false, inviteCode: sharedInvite, onInviteChange }) {
  const isRegister = mode === 'register';
  const compactRegistration = isRegister && entryRegistration;
  const registerField = (content) => compactRegistration ? <div className="home-register-input-shell">{content}</div> : content;
  const registerFieldClass = compactRegistration ? 'home-register-field-group' : 'home-auth-field';
  const { login, register, confirmRegistration } = useAuth();
  const navigate = useNavigate();
  const [username, setUsername] = useState('');
  const [localInvite, setLocalInvite] = useState('');
  const [inviteRequired, setInviteRequired] = useState(null);
  useEffect(() => {
    if (!isRegister) return undefined;
    let active = true;
    api.get('/auth/registration-policy').then(({ data }) => {
      if (active) setInviteRequired(data.inviteRequired !== false);
    }).catch(() => { if (active) setInviteRequired(true); });
    return () => { active = false; };
  }, [isRegister]);
  const inviteCode = sharedInvite ?? localInvite;
  const [email, setEmail] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [loginNotice, setLoginNotice] = useState('');
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [identifierFocused, setIdentifierFocused] = useState(false);
  const [stage, setStage] = useState('form');
  const [code, setCode] = useState('');
  const [stageNotice, setStageNotice] = useState('');
  const [deadline, setDeadline] = useState(null);
  const [clock, setClock] = useState(Date.now);
  const updateDeadline = (data) => {
    const now = Date.now();
    setClock(now);
    setDeadline(Number.isFinite(data.expiresInMs) ? {
      expires: now + data.expiresInMs, resend: now + (data.resendInMs || 0),
    } : null);
  };
  useEffect(() => {
    if (!deadline || !['register-code', 'recover-code'].includes(stage)) return undefined;
    const timer = window.setInterval(() => setClock(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [deadline, stage]);
  const secondsLeft = deadline ? Math.max(0, Math.ceil((deadline.expires - clock) / 1000)) : null;
  const resendSeconds = deadline ? Math.max(0, Math.ceil((deadline.resend - clock) / 1000)) : 0;
  const identifierLengthBand = identifier.length >= 52 ? 'wide' : identifier.length >= 34 ? 'medium' : identifier.length >= 22 ? 'small' : '';
  const clearFieldError = (field) => {
    setFieldErrors((current) => {
      if (!current[field]) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
    setLoginNotice('');
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');
    setFieldErrors({});
    setLoginNotice('');

    if (isRegister && username.trim().length < 3) {
      setError('Usuário deve ter pelo menos 3 caracteres');
      return;
    }
    if (isRegister && !email.includes('@')) {
      setError('Informe um e-mail válido');
      return;
    }
    if (!isRegister) {
      const nextErrors = {};
      if (!identifier.trim()) nextErrors.identifier = 'Informe seu e-mail ou usuário.';
      if (!password) nextErrors.password = 'Informe sua senha.';
      else if (password.length < 6) nextErrors.password = 'Use pelo menos 6 caracteres.';
      if (Object.keys(nextErrors).length) {
        setFieldErrors(nextErrors);
        return;
      }
    }
    if (isRegister && password.length < 6) {
      setError('Senha deve ter pelo menos 6 caracteres');
      return;
    }

    setLoading(true);
    if (onAuthenticated) sessionStorage.setItem('bolha-auth-pending', '1');
    const result = isRegister
      ? await register(username, email, inviteCode)
      : await login(identifier, password);

    if (result.success) {
      if (result.requiresEmailConfirmation) {
        updateDeadline(result);
        sessionStorage.removeItem('bolha-auth-pending');
        setPassword('');
        setStage('register-code');
        setStageNotice(result.message + ' Informe a senha novamente para confirmar.');
      } else if (onAuthenticated) {
        onAuthenticated();
      } else {
        navigate('/feed');
      }
    } else {
      sessionStorage.removeItem('bolha-auth-pending');
      if (!isRegister) {
        if (result.connectionError) {
          setLoginNotice('Não foi possível conectar ao Bolha. Verifique sua conexão e tente novamente.');
        } else if (result.credentialRejected) {
          setLoginNotice('E-mail, usuário ou senha incorretos.');
        } else {
          setLoginNotice(result.message || 'Não foi possível entrar agora. Tente novamente.');
        }
      } else {
        setError(result.message);
      }
    }
    setLoading(false);
  };

  const submitStage = async (event) => {
    event.preventDefault();
    setError('');
    setLoading(true);
    try {
      if (stage === 'recover-email') {
        const { data } = await api.post('/auth/request-recovery', { email });
        updateDeadline(data);
        setStage('recover-code');
        setPassword('');
        setStageNotice(data.message);
      } else if (stage === 'register-code') {
        if (onAuthenticated) sessionStorage.setItem('bolha-auth-pending', '1');
        const result = await confirmRegistration(email, code, password, inviteCode);
        if (!result.success) {
          sessionStorage.removeItem('bolha-auth-pending');
          setError(result.message);
        }
        else {
          if (onAuthenticated) onAuthenticated();
          else navigate('/feed');
        }
      } else {
        await api.post('/auth/confirm-recovery', { email, code, password });
        setStage('form');
        setPassword('');
        setCode('');
        setLoginNotice('Senha atualizada. Entre com a nova senha.');
      }
    } catch (err) {
      setError(err.response?.data?.message || err.response?.data?.errors?.[0]?.message || 'Não foi possível continuar agora.');
    } finally { setLoading(false); }
  };

  const resend = async () => {
    setError('');
    setLoading(true);
    try {
      const { data } = await api.post('/auth/resend-code', { email });
      updateDeadline(data);
      setCode('');
      setStageNotice(data.message);
    } catch (err) {
      if (Number.isFinite(err.response?.data?.retryAfterMs)) {
        const now = Date.now();
        setClock(now);
        setDeadline(current => ({ expires: current?.expires ?? now, resend: now + err.response.data.retryAfterMs }));
      }
      setError(err.response?.data?.message || 'Não foi possível reenviar o código.');
    }
    finally { setLoading(false); }
  };

  if (stage !== 'form') return (
    <section className="home-auth-form home-auth-form--verification" aria-labelledby="verification-heading">
      <header className="auth-card__header"><h2 id="verification-heading">{stage === 'recover-email' ? 'Recuperar acesso' : 'Confirmar e-mail'}</h2></header>
      {stageNotice && <p role="status">{stageNotice}</p>}
      {stage !== 'recover-email' && secondsLeft !== null && <p className="verification-time">
        {secondsLeft ? `Código válido por mais ${Math.floor(secondsLeft / 60)}min ${secondsLeft % 60}s.` : 'Código expirado. Solicite outro código.'}
      </p>}
      {error && <p role="alert" className="home-login-notice">{error}</p>}
      <form className="home-auth-fields" onSubmit={submitStage}>
        {stage === 'recover-email' ? <div className="home-auth-field"><label className="auth-field-label" htmlFor="recovery-email">E-mail</label>
          <input className="input-bubble" id="recovery-email" type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} /></div> : <>
          <div className="home-auth-field"><label className="auth-field-label" htmlFor="verification-code">Código de 6 dígitos</label>
            <input className="input-bubble" id="verification-code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required value={code}
              onPaste={e => { const digits = e.clipboardData.getData('text').replace(/\D/g, ''); if (digits.length === 6) { e.preventDefault(); setCode(digits); } }}
              onChange={e => setCode(e.target.value.replace(/\D/g, ''))} /></div>
          <div className="home-auth-field"><label className="auth-field-label" htmlFor="new-password">{stage === 'recover-code' ? 'Nova senha' : 'Senha'}</label>
            <input className="input-bubble" id="new-password" type="password" autoComplete="new-password" minLength={6} required value={password} onChange={e => setPassword(e.target.value)} /></div>
        </>}
        <button className="btn-primary auth-submit" disabled={loading}>{stage === 'recover-email' ? 'Enviar código' : 'Confirmar'}</button>
      </form>
      {stage !== 'recover-email' && <button type="button" disabled={loading || resendSeconds > 0} onClick={resend}>
        {resendSeconds ? `Reenviar código em ${resendSeconds}s` : 'Reenviar código'}</button>}
      <button type="button" onClick={() => { setStage('form'); setError(''); setCode(''); setStageNotice(''); }}>Voltar</button>
    </section>
  );

  return (
    <section className="home-auth-form" aria-labelledby="auth-heading">
      <header className="auth-card__header">
        {isRegister && !compactRegistration && <p className="auth-kicker">Comece uma conversa</p>}
        {!isRegister && <p className="auth-kicker" aria-hidden="true">&nbsp;</p>}
        <h2 id="auth-heading">{isRegister ? (compactRegistration ? 'Criar conta' : 'Criar Conta') : 'bolhas'}</h2>
        {isRegister && !compactRegistration && (
          <p className="mt-1 text-sm text-slate-400">
            Crie seu perfil e participe das conversas.
          </p>
        )}
      </header>

      {error && isRegister && (
        <div className="badge-rose mb-5 w-full justify-center py-2" role="alert">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} noValidate={!isRegister} className={`home-auth-fields${isRegister ? ' home-auth-fields--register' : ' home-auth-fields--login'}`}>
        {isRegister ? (
          <>
            {inviteRequired && <div className={registerFieldClass}>
              <label className="auth-field-label" htmlFor="invite-code">Código de convite</label>
              {registerField(<input id="invite-code" className="input-bubble" type="password" autoComplete="off" maxLength={256} required value={inviteCode} onChange={e => onInviteChange ? onInviteChange(e.target.value) : setLocalInvite(e.target.value)} />)}
              {authError && <span role="alert">{authError}</span>}
            </div>}
            <div className={registerFieldClass} onClick={(event) => { if (!event.target.closest('button')) document.getElementById('username')?.focus(); }}>
              <label className="auth-field-label" htmlFor="username">@usuário</label>
              {registerField(<input id="username" type="text" value={username} onChange={(event) => setUsername(event.target.value)} className="input-bubble" placeholder="@voce_bolha" required autoComplete="username" />)}
            </div>
            <div className={registerFieldClass} onClick={(event) => { if (!event.target.closest('button')) document.getElementById('email')?.focus(); }}>
              <label className="auth-field-label" htmlFor="email">E-mail</label>
              {registerField(<input id="email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} className="input-bubble" placeholder="voce@exemplo.com" required autoComplete="email" />)}
            </div>
            <div className={`${registerFieldClass} ${compactRegistration ? 'home-register-password-group' : 'home-auth-field--password'}`} onClick={(event) => { if (!event.target.closest('button')) document.getElementById('password')?.focus(); }}>
              <label className="auth-field-label" htmlFor="password">Senha</label>
              {registerField(
              <div className="relative">
                <input id="password" type={showPassword ? 'text' : 'password'} value={password} onChange={(event) => setPassword(event.target.value)} className="input-bubble pr-10" placeholder="••••••••" required autoComplete="new-password" />
                <button type="button" onClick={() => setShowPassword(!showPassword)} className="auth-password-toggle" aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'} aria-pressed={showPassword}>
                  {showPassword ? <EyeOff size={17} aria-hidden="true" /> : <Eye size={17} aria-hidden="true" />}
                </button>
              </div>
              )}
            </div>
          </>
        ) : (
          <div className={`home-login-fields${identifierLengthBand ? ` home-login-fields--${identifierLengthBand}` : ''}`}>
            {(loginNotice || authError) && <p className="home-login-notice" role="alert" aria-live="assertive">{loginNotice || authError}</p>}
            <div className="home-login-field-group" onClick={(event) => { if (!event.target.closest('button')) document.getElementById('identifier')?.focus(); }}>
              <label className="auth-field-label" htmlFor="identifier">E-mail ou @usuário</label>
              <span className="sr-only" id="identifier-help">Digite seu e-mail ou nome de usuário, com ou sem @.</span>
              <div className={`home-auth-field home-login-input-shell${fieldErrors.identifier ? ' home-auth-field--error' : ''}`}>
                {!identifierFocused && identifier.length >= 22 && (
                  <span className="home-login-identifier-preview" aria-hidden="true">{identifier}</span>
                )}
                <input
                  id="identifier"
                  type="text"
                  inputMode="email"
                  value={identifier}
                  onChange={(event) => { setIdentifier(event.target.value); clearFieldError('identifier'); }}
                  onFocus={() => setIdentifierFocused(true)}
                  onBlur={() => setIdentifierFocused(false)}
                  aria-invalid={Boolean(fieldErrors.identifier)}
                  aria-describedby={`identifier-help${fieldErrors.identifier ? ' identifier-error' : ''}`}
                  className={`input-bubble${!identifierFocused && identifier.length >= 22 ? ' home-login-identifier-input--preview' : ''}`}
                  placeholder="voce@email.com"
                  autoComplete="username"
                />
              </div>
              {fieldErrors.identifier && <span className="home-auth-field__error" id="identifier-error">{fieldErrors.identifier}</span>}
            </div>
            <div className="home-login-field-group" onClick={(event) => { if (!event.target.closest('button')) document.getElementById('password')?.focus(); }}>
              <label className="auth-field-label" htmlFor="password">Senha</label>
              <div className={`home-auth-field home-login-input-shell home-auth-field--password${fieldErrors.password ? ' home-auth-field--error' : ''}`}>
                <div className="relative">
                  <input id="password" type={showPassword ? 'text' : 'password'} value={password} onChange={(event) => { setPassword(event.target.value); clearFieldError('password'); }} className="input-bubble pr-10" placeholder="••••••••" aria-invalid={Boolean(fieldErrors.password)} aria-describedby={fieldErrors.password ? 'password-error' : undefined} autoComplete="current-password" />
                  <button type="button" onClick={() => setShowPassword(!showPassword)} className="auth-password-toggle" aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'} aria-pressed={showPassword}>
                    {showPassword ? <EyeOff size={17} aria-hidden="true" /> : <Eye size={17} aria-hidden="true" />}
                  </button>
                </div>
              </div>
              {fieldErrors.password && <span className="home-auth-field__error" id="password-error">{fieldErrors.password}</span>}
            </div>
          </div>
        )}

        <button
          type="submit"
          disabled={loading || (isRegister && inviteRequired === null)}
          className={`btn-primary auth-submit mt-2 w-full text-sm disabled:opacity-50${isRegister ? (compactRegistration ? ' home-register-submit' : '') : ' home-login-submit'}`}
        >
          {loading ? 'Aguarde...' : isRegister ? 'Criar conta' : 'Entrar'}
        </button>
      </form>

      {!isRegister && <button type="button" className="auth-terms" onClick={() => { setStage('recover-email'); setError(''); setStageNotice(''); setEmail(identifier.includes('@') && !identifier.startsWith('@') ? identifier : ''); }}>Esqueci a senha</button>}

      {isRegister && !compactRegistration && <div className="relative my-6">
        <div className="divider-neon" />
        <div className="relative -mt-2.5 flex justify-center">
          <span className="auth-divider-label">ou</span>
        </div>
      </div>}

      {showGoogle && !compactRegistration && <GoogleAuthButton className="home-auth-google" onError={setError} />}



      {!compactRegistration && (isRegister || showLoginSignup) && (
        <p className="auth-terms">
          {isRegister ? 'Já tem uma conta? ' : 'Ainda não tem cadastro? '}
          {onModeChange ? (
            <button type="button" onClick={() => onModeChange(isRegister ? 'login' : 'register')}>
              {isRegister ? 'Entrar' : 'Crie sua conta'}
            </button>
          ) : <Link to={isRegister ? '/' : '/register'}>
            {isRegister ? 'Entrar' : 'Crie sua conta'}
          </Link>}
        </p>
      )}
    </section>
  );
}
