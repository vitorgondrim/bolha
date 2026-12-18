/**
 * Interface mode switch. The navigation destinations remain available in both modes.
 * Other modules retain their mode-specific routes and action restrictions.
 */
export const EXPERIENCE_MODE = 'lean';
export const IS_LEAN_MODE = EXPERIENCE_MODE === 'lean';

export const LEAN_PAGES = Object.freeze({
  home: '/',
  map: '/feed',
  profile: '/profile',
});

export const HUD_DESTINATIONS = Object.freeze([
  { path: LEAN_PAGES.map, icon: 'map', label: 'Mapa' },
  { path: '/messages', icon: 'messages', label: 'Mensagens' },
  { path: '/notifications', icon: 'notifications', label: 'Notificações' },
  { path: '/wallet', icon: 'shop', label: 'Compras' },
]);
