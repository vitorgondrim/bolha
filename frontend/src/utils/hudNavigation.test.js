import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getHudDestinations,
  getHudUnreadSections,
  HUD_CREATE_PATH,
  HUD_PROFILE_PATH,
  isHudDestinationActive,
} from './hudNavigation.js';

test('navigation menu keeps the requested order and maps DMs to their page', () => {
  assert.deepEqual(getHudDestinations().map(({ path, label, disabled }) => [path, label, Boolean(disabled)]), [
    ['/feed', 'Mapa', false],
    ['/messages', 'Mensagens', false],
    ['/notifications', 'Notificações', false],
    ['/wallet', 'Compras', false],
  ]);
  assert.equal(HUD_CREATE_PATH, '/create');
  assert.equal(HUD_PROFILE_PATH, '/profile');
});

test('ADM is only offered to administrators and follows the common destinations', () => {
  assert.equal(getHudDestinations(false).some(({ path }) => path === '/moderation'), false);
  assert.equal(getHudDestinations(true).at(-1).path, '/moderation');
  assert.equal(getHudDestinations(true).at(-1).label, 'ADM');
  assert.equal(getHudDestinations(true).at(-2).path, '/wallet');
});

test('current route stays highlighted for legacy and wallet subroutes', () => {
  assert.equal(isHudDestinationActive('/feed', '/feed'), true);
  assert.equal(isHudDestinationActive('/', '/feed'), true);
  assert.equal(isHudDestinationActive('/explore', '/explore'), true);
  assert.equal(isHudDestinationActive('/verification', '/wallet'), true);
  assert.equal(isHudDestinationActive('/profile', '/feed'), false);
});

test('unread indicators reflect actual notification and DM counts without showing counts', () => {
  assert.deepEqual(getHudUnreadSections({ notifications: 0, messages: 0 }), {
    notifications: false, messages: false, any: false,
  });
  assert.deepEqual(getHudUnreadSections({ notifications: 2 }), {
    notifications: true, messages: false, any: true,
  });
  assert.deepEqual(getHudUnreadSections({ messages: 1 }), {
    notifications: false, messages: true, any: true,
  });
  assert.deepEqual(getHudUnreadSections({ notifications: -1, messages: Number.NaN }), {
    notifications: false, messages: false, any: false,
  });
});
