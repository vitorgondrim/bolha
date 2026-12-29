import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import BrandMark from '../components/BrandMark';
import AuthForm, { GoogleAuthButton } from '../components/AuthForm';
import GoogleRegistrationInvite from '../components/GoogleRegistrationInvite';
import { safeDestination } from '../utils/accessDestination';

const oauthMessages = {
  invite_required: 'Para criar uma conta, informe o convite recebido.',
  google_account_collision: 'Este e-mail já pertence a uma conta. Entre pelo método original ou recupere o acesso pelo e-mail.',
  account_review_required: 'Esta conta precisa de revisão pelo suporte antes de entrar.',
  google_auth_retry: 'A conta mudou durante o acesso. Tente entrar com Google novamente.',
};

export default function Home() {
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const mode = searchParams.get('mode') === 'register' ? 'register' : 'login';
  const googleRegistration = searchParams.get('mode') === 'google-register';
  const [opened, setOpened] = useState(Boolean(searchParams.get('mode')));
  const [transitioning, setTransitioning] = useState(false);
  const [openingChoice, setOpeningChoice] = useState('');
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [inviteCode, setInviteCode] = useState('');
  const [inviteError, setInviteError] = useState('');
  const transitionTimer = useRef(null);
  const choiceTimer = useRef(null);
  const keyboardWasOpen = useRef(false);

  const changeMode = (nextMode) => {
    window.clearTimeout(choiceTimer.current);
    choiceTimer.current = null;
    setOpeningChoice('');
    setOpened(true);
    const params = new URLSearchParams();
    params.set('mode', nextMode === 'register' ? 'register' : 'login');
    const destination = safeDestination(searchParams.get('returnTo'));
    if (destination) params.set('returnTo', destination);
    setSearchParams(params, { replace: true });
  };

  const chooseMode = (nextMode) => {
    if (openingChoice) return;
    setOpeningChoice(nextMode);
    choiceTimer.current = window.setTimeout(() => changeMode(nextMode), 280);
  };

  const returnToChoice = (event) => {
    event.preventDefault();
    window.clearTimeout(transitionTimer.current);
    window.clearTimeout(choiceTimer.current);
    transitionTimer.current = null;
    choiceTimer.current = null;
    setOpeningChoice('');
    setTransitioning(false);
    setOpened(false);
    const destination = safeDestination(searchParams.get('returnTo'));
    if (location.pathname === '/') {
      navigate(destination ? '/access?returnTo=' + encodeURIComponent(destination) : '/access', { replace: true });
    } else {
      setSearchParams(destination ? { returnTo: destination } : {}, { replace: true });
    }
  };

  const enterMap = () => {
    if (transitionTimer.current) return;
    setTransitioning(true);
    transitionTimer.current = window.setTimeout(() => {
      sessionStorage.removeItem('bolha-auth-pending');
      sessionStorage.removeItem('bolha-google-return');
      const destination = safeDestination(location.state?.returnTo) || safeDestination(searchParams.get('returnTo')) || '/feed';
      navigate(destination, { replace: true });
    }, window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 80 : 900);
  };

  useEffect(() => () => {
    window.clearTimeout(transitionTimer.current);
    window.clearTimeout(choiceTimer.current);
    transitionTimer.current = null;
    choiceTimer.current = null;
  }, []);

  useEffect(() => {
    if (!opened) {
      keyboardWasOpen.current = false;
      setKeyboardOpen(false);
      return undefined;
    }

    const viewport = window.visualViewport;
    const updateKeyboardState = () => {
      const active = document.activeElement;
      const inputFocused = active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement;
      const mobileLayout = window.matchMedia('(max-width: 640px)').matches;
      const screenHeight = window.screen?.height || window.innerHeight;
      const visibleHeight = viewport?.height || window.innerHeight;
      const isOpen = mobileLayout && inputFocused && visibleHeight < screenHeight * 0.72;

      if (isOpen && !keyboardWasOpen.current) {
        requestAnimationFrame(() => active.scrollIntoView({ block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }));
      }
      keyboardWasOpen.current = isOpen;
      setKeyboardOpen(isOpen);
    };

    viewport?.addEventListener('resize', updateKeyboardState);
    window.addEventListener('resize', updateKeyboardState);
    document.addEventListener('focusin', updateKeyboardState);
    document.addEventListener('focusout', updateKeyboardState);
    updateKeyboardState();

    return () => {
      viewport?.removeEventListener('resize', updateKeyboardState);
      window.removeEventListener('resize', updateKeyboardState);
      document.removeEventListener('focusin', updateKeyboardState);
      document.removeEventListener('focusout', updateKeyboardState);
    };
  }, [opened, mode]);

  useEffect(() => {
    if (location.state?.authTransition) {
      setOpened(true);
      enterMap();
    }
    // The callback state represents one successful Google return only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.state?.authTransition]);

  return (
    <main className={`home-entry${opened ? ' home-entry--opened' : ''}${opened && mode === 'login' ? ' home-entry--login-open' : ''}${opened && mode === 'register' ? ' home-entry--register-open' : ''}${keyboardOpen ? ' home-entry--keyboard-open' : ''}${transitioning ? ' home-entry--transitioning' : ''}${openingChoice ? ` home-entry--choice-${openingChoice}` : ''}`}>
      <div className="home-entry__ambient" aria-hidden="true">
        <span className="home-entry__drift home-entry__drift--one" />
        <span className="home-entry__drift home-entry__drift--two" />
        <span className="home-entry__drift home-entry__drift--three" />
      </div>

      <header className="home-entry__header">
        <a href="/" onClick={returnToChoice} className="home-entry__brand" aria-label={opened && mode === 'login' ? 'Voltar à escolha' : 'Bolha — início'}>
          <span className="home-entry__desktop-brand"><BrandMark compact /></span>
          <span className="home-entry__mobile-brand"><ArrowLeft size={18} aria-hidden="true" /><span>Bolha</span></span>
        </a>
      </header>

      <section className={`home-entry__stage${opened && mode === 'login' ? ' home-entry__stage--login' : ''}`} aria-label="Entrada da Bolha">
        <div className={`home-entry__login-composition${opened && mode === 'login' ? ' home-entry__login-composition--active' : ''}`}>
        <div className={opened ? 'home-entry__soap home-entry__soap--open' : 'access-choice-scene'}>
          {opened && <span className="home-entry__soap-highlight" aria-hidden="true" />}
          {!opened ? (
            <div className="access-choice">
              <span className="access-choice__glint" aria-hidden="true" />
              <h1>bolhas</h1>
              <div className="access-choice__actions">
                <button type="button" onClick={() => chooseMode('login')}>Entrar</button>
                <button type="button" onClick={() => chooseMode('register')}>Cadastrar</button>
              </div>
            </div>
          ) : (
            <div className="home-entry__form" key="auth-form">
              {googleRegistration ? <GoogleRegistrationInvite /> : <AuthForm
                mode={mode}
                inviteCode={inviteCode}
                onInviteChange={value => { setInviteCode(value); setInviteError(''); }}
                showGoogle={mode === 'register'}
                showLoginSignup={false}
                entryRegistration={mode === 'register'}
                onModeChange={changeMode}
                onAuthenticated={enterMap}
                authError={searchParams.get('error') ? (oauthMessages[searchParams.get('error')] || 'Não foi possível entrar com Google. Tente novamente.') : ''}
              />}
            </div>
          )}
        </div>
        </div>
      </section>

      <footer className={`home-entry__footer${opened && mode === 'login' ? ' home-entry__footer--login' : ''}${opened && mode === 'register' ? ' home-entry__footer--register' : ''}`}>
        {opened && !googleRegistration && mode === 'login' && (
          <div className="home-entry__footer-auth">
            <GoogleAuthButton className="home-entry__google-outside" />
            <p className="home-entry__login-signup">
              Ainda não tem cadastro?{' '}
              <button type="button" onClick={() => changeMode('register')}>Crie sua conta.</button>
            </p>
          </div>
        )}
        {opened && mode === 'register' && (
          <div className="home-entry__register-footer-auth">
            <GoogleAuthButton className="home-entry__google-outside" onError={setInviteError} />
            {inviteError && <p role="alert">{inviteError}</p>}
            <p className="home-entry__login-signup">
              Já tem uma conta?{' '}
              <button type="button" onClick={() => changeMode('login')}>Entrar</button>
            </p>
          </div>
        )}
        <nav className="home-entry__legal" aria-label="Informações legais">
          <Link to="/termos">Termos</Link>
          <Link to="/privacidade">Privacidade</Link>
        </nav>
      </footer>
    </main>
  );
}
