import { classifyBubbleCategory } from './bubbleCategories.js';

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
const DEFAULT_VISIBLE_LIMIT = 24;
const MAX_PLACEMENT_ATTEMPTS = 720;

export const getBubbleActivity = (bubble = {}) => (
  (bubble.likes?.length || 0)
  + (bubble.sopros?.length || 0) * 1.5
  + (bubble.commentsCount ?? bubble.comments?.length ?? 0) * 1.4
);

const getBubbleId = (bubble) => String(bubble?._id || '');
const getParentId = (bubble) => String(bubble?.parentBubble?._id || bubble?.parentBubble || '');

const getCreatedAt = (bubble) => new Date(bubble?.createdAt || 0).getTime() || 0;

const getCategoryKey = (bubble) => classifyBubbleCategory(bubble).id;

const getCategoryActivity = (bubbles) => {
  const categories = new Map();
  bubbles.forEach((bubble) => {
    const category = classifyBubbleCategory(bubble);
    const current = categories.get(category.id) || { ...category, activity: 0, count: 0 };
    current.activity += getBubbleActivity(bubble) + 1;
    current.count += 1;
    categories.set(category.id, current);
  });
  return [...categories.values()].sort((a, b) => (
    b.activity - a.activity || b.count - a.count || a.label.localeCompare(b.label, 'pt-BR')
  ));
};

const getStableAngle = (value = '') => {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) >>> 0;
  }
  return (hash / 0xffffffff) * Math.PI * 2;
};

const circleFits = (x, y, radius, placed, bounds) => {
  if (x - radius < bounds.left || x + radius > bounds.right) return false;
  if (y - radius < bounds.top || y + radius > bounds.bottom) return false;

  return placed.every((item) => {
    const minDistance = radius + item.radius + bounds.gap;
    return Math.hypot(x - item.x, y - item.y) >= minDistance;
  });
};

const findPosition = (target, radius, placed, bounds, phase) => {
  for (let attempt = 0; attempt < MAX_PLACEMENT_ATTEMPTS; attempt += 1) {
    const distance = attempt === 0 ? 0 : 5 + Math.sqrt(attempt) * 5.5;
    const angle = phase + attempt * GOLDEN_ANGLE;
    const x = target.x + Math.cos(angle) * distance;
    const y = target.y + Math.sin(angle) * distance;
    if (circleFits(x, y, radius, placed, bounds)) return { x, y };
  }

  const step = Math.max(12, radius * 0.72 + bounds.gap * 0.45);
  for (let y = bounds.top + radius; y <= bounds.bottom - radius; y += step) {
    for (let x = bounds.left + radius; x <= bounds.right - radius; x += step) {
      if (circleFits(x, y, radius, placed, bounds)) return { x, y };
    }
  }
  return null;
};

const getCategoryAnchor = (categoryIndex, categoryCount, center, bounds, viewport) => {
  if (categoryIndex === 0 || categoryCount === 1) return center;

  const index = categoryIndex - 1;
  const angle = -Math.PI / 2 + index * GOLDEN_ANGLE;
  const ring = Math.floor(index / 6);
  const radiusX = Math.min((bounds.right - bounds.left) * 0.31, viewport.width * (0.18 + ring * 0.055));
  const radiusY = Math.min((bounds.bottom - bounds.top) * 0.30, viewport.height * (0.13 + ring * 0.045));
  return {
    x: center.x + Math.cos(angle) * radiusX,
    y: center.y + Math.sin(angle) * radiusY,
  };
};

/**
 * Select a compact, conversation-first set of bubbles for the visible map.
 * Each mother's conversation is followed by up to two of its most active children.
 */
export const selectFeedBubbles = (bubbles = [], limit = DEFAULT_VISIBLE_LIMIT) => {
  const unique = new Map();
  bubbles.forEach((bubble) => {
    const id = getBubbleId(bubble);
    if (id && !bubble.diedAt) unique.set(id, bubble);
  });

  const all = [...unique.values()];
  const byId = new Map(all.map((bubble) => [getBubbleId(bubble), bubble]));
  const childrenByParent = new Map();
  all.forEach((bubble) => {
    const parentId = getParentId(bubble);
    if (!parentId || !byId.has(parentId)) return;
    const children = childrenByParent.get(parentId) || [];
    children.push(bubble);
    childrenByParent.set(parentId, children);
  });

  const roots = all.filter((bubble) => !getParentId(bubble) || !byId.has(getParentId(bubble)));
  roots.sort((a, b) => (
    getBubbleActivity(b) - getBubbleActivity(a)
    || getCreatedAt(b) - getCreatedAt(a)
    || getBubbleId(a).localeCompare(getBubbleId(b))
  ));

  const rankedChildren = new Map();
  roots.forEach((root) => {
    const children = (childrenByParent.get(getBubbleId(root)) || []).sort((a, b) => (
      getBubbleActivity(b) - getBubbleActivity(a)
      || getCreatedAt(b) - getCreatedAt(a)
    ));
    rankedChildren.set(getBubbleId(root), children);
  });

  const rootsByTopic = new Map();
  roots.forEach((root) => {
    const topicId = getCategoryKey(root);
    const topicRoots = rootsByTopic.get(topicId) || [];
    topicRoots.push(root);
    rootsByTopic.set(topicId, topicRoots);
  });
  const topicOrder = [...rootsByTopic.values()].sort((a, b) => (
    getBubbleActivity(b[0]) - getBubbleActivity(a[0]) || getBubbleId(a[0]).localeCompare(getBubbleId(b[0]))
  ));

  const selected = [];
  const selectedIds = new Set();
  const add = (bubble) => {
    if (!bubble || selected.length >= limit || selectedIds.has(getBubbleId(bubble))) return;
    selected.push(bubble);
    selectedIds.add(getBubbleId(bubble));
  };

  // Give each topic one active mother conversation before showing more from a single topic.
  topicOrder.forEach((topicRoots) => add(topicRoots[0]));
  // Replies appear beside their conversation early, making the family relation visible.
  topicOrder.forEach((topicRoots) => add(rankedChildren.get(getBubbleId(topicRoots[0]))?.[0]));
  for (let rootIndex = 1; rootIndex < Math.max(...topicOrder.map((group) => group.length), 0); rootIndex += 1) {
    topicOrder.forEach((topicRoots) => add(topicRoots[rootIndex]));
  }
  for (let childIndex = 1; childIndex < 3 && selected.length < limit; childIndex += 1) {
    topicOrder.forEach((topicRoots) => topicRoots.forEach((root) => (
      add(rankedChildren.get(getBubbleId(root))?.[childIndex])
    )));
  }
  // Keep deeper replies and remaining conversations reachable via "Mostrar mais".
  all.forEach(add);

  return selected;
};

/**
 * Positions bubbles by theme and parent conversation, then resolves collisions
 * inside the area left clear for the feed controls and bottom navigation.
 */
export const layoutFeedBubbles = (bubbles = [], viewport = {}, options = {}) => {
  if (!bubbles.length) return [];

  const width = Math.max(280, Number(viewport.width) || 1280);
  const height = Math.max(360, Number(viewport.height) || 720);
  const topInset = Math.max(0, Number(options.topInset) || 0);
  const bottomInset = Math.max(0, Number(options.bottomInset) || 0);
  const gap = Math.max(12, Number(options.gap) || 14);
  const top = Math.max(height * 0.24, topInset + 12);
  const bottom = Math.min(height * 0.84, height - bottomInset - 12);
  const side = Math.max(12, width * 0.035);
  const bounds = { left: side, right: width - side, top, bottom, gap };
  const fieldWidth = bounds.right - bounds.left;
  const fieldHeight = bounds.bottom - bounds.top;
  const areaLimit = Math.sqrt((fieldWidth * fieldHeight) / bubbles.length) * 1.22;
  const densityScale = options.densityScale ?? 1;
  const maxDiameter = Math.max(60, Math.min(184, width * 0.25, height * 0.19, areaLimit)) * densityScale;
  const minDiameter = Math.min(maxDiameter, Math.max(54, maxDiameter * 0.70));
  const maxActivity = Math.max(1, ...bubbles.map(getBubbleActivity));

  const categories = getCategoryActivity(bubbles);
  const categoryIndexes = new Map(categories.map((category, index) => [category.id, index]));
  const center = { x: width / 2, y: top + fieldHeight * 0.5 };
  const anchors = new Map(categories.map((category, index) => [
    category.id,
    getCategoryAnchor(index, categories.length, center, bounds, { width, height }),
  ]));
  const visibleIds = new Set(bubbles.map(getBubbleId));
  const roots = bubbles.filter((bubble) => !visibleIds.has(getParentId(bubble)) || !getParentId(bubble));
  const rootsByCategory = new Map();
  roots.forEach((bubble) => {
    const categoryId = getCategoryKey(bubble);
    const group = rootsByCategory.get(categoryId) || [];
    group.push(bubble);
    rootsByCategory.set(categoryId, group);
  });
  rootsByCategory.forEach((group) => group.sort((a, b) => (
    getBubbleActivity(b) - getBubbleActivity(a)
    || getCreatedAt(b) - getCreatedAt(a)
  )));

  const rootRank = new Map();
  rootsByCategory.forEach((group) => group.forEach((bubble, index) => rootRank.set(getBubbleId(bubble), index)));
  const ordered = [...bubbles].sort((a, b) => {
    const aParent = getParentId(a);
    const bParent = getParentId(b);
    const aHasVisibleParent = visibleIds.has(aParent);
    const bHasVisibleParent = visibleIds.has(bParent);
    if (aHasVisibleParent !== bHasVisibleParent) return aHasVisibleParent ? 1 : -1;
    const aCategory = categoryIndexes.get(getCategoryKey(a)) ?? categories.length;
    const bCategory = categoryIndexes.get(getCategoryKey(b)) ?? categories.length;
    return aCategory - bCategory
      || (rootRank.get(getBubbleId(a)) ?? 0) - (rootRank.get(getBubbleId(b)) ?? 0)
      || getBubbleActivity(b) - getBubbleActivity(a);
  });

  const placed = [];
  const placedById = new Map();
  const rootsPlacedByCategory = new Map();

  ordered.forEach((bubble, index) => {
    const id = getBubbleId(bubble);
    const category = classifyBubbleCategory(bubble);
    const activity = getBubbleActivity(bubble);
    const normalized = Math.sqrt(activity / maxActivity);
    const diameter = minDiameter + (maxDiameter - minDiameter) * (0.25 + normalized * 0.75);
    const radius = diameter / 2;
    const parentId = getParentId(bubble);
    const parent = placedById.get(parentId);
    const categoryAnchor = anchors.get(category.id) || center;
    let target = categoryAnchor;

    if (parent) {
      const phase = getStableAngle(id);
      const distance = parent.radius + radius + gap + 12;
      target = {
        x: parent.x + Math.cos(phase) * distance,
        y: parent.y + Math.sin(phase) * distance,
      };
    } else {
      const sameCategoryRoots = rootsPlacedByCategory.get(category.id) || [];
      if (sameCategoryRoots.length) {
        const rank = sameCategoryRoots.length;
        const phase = rank * GOLDEN_ANGLE + getStableAngle(id) * 0.25;
        const distance = radius + sameCategoryRoots[0].radius + gap + 18 + Math.sqrt(rank) * (maxDiameter * 0.42);
        target = {
          x: categoryAnchor.x + Math.cos(phase) * distance,
          y: categoryAnchor.y + Math.sin(phase) * distance,
        };
      }
    }

    let size = diameter;
    let position = null;
    for (const scale of [1, 0.88, 0.76, 0.64, 0.52, 0.4]) {
      size = Math.max(36, diameter * scale);
      const phase = getStableAngle(id) + index * 0.07;
      position = findPosition(target, size / 2, placed, bounds, phase);
      if (position) break;
    }

    if (!position) {
      const phase = getStableAngle(id);
      const fallback = { x: center.x, y: center.y };
      position = findPosition(fallback, size / 2, placed, bounds, phase);
    }
    if (!position) return;

    const node = {
      bubble,
      id,
      category,
      activity,
      size,
      radius: size / 2,
      x: position.x,
      y: position.y,
      parentId,
      hasChildren: (bubble.children?.length || 0) > 0 || bubbles.some((candidate) => getParentId(candidate) === id),
      isLeaked: Boolean(bubble.hasLeaked),
    };
    placed.push(node);
    placedById.set(id, node);
    if (!parent) {
      const sameCategoryRoots = rootsPlacedByCategory.get(category.id) || [];
      sameCategoryRoots.push(node);
      rootsPlacedByCategory.set(category.id, sameCategoryRoots);
    }
  });

  // Retry only crowded maps. Keep the same deterministic topic placement and
  // reserve room for conversations that otherwise could not be positioned.
  if (placed.length < bubbles.length && densityScale > 0.6) {
    const retry = layoutFeedBubbles(bubbles, viewport, {
      ...options,
      densityScale: Math.max(0.6, densityScale - 0.2),
    });
    if (retry.length > placed.length) return retry;
  }
  return placed;
};

export { DEFAULT_VISIBLE_LIMIT };

// Move somente a câmera. As coordenadas e os tamanhos das bolhas permanecem iguais.
export const getMobileMapCamera = (nodes, world, viewport) => {
  if (!nodes.length) return { x: 0, y: 0 };
  const { width, height } = viewport;
  const originX = (world.width - width) / 2;
  const originY = (world.height - height) / 2;
  const top = height <= 500 ? 64 : 96;
  const bottom = height - (height <= 500 ? 108 : 144);
  if (bottom <= top) return { x: 0, y: 0 };
  const maxX = Math.min(width * 0.18, Math.max(0, originX));
  const maxY = Math.min(height * 0.2, Math.max(0, originY));
  const controls = [
    { left: 0, right: width, top: 0, bottom: top },
    { left: 0, right: width, top: height - 64, bottom: height },
    { left: Math.max(0, width - 232), right: width, top: height - 120, bottom: height - 62 },
    { left: width / 2 - 95, right: width / 2 + 95, top: height - 170, bottom: height - 130 },
  ];
  const overlaps = (x, y, radius, rect) => {
    const nearestX = Math.max(rect.left, Math.min(x, rect.right));
    const nearestY = Math.max(rect.top, Math.min(y, rect.bottom));
    return Math.hypot(x - nearestX, y - nearestY) < radius;
  };
  const score = (panX, panY) => {
    let total = 0;
    nodes.forEach((node, index) => {
      const x = node.x - originX + panX;
      const y = node.y - originY + panY;
      const r = node.radius;
      const fits = x - r >= 8 && x + r <= width - 8 && y - r >= top && y + r <= bottom;
      const intersects = x + r > 0 && x - r < width && y + r > top && y - r < bottom;
      total += fits ? (index === 0 ? 12 : 4) : intersects ? -1 : 0;
      if (controls.some((rect) => overlaps(x, y, r, rect))) total -= 18;
    });
    return total - Math.hypot(panX, panY) / Math.max(width, height);
  };
  let best = { x: 0, y: 0 };
  let bestScore = score(0, 0);
  for (let x = -Math.floor(maxX / 8) * 8; x <= maxX; x += 8) {
    for (let y = -Math.floor(maxY / 8) * 8; y <= maxY; y += 8) {
      const current = score(x, y);
      if (current > bestScore) {
        best = { x, y };
        bestScore = current;
      }
    }
  }
  return best;
};
