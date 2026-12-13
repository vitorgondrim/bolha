export const HUD_CREATE_PATH = '/create';
export const HUD_PROFILE_PATH = '/profile';

const DESTINATIONS = [
  { path: '/feed', icon: 'map', label: 'Mapa' },
  { path: '/explore', icon: 'explore', label: 'Explorar' },
  { path: '/messages', icon: 'messages', label: 'Mensagens' },
  { path: '/notifications', icon: 'notifications', label: 'Notificações' },
  { path: '/wallet', icon: 'shop', label: 'Loja' },
];

export const getHudDestinations = (isAdmin = false) => [
  ...DESTINATIONS,
  ...(isAdmin ? [{ path: '/moderation', icon: 'moderation', label: 'Moderação' }] : []),
];

export const isHudDestinationActive = (pathname, path) => (
  Boolean(path) && (pathname === path
  || (path === '/trending' && pathname === '/leaked')
  || (path === '/wallet' && ['/verification', '/admin/verifications'].includes(pathname)))
);

const hasUnread = (count) => Number.isFinite(Number(count)) && Number(count) > 0;

export const getHudUnreadSections = ({ notifications = 0, messages = 0 } = {}) => ({
  notifications: hasUnread(notifications),
  messages: hasUnread(messages),
  any: hasUnread(notifications) || hasUnread(messages),
});
