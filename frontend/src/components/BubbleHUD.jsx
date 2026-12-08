import { useMemo } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Bell, Flame, House, LogOut, Plus, Search, Settings, ShieldCheck, ShoppingBag,
} from 'lucide-react';
import useAuth from '../hooks/useAuth';
import useToast from '../hooks/useToast';
import BrandMark from './BrandMark';

const NAV_ITEMS = [
  { path: '/feed', icon: House, label: 'Conversas', mobileLabel: 'Conversas' },
  { path: '/explore', icon: Search, label: 'Explorar', mobileLabel: 'Explorar' },
  { path: '/trending', icon: Flame, label: 'Assuntos em Alta', mobileLabel: 'Em alta' },
  { path: '/wallet', icon: ShoppingBag, label: 'Loja geral', mobileLabel: 'Loja' },
];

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
  const toast = useToast();
  const isFeed = pathname === '/feed';
  const isExplore = pathname === '/explore';
  const isProfile = pathname === '/profile' || pathname.startsWith('/profile/');
  const isShop = pathname === '/wallet';
  const hidePageShortcuts = isProfile
    || isShop
    || isExplore
    || pathname === '/notifications'
    || pathname === '/trending'
    || pathname === '/leaked';
  const page = PAGE_NAMES[pathname] || (pathname.startsWith('/bubble/')
    ? ['Dentro da conversa', 'Uma ideia cresce quando alguém responde.']
    : pathname.startsWith('/profile/') ? ['Perfil', 'Conversas de quem está por aqui.'] : ['Bolha', 'Uma rede social feita para o agora.']);
  const limiteDiarioSopros = user?.verificationTypes?.includes('purchased') ? 4 : 2;
  const soprosRestantes = useMemo(
    () => Math.max(0, limiteDiarioSopros - (user?.dailySoprosUsed ?? 0)),
    [limiteDiarioSopros, user?.dailySoprosUsed],
  );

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
    <div className={`app-shell app-shell--redesign${isFeed ? ' app-shell--feed' : ''}`}>
      <aside className="app-sidebar" aria-label="Navegação da Bolha">
        <div className="app-sidebar__identity">
          <div className="app-sidebar__identity-row">
            <div className="app-sidebar__brand" aria-label="Bolha"><BrandMark compact /></div>
          </div>
          <div className="app-sidebar__divider" aria-hidden="true" />
          <p className="app-sidebar__caption">SEU ESPAÇO</p>
        </div>
        <div className="app-sidebar__workspace">
          <nav className="app-sidebar__nav">
            {NAV_ITEMS.map((item) => (
              <NavItem
                key={item.path}
                {...item}
                active={pathname === item.path || (item.path === '/trending' && pathname === '/leaked') || (item.path === '/wallet' && ['/verification', '/admin/verifications'].includes(pathname))}
                onClick={() => navigate(item.path)}
              />
            ))}
            <NavItem path="/notifications" icon={Bell} label="Notificações" active={pathname === '/notifications'} badge={unreadCount} onClick={() => navigate('/notifications')} />
            {user?.role === 'admin' && <NavItem path="/moderation" icon={ShieldCheck} label="Moderação" active={pathname === '/moderation'} onClick={() => navigate('/moderation')} />}
          </nav>
        </div>
        <div className="app-sidebar__footer">
          <button type="button" onClick={() => navigate('/create')} className="app-sidebar__create">
            <Plus size={18} aria-hidden="true" /> Começar uma conversa
          </button>
          <div className="app-sidebar__divider" aria-hidden="true" />
          <div className="app-sidebar__note">
            <span aria-hidden="true">◌</span>
            <p><strong>Feita para o agora</strong><br />As conversas respiram. As ideias encontram novos caminhos e no fim tudo desaparece.</p>
          </div>
          <div className="app-sidebar__divider" aria-hidden="true" />
          <div className="app-sidebar__account">
            <button type="button" onClick={() => navigate('/profile')} className="app-sidebar__user">
              <Avatar user={user} />
              <span><strong>@{user?.username ?? 'bolha'}</strong><small>{soprosRestantes} sopros hoje</small></span>
            </button>
          </div>
        </div>
      </aside>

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
            <span className="app-sopro-chip"><span className="app-sopro-chip__dot" aria-hidden="true" />{soprosRestantes}/{limiteDiarioSopros} <span className={isFeed ? '' : 'hidden sm:inline'}>sopros</span></span>
            <button type="button" onClick={() => navigate('/settings')} className="app-icon-button" aria-label="Configurações" title="Configurações"><Settings size={17} aria-hidden="true" /></button>
            <button type="button" onClick={handleLogout} className="app-icon-button app-icon-button--exit" aria-label="Sair da conta" title="Sair da conta"><LogOut size={17} aria-hidden="true" /></button>
            {!isFeed && !hidePageShortcuts && (
              <>
                <NotificationBadge count={unreadCount} onClick={() => navigate('/notifications')} />
                <button type="button" onClick={() => navigate('/profile')} className="app-profile-button" aria-label={`Abrir perfil de @${user?.username ?? 'bolha'}`} title="Meu perfil">
                  <Avatar user={user} /><span className="app-profile-button__name">@{user?.username ?? 'bolha'}</span>
                  {user?.role === 'admin' && <ShieldCheck size={15} aria-label="Administrador" />}
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      <main className={`app-main app-main--redesign${isFeed ? ' app-main--feed' : ''}`}>{children}</main>

      <nav className="app-nav-dock" aria-label="Navegação principal">
        <div className="app-nav-dock__items">
          {NAV_ITEMS.map((item) => <NavItem key={item.path} {...item} label={item.mobileLabel} active={pathname === item.path || (item.path === '/trending' && pathname === '/leaked') || (item.path === '/wallet' && ['/verification', '/admin/verifications'].includes(pathname))} onClick={() => navigate(item.path)} />)}
          <button type="button" onClick={() => navigate('/create')} className="app-create-button" aria-label="Começar uma conversa"><Plus size={20} strokeWidth={2.4} /><span className="app-create-button__label">Criar</span></button>
        </div>
      </nav>
    </div>
  );
}

function NavItem({ icon: Icon, label, active, onClick, badge }) {
  return (
    <button type="button" onClick={onClick} className={`app-nav-item${active ? ' app-nav-item--active' : ''}`} aria-current={active ? 'page' : undefined}>
      <Icon size={18} strokeWidth={1.8} aria-hidden="true" />
      <span className="app-nav-item__label">{label}</span>
      {badge > 0 && <span className="app-nav-item__badge">{badge > 9 ? '9+' : badge}</span>}
    </button>
  );
}

function NotificationBadge({ count = 0, onClick }) {
  return <button type="button" onClick={onClick} className="app-icon-button" aria-label={count > 0 ? `Notificações, ${count} não lidas` : 'Notificações'} title="Notificações"><Bell size={17} aria-hidden="true" />{count > 0 && <span className="app-notification-count" aria-hidden="true">{count > 9 ? '9+' : count}</span>}</button>;
}

function Avatar({ user }) {
  return <span className="app-avatar" aria-hidden="true">{user?.avatarUrl ? <img src={user.avatarUrl} alt="" /> : (user?.username?.[0] ?? 'B').toUpperCase()}</span>;
}
