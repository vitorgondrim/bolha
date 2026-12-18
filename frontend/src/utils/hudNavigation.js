import { HUD_DESTINATIONS } from '../config/experienceMode.js';

export const HUD_CREATE_PATH = '/create';
export const HUD_PROFILE_PATH = '/profile';

export const getHudDestinations = (isAdmin = false) => [
  ...HUD_DESTINATIONS,
  ...(isAdmin ? [{ path: '/moderation', icon: 'moderation', label: 'ADM' }] : []),
];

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
