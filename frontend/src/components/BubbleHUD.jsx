import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Bell, Compass, LogOut, MessageCircle, Plus, Search, Settings, ShieldCheck, ShoppingBag, UserRound,
} from 'lucide-react';
import useAuth from '../hooks/useAuth';
import useToast from '../hooks/useToast';
import api from '../services/api';
import BrandMark from './BrandMark';
import {
  getHudDestinations,
  getHudUnreadSections,
  HUD_CREATE_PATH,
  HUD_PROFILE_PATH,
  isHudDestinationActive,
} from '../utils/hudNavigation';
import { IS_LEAN_MODE } from '../config/experienceMode';

const NAV_ICONS = {
  map: Compass,
  explore: Search,
  messages: MessageCircle,
  shop: ShoppingBag,
  notifications: Bell,
  moderation: ShieldCheck,
  profile: UserRound,
};

const PAGE_NAMES = {
  '/feed': ['Conversas', 'Ideias se encontram, crescem e seguem adiante.'],
  '/explore': ['Explorar', 'Encontre uma conversa que desperte sua curiosidade.'],
  '/leaked': ['Assuntos em Alta', 'Conversas em movimento e ideias que vazaram.'],
  '/trending': ['Assuntos em Alta', 'Conversas em movimento e ideias que vazaram.'],
  '/wallet': ['Loja geral', 'Sopros e planos de verificação.'],
  '/create': ['Nova conversa', 'Uma ideia curta pode abrir muitos caminhos.'],
  '/notifications': ['Notificações', 'Veja o que aconteceu nas suas conversas.'],
  '/settings': ['Configurações', 'Ajuste sua experiência na Bolha.'],
  '/moderation': ['Moderação', 'Cuide da comunidade.'],
  '/profile': ['Seu perfil', 'Suas conversas e sua presença na Bolha.'],
};

export default function BubbleHUD({ children }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { user, logout, unreadCount } = useAuth();
  const [unreadMessageCount, setUnreadMessageCount] = useState(0);
  const [mapWallet, setMapWallet] = useState(null);
  const toast = useToast();
  const [navigationOpen, setNavigationOpen] = useState(false);
  const footerRef = useRef(null);
  const navigationToggleRef = useRef(null);
  const navigationMenuRef = useRef(null);
  const isFeed = pathname === '/feed' || pathname === '/';
  const isMessages = pathname === '/messages';
  const isAdmin = user?.role === 'admin';
  const navItems = getHudDestinations(isAdmin);
  const unreadSections = getHudUnreadSections({ notifications: unreadCount, messages: unreadMessageCount });
  const page = PAGE_NAMES[pathname] || (pathname.startsWith('/bubble/')
    ? ['Dentro da conversa', 'Uma ideia cresce quando alguém responde.']
    : pathname.startsWith('/profile/') ? ['Perfil', 'Conversas de quem está por aqui.'] : ['Bolha', 'Uma rede social feita para o agora.']);
  const userId = user?.id || user?._id;
  useEffect(() => {
    if (!isFeed || !userId) return undefined;
    let active = true;
    const refresh = () => api.get('/wallet/status', { skipAuthRedirect: true })
      .then(({ data }) => {
        if (active && Number.isFinite(data.dailyLimit) && Number.isFinite(data.dailyRemaining)) {
          setMapWallet({ userId, limit: data.dailyLimit, remaining: data.dailyRemaining });
        }
      }).catch(() => {});
    refresh();
    window.addEventListener('focus', refresh);
    const timer = window.setInterval(refresh, 60000);
    return () => {
      active = false;
      window.removeEventListener('focus', refresh);
      window.clearInterval(timer);
    };
  }, [isFeed, userId]);
  const currentMapWallet = mapWallet?.userId === userId ? mapWallet : null;
  const limiteDiarioSopros = isFeed ? currentMapWallet?.limit : (user?.verificationTypes?.includes('purchased') ? 4 : 2);
  const soprosRestantes = useMemo(
    () => isFeed ? currentMapWallet?.remaining : Math.max(0, limiteDiarioSopros - (user?.dailySoprosUsed ?? 0)),
    [isFeed, currentMapWallet, limiteDiarioSopros, user?.dailySoprosUsed],
  );

  useEffect(() => setNavigationOpen(false), [pathname]);

  useEffect(() => {
    if (!user) { setUnreadMessageCount(0); return undefined; }
    let active = true;
    const refresh = () => api.get('/messages/unread-count', { skipAuthRedirect: true })
      .then(({ data }) => { if (active) setUnreadMessageCount(Number(data.count) || 0); })
      .catch(() => {});
    const handleRead = () => refresh();
    refresh();
    const timer = window.setInterval(refresh, 60000);
    window.addEventListener('bolha:dm-read', handleRead);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('bolha:dm-read', handleRead);
    };
  }, [user]);

  useEffect(() => {
    if (!navigationOpen) return undefined;
    const closeOnOutsidePointer = (event) => {
      if (!footerRef.current?.contains(event.target)) setNavigationOpen(false);
    };
    const closeOnEscape = (event) => {
      if (event.key !== 'Escape') return;
      setNavigationOpen(false);
      requestAnimationFrame(() => navigationToggleRef.current?.focus());
    };
    document.addEventListener('pointerdown', closeOnOutsidePointer);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsidePointer);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [navigationOpen]);

  useEffect(() => {
    if (!navigationOpen) return undefined;
    const frame = requestAnimationFrame(() => navigationMenuRef.current?.querySelector('[role="menuitem"]:not([aria-disabled="true"])')?.focus());
    return () => cancelAnimationFrame(frame);
  }, [navigationOpen]);

  const navigateFromMenu = (path) => {
    setNavigationOpen(false);
    navigate(path);
    requestAnimationFrame(() => navigationToggleRef.current?.focus());
  };

  const handleMenuKeyDown = (event) => {
    const buttons = [...(navigationMenuRef.current?.querySelectorAll('[role="menuitem"]') || [])];
    if (!buttons.length) return;
    const currentIndex = buttons.indexOf(document.activeElement);
    let nextIndex;
    if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = buttons.length - 1;
    else if (event.key === 'ArrowRight' || event.key === 'ArrowDown') nextIndex = (currentIndex + 1 + buttons.length) % buttons.length;
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') nextIndex = (currentIndex - 1 + buttons.length) % buttons.length;
    else return;
    event.preventDefault();
    buttons[nextIndex]?.focus();
  };

  const handleLogout = async () => {
    try {
      await logout();
    } catch {
      toast.error('A sessão foi encerrada neste dispositivo, mas o servidor não confirmou a saída.');
    } finally {
      navigate('/', { replace: true });
    }
  };

  return (
    <div className={`app-shell app-shell--redesign${isFeed ? ' app-shell--feed' : ''}${isMessages ? ' app-shell--messages' : ''}`}>
      <header className="app-topbar">
        <div className="app-topbar__inner">
          {!isFeed && (
            <>
              <Link to="/feed" className="sopro-hud app-topbar__brand" aria-label="Abrir mapa da Bolha">
                <BrandMark compact />
              </Link>
              <div className="app-topbar__context" aria-live="polite">
                <strong>{page[0]}</strong><span>{page[1]}</span>
              </div>
            </>
          )}
          <div className="app-topbar__actions">
            {user ? <>
            {!isFeed && <span className="app-sopro-chip"><span className="app-sopro-chip__dot" aria-hidden="true" />{soprosRestantes}/{limiteDiarioSopros} <span className="hidden sm:inline">sopros</span></span>}
            {isFeed ? (
              <MapAccountMenu user={user} wallet={currentMapWallet} onLogout={handleLogout} />
            ) : (
              <>
                {!IS_LEAN_MODE && <button type="button" onClick={() => navigate('/settings')} className="app-icon-button" aria-label="Configurações" title="Configurações"><Settings size={17} aria-hidden="true" /></button>}
                <button type="button" onClick={handleLogout} className="app-icon-button app-icon-button--exit" aria-label="Sair da conta" title="Sair da conta"><LogOut size={17} aria-hidden="true" /></button>
              </>
            )}
            </> : <Link to="/access" className="app-icon-button" aria-label="Acessar a Bolha"><UserRound size={17} aria-hidden="true" /></Link>}
          </div>
        </div>
      </header>

      <main className={`app-main app-main--redesign${isFeed ? ' app-main--feed' : ''}`}>{children}</main>

      <footer ref={footerRef} className={`app-footer${isFeed ? ' app-footer--feed' : ''}`} aria-label="Ações da conta e navegação">
        <div className="app-footer__quick-actions">
          {!isFeed && <button type="button" onClick={() => navigate(HUD_PROFILE_PATH)} className="app-footer__profile" aria-label={user ? `Abrir perfil de @${user.username}` : 'Abrir perfil'} title="Meu perfil">
            <Avatar user={user} />
            <span className="app-footer__profile-copy"><strong>{user ? '@' + user.username : 'Perfil'}</strong>{user && <small>{soprosRestantes} sopros hoje</small>}</span>
            {isAdmin && <ShieldCheck size={14} aria-label="Administrador" />}
          </button>}
          <button type="button" onClick={() => navigate(IS_LEAN_MODE ? '/feed?panel=create' : HUD_CREATE_PATH)} className="app-footer__create" aria-label="Começar uma conversa" title="Começar uma conversa">
            <Plus size={19} strokeWidth={2.4} aria-hidden="true" /><span>Começar</span>
          </button>
        </div>

        <div className={`app-nav-bubble${navigationOpen ? ' app-nav-bubble--open' : ''}`}>
          {navigationOpen ? (
            <nav id="bolha-navigation-menu" ref={navigationMenuRef} className={`app-nav-fan${isAdmin ? ' app-nav-fan--admin' : ''}`} aria-label="Navegação principal" role="menu" onKeyDown={handleMenuKeyDown}>
              {navItems.map((item) => {
                const Icon = NAV_ICONS[item.icon];
                const active = isHudDestinationActive(pathname, item.path);
                const hasNews = item.path === '/notifications' ? unreadSections.notifications : item.path === '/messages' && unreadSections.messages;
                const className = `app-nav-fan__item${active ? ' app-nav-fan__item--active' : ''}${item.disabled ? ' app-nav-fan__item--disabled' : ''}`;
                const content = (
                  <>
                    <span className="app-nav-fan__icon-wrap">
                      <Icon size={18} strokeWidth={1.9} aria-hidden="true" />
                      {hasNews && <span className="app-nav-fan__indicator" aria-hidden="true" />}
                    </span>
                    <span className="app-nav-fan__label">{item.label}</span>
                    {item.hint && <small>{item.hint}</small>}
                  </>
                );

                if (item.disabled) {
                  return (
                    <button
                      key={item.label}
                      type="button"
                      role="menuitem"
                      aria-disabled="true"
                      aria-label="Mensagens privadas, ainda não disponíveis"
                      className={className}
                      title="Mensagens privadas ainda não estão disponíveis na Bolha."
                    >
                      {content}
                    </button>
                  );
                }

                return (
                  <button
                    key={item.path}
                    type="button"
                    role="menuitem"
                    aria-current={active ? 'page' : undefined}
                    aria-label={hasNews ? `${item.label}, há novidades não lidas` : undefined}
                    className={className}
                    onClick={() => navigateFromMenu(item.path)}
                  >
                    {content}
                  </button>
                );
              })}
            </nav>
          ) : (
            <button
              ref={navigationToggleRef}
              type="button"
              className="app-nav-bubble__toggle"
              aria-label={unreadSections.any ? 'Abrir navegação, há novidades não lidas' : 'Abrir navegação principal'}
              aria-haspopup="menu"
              aria-expanded={false}
              aria-controls="bolha-navigation-menu"
              title="Navegação"
              onClick={() => setNavigationOpen(true)}
              onKeyDown={(event) => {
                if (event.key === 'ArrowUp' || event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  setNavigationOpen(true);
                }
              }}
            >
              <BolhaNavigationIcon />
              {isFeed && <span className="map-navigation-label">Navegação</span>}
              {unreadSections.any && <span className="app-nav-bubble__badge" aria-hidden="true" />}
            </button>
          )}
        </div>
      </footer>
    </div>
  );
}

function BolhaNavigationIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 32 32" fill="none" className="app-nav-bubble__icon">
      <circle cx="14" cy="18" r="9" stroke="currentColor" strokeWidth="1.7" />
      <circle cx="20" cy="13" r="6" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="10.5" cy="14" r="2" fill="currentColor" />
    </svg>
  );
}

function Avatar({ user }) {
  return <span className="app-avatar" aria-hidden="true">{user?.avatarUrl ? <img src={user.avatarUrl} alt="" /> : (user?.username?.[0] ?? 'B').toUpperCase()}</span>;
}

function MapAccountMenu({ user, wallet, onLogout }) {
  const [open, setOpen] = useState(false);
  const accountRef = useRef(null);
  const toggleRef = useRef(null);
  const dialogRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const dialog = dialogRef.current;
    dialog?.querySelector('a[href], button')?.focus();
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
        toggleRef.current?.focus();
      }
    };
    const closeOutside = (event) => {
      if (!accountRef.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener('keydown', handleKeyDown, true);
    document.addEventListener('pointerdown', closeOutside, true);
    return () => {
      document.removeEventListener('keydown', handleKeyDown, true);
      document.removeEventListener('pointerdown', closeOutside, true);
    };
  }, [open]);

  const close = () => setOpen(false);
  return (
    <div ref={accountRef} className="map-account" data-map-ui="true" onPointerDown={(event) => event.stopPropagation()}
      onBlur={(event) => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
      <button ref={toggleRef} type="button" className="map-account__toggle" aria-label="Menu da conta" aria-expanded={open} aria-controls={open ? 'map-account-dialog' : undefined} onClick={() => setOpen((value) => !value)}>
        <Avatar user={user} />
      </button>
      {open && (
          <nav ref={dialogRef} id="map-account-dialog" className="map-account-popover" aria-label="Opções da conta">
              <Link to={HUD_PROFILE_PATH} onClick={close}><span className="map-account__label">Perfil</span></Link>
              <Link to="/wallet" onClick={close}>
                <span className="map-account__label">Carteira</span> {wallet && <small>{wallet.remaining}/{wallet.limit} sopros diários</small>}
              </Link>
              <Link to="/notifications" onClick={close}><span className="map-account__label">Notificação</span></Link>
              {IS_LEAN_MODE
                ? <span className="map-account-bubble__unavailable"><span className="map-account__label">Configuração</span><small>Indisponível</small></span>
                : <Link to="/settings" onClick={close}><span className="map-account__label">Configuração</span></Link>}
              <span className="map-account-bubble__unavailable"><span className="map-account__label">Feedback</span><small>Em breve</small></span>
              <button type="button" onClick={() => { close(); onLogout(); }}><span className="map-account__label">Sair</span></button>
          </nav>
      )}
    </div>
  );
}
