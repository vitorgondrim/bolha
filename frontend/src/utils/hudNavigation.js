import { HUD_DESTINATIONS, IS_LEAN_MODE } from '../config/experienceMode.js';
import { withFeatureAvailability } from '../config/temporaryFeatures.js';

export const HUD_CREATE_PATH = '/create';
export const HUD_PROFILE_PATH = '/profile';

export const getHudDestinations = (isAdmin = false) => [
  ...HUD_DESTINATIONS,
  ...(isAdmin ? [{ path: '/moderation', icon: 'moderation', label: 'ADM' }] : []),
].map(withFeatureAvailability);

// Map navigation keeps secondary destinations in a separate panel.
export const getFeedHudDestinations = (isAdmin = false) => {
  return [
    { path: '/feed', icon: 'map', label: 'Mapa' },
    { action: 'create', icon: 'create', label: 'Criar bolha' },
    { path: '/explore', icon: 'explore', label: 'Explorar' },
    { path: '/messages', icon: 'messages', label: 'Mensagens' },
    { path: HUD_PROFILE_PATH, icon: 'profile', label: 'Perfil' },
    { action: 'more', icon: 'more', label: 'Mais opções' },
    ...(isAdmin ? [{ path: '/moderation', icon: 'moderation', label: 'ADM' }] : []),
  ].map(withFeatureAvailability);
};

export const getFeedMoreDestinations = () => [
  { path: '/notifications', icon: 'notifications', label: 'Notificações' },
  { path: '/wallet', icon: 'shop', label: 'Carteira' },
  IS_LEAN_MODE
    ? { icon: 'settings', label: 'Configuração', disabled: true, hint: 'Indisponível' }
    : { path: '/settings', icon: 'settings', label: 'Configuração' },
  { icon: 'feedback', label: 'Feedback', disabled: true, hint: 'Em breve' },
].map(withFeatureAvailability);

export const isHudDestinationActive = (pathname, path) => (
  Boolean(path) && (pathname === path
  || (path === '/feed' && pathname === '/')
  || (path === '/trending' && pathname === '/leaked')
  || (path === '/wallet' && ['/verification', '/admin/verifications'].includes(pathname)))
);

const hasUnread = (count) => Number.isFinite(Number(count)) && Number(count) > 0;

export const getHudUnreadSections = ({ notifications = 0, messages = 0 } = {}) => ({
  notifications: hasUnread(notifications),
  messages: hasUnread(messages),
  any: hasUnread(notifications) || hasUnread(messages),
});
