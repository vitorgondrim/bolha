const idOf = (value) => String(value && typeof value === "object" ? value._id || value.id || "" : value || "");

// O mapa devolve bolhas filhas dentro de children, inclusive do mesmo assunto.
function flattenBubbles(bubbles) {
  const result = [];
  const seen = new Set();
  function visit(items) {
    for (const bubble of Array.isArray(items) ? items : []) {
      const id = idOf(bubble);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      result.push(bubble);
      visit(bubble.children);
    }
  }
  visit(bubbles);
  return result;
}

// A ordem de entrada desempata candidatos. Nenhuma pontuação de popularidade é criada.
export function selectRelatedBubble(bubbles, current, visited = [], now = Date.now()) {
  if (!current || !idOf(current)) return null;
  const currentId = idOf(current);
  const author = idOf(current.author);
  const seen = new Set(visited.map(String));
  const candidates = flattenBubbles(bubbles).filter((bubble) => {
    const id = idOf(bubble);
    return id !== currentId &&
      !bubble.diedAt && !bubble.isHiddenByModeration && !bubble.isPrivate &&
      new Date(bubble.expiresAt).getTime() > now;
  });
  const rank = (bubble) => (author && idOf(bubble.author) && idOf(bubble.author) !== author ? 0 : 2) +
    (seen.has(idOf(bubble)) ? 1 : 0);
  return candidates.reduce((best, item) => !best || rank(item) < rank(best) ? item : best, null);
}
