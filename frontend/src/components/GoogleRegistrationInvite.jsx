import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../services/api';
import { GoogleAuthButton } from './AuthForm';

export default function GoogleRegistrationInvite() {
  const navigate = useNavigate();
  const [invite, setInvite] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(null);

  useEffect(() => {
    let active = true;
    api.get('/auth/google-registration-status').then(({ data }) => {
      if (active) setReady(data.ready === true);
    }).catch(() => { if (active) setReady(false); });
    return () => { active = false; };
  }, []);

  const submit = async (event) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await api.post('/auth/google-register', { inviteCode: invite });
      navigate('/auth/google/success', { replace: true });
    } catch (err) {
      setError(err.response?.data?.message || 'Não foi possível concluir o cadastro.');
      if (err.response?.status === 400) setReady(false);
    } finally {
      setBusy(false);
    }
  };

  if (ready === null) return <p role="status">Conferindo acesso Google…</p>;
  if (!ready) return (
    <div className="auth-card">
      <p role="alert">{error || 'Entre com Google para continuar o cadastro.'}</p>
      <GoogleAuthButton className="home-auth-google" preserveDestination />
    </div>
  );

  return (
    <div className="auth-card">
      <header className="auth-card__header">
        <h2>Convite para o Google</h2>
        <p>Seu e-mail foi confirmado pelo Google. Informe o convite para criar sua conta.</p>
      </header>
      <form onSubmit={submit} className="home-auth-fields">
        <div className="home-auth-field">
          <label className="auth-field-label" htmlFor="google-invite">Código de convite</label>
          <input id="google-invite" className="input-bubble" type="password" autoComplete="off"
            maxLength={256} required value={invite} onChange={event => setInvite(event.target.value)} />
        </div>
        {error && <p role="alert">{error}</p>}
        <button type="submit" className="btn-primary auth-submit" disabled={busy}>
          {busy ? 'Aguarde...' : 'Criar conta'}
        </button>
      </form>
    </div>
  );
}
