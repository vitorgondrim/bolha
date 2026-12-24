const isIndex = value => Number.isInteger(value) && value >= 0;
const isBubblePath = path => typeof path === 'string' && /^\/bubble\/[^/]+$/.test(path);
const isMapPath = path => path === '/' || path === '/feed';
const positions = new Map();
const positionStorage = 'bolha:scene-positions';

export function saveScenePosition(key, position) {
  positions.set(key, position);
  if (positions.size > 100) positions.delete(positions.keys().next().value);
  try { sessionStorage.setItem(positionStorage, JSON.stringify([...positions])); } catch { /* Memory remains available. */ }
}

export function readScenePosition(key) {
  if (positions.has(key)) return positions.get(key);
  try {
    const saved = new Map(JSON.parse(sessionStorage.getItem(positionStorage) || '[]'));
    for (const [id, value] of saved) if (!positions.has(id)) positions.set(id, value);
  } catch { /* Storage may be unavailable. */ }
  return positions.get(key);
}

// Only transitions made by the scene create a predecessor marker.
export function sceneDeparture(location, historyIndex) {
  return isBubblePath(location.pathname) && isIndex(historyIndex)
    ? { key: location.key, pathname: location.pathname, search: location.search, index: historyIndex }
    : null;
}

export function sceneBackSteps(state, historyIndex) {
  const previous = state?.scenePrevious;
  return previous && typeof previous.key === 'string' && isBubblePath(previous.pathname)
    && isIndex(historyIndex) && previous.index === historyIndex - 1 ? 1 : 0;
}

export function sceneMapSteps(state, historyIndex) {
  const map = state?.backgroundLocation;
  const index = state?.mapHistoryIndex;
  return map && isMapPath(map.pathname) && isIndex(index) && isIndex(historyIndex) && historyIndex > index
    ? historyIndex - index : 0;
}
