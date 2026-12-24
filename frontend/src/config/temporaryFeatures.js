// Interface-only pause. Set a feature to true to restore its existing routes and shortcuts.
export const TEMPORARY_FEATURES = Object.freeze({
  messages: false,
  notifications: false,
  wallet: false,
});

const FEATURE_PATHS = Object.freeze({
  messages: ['/messages'],
  notifications: ['/notifications'],
  wallet: ['/wallet', '/verification'],
});

export function featureForPath(path) {
  if (typeof path !== 'string') return null;
  const pathname = path.split(/[?#]/, 1)[0].replace(/\/$/, '').toLowerCase();
  return Object.keys(FEATURE_PATHS).find(feature => FEATURE_PATHS[feature].includes(pathname)) || null;
}

export function isFeatureAvailable(feature) {
  return !feature || TEMPORARY_FEATURES[feature] !== false;
}

export function withFeatureAvailability(item) {
  return isFeatureAvailable(featureForPath(item.path))
    ? item
    : { ...item, disabled: true, hint: 'Indisponível por enquanto' };
}
