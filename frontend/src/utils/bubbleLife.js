export const BUBBLE_LIFE_MAX_MS = 48 * 60 * 60 * 1000;

export function getBubbleLife(expiresAt, now) {
  if (!expiresAt) return null;
  const end = new Date(expiresAt).getTime();
  if (!Number.isFinite(end) || !Number.isFinite(now)) return null;
  const remaining = Math.max(0, end - now);
  const minutes = Math.ceil(remaining / 60000);
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  const short = remaining <= 0 ? 'Expirada' : remaining < 60000
    ? 'Menos de 1 min'
    : hours ? `${hours}h${rest ? ` ${rest}min` : ''}` : `${rest}min`;
  return { fraction: Math.min(1, remaining / BUBBLE_LIFE_MAX_MS), short };
}

// Update only the expiry returned by a confirmed action. Keep activity and
// ordering unchanged while the user is viewing the map.
export function updateCachedBubbleExpiry(cached, bubbleId, expiresAt) {
  if (!Array.isArray(cached?.pages) || !bubbleId || !expiresAt) return cached;
  let changed = false;
  const update = (bubble) => {
    if (!bubble) return bubble;
    if (String(bubble._id) === String(bubbleId)) {
      changed = true;
      return { ...bubble, expiresAt };
    }
    if (!Array.isArray(bubble.children)) return bubble;
    const children = bubble.children.map(update);
    return children.some((child, index) => child !== bubble.children[index]) ? { ...bubble, children } : bubble;
  };
  const pages = cached.pages.map((page) => {
    if (!Array.isArray(page?.bubbles)) return page;
    const bubbles = page.bubbles.map(update);
    return bubbles.some((bubble, index) => bubble !== page.bubbles[index]) ? { ...page, bubbles } : page;
  });
  return changed ? { ...cached, pages } : cached;
}
