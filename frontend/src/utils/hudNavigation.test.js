import test from 'node:test';
import assert from 'node:assert/strict';
import { featureForPath, isFeatureAvailable } from '../config/temporaryFeatures.js';
import {
  getHudDestinations,
  getFeedHudDestinations,
  getFeedMoreDestinations,
  getHudUnreadSections,
  HUD_CREATE_PATH,
  HUD_PROFILE_PATH,
  isHudDestinationActive,
} from './hudNavigation.js';

test('map navigation groups primary actions and reserves ADM for administrators', () => {
  const items = getFeedHudDestinations();
  assert.deepEqual(items.map(({ label, action, path }) => [label, action, path]), [
    ['Mapa', undefined, '/feed'],
    ['Criar bolha', 'create', undefined],
    ['Explorar', undefined, '/explore'],
    ['Mensagens', undefined, '/messages'],
    ['Perfil', undefined, '/profile'],
    ['Mais opções', 'more', undefined],
  ]);
  assert.equal(items.some(({ path }) => path === '/moderation'), false);
  assert.equal(getFeedHudDestinations(true).at(-1).path, '/moderation');
});

test('secondary navigation preserves available routes and unavailable options', () => {
  const items = getFeedMoreDestinations();
  assert.deepEqual(items.slice(0, 2).map(({ path }) => path), ['/notifications', '/wallet']);
  assert.equal(items[2].label, 'Configuração');
  assert.equal(items[2].disabled ? items[2].path : items[2].path === '/settings', items[2].disabled ? undefined : true);
  assert.deepEqual([items[3].label, items[3].disabled, items[3].path], ['Feedback', true, undefined]);
  assert.equal(items.some(({ label }) => label === 'Sair'), false);
});

test('navigation preserves destinations while marking paused features unavailable', () => {
  assert.deepEqual(getHudDestinations().map(({ path, label, disabled }) => [path, label, Boolean(disabled)]), [
    ['/feed', 'Mapa', false],
    ['/messages', 'Mensagens', true],
    ['/notifications', 'Notificações', true],
    ['/wallet', 'Compras', true],
  ]);
  assert.equal(HUD_CREATE_PATH, '/create');
  assert.equal(HUD_PROFILE_PATH, '/profile');
});

test('paused features cover direct URLs and query strings without affecting map or profile', () => {
  for (const path of ['/messages', '/notifications/', '/wallet?section=verification', '/verification', '/WALLET']) {
    assert.equal(isFeatureAvailable(featureForPath(path)), false);
  }
  for (const path of ['/feed', '/profile', '/profile/alguem', '/bubble/abc', '/moderation']) {
    assert.equal(isFeatureAvailable(featureForPath(path)), true);
  }
  for (const item of [...getFeedHudDestinations(), ...getFeedMoreDestinations()].filter(item => featureForPath(item.path))) {
    assert.equal(item.disabled, true);
    assert.equal(item.hint, 'Indisponível por enquanto');
  }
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
