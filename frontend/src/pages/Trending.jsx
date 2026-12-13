import { useCallback, useEffect, useState } from 'react';
import api from '../services/api';

const PERIOD_MS = 24 * 60 * 60 * 1000;
const REFRESH_INTERVAL = 60_000;

const getScore = (bubble) => (
  (bubble.likes?.length || 0)
  + (bubble.commentsCount ?? bubble.comments?.length ?? 0) * 3
  + (bubble.sopros?.length || 0) * 4
  - (bubble.dislikes?.length || 0) * 2
);

export function useTrendingBubbles(enabled = true) {
  const [bubbles, setBubbles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(false);

  const refresh = useCallback(async ({ quiet = false } = {}) => {
    if (quiet) setRefreshing(true);
    else setLoading(true);

    try {
      const [leakedRes, allRes] = await Promise.all([
        api.get('/bubbles/leaked?limit=20'),
        api.get('/bubbles?limit=50'),
      ]);
      const unique = new Map();
      [...(leakedRes.data.leaks || []), ...(allRes.data.bubbles || [])]
        .forEach((bubble) => unique.set(bubble._id, bubble));
      const cutoff = Date.now() - PERIOD_MS;
      const ranked = [...unique.values()]
        .filter((bubble) => {
          const activityAt = new Date(bubble.updatedAt || bubble.createdAt).getTime();
          return Number.isFinite(activityAt) && activityAt >= cutoff;
        })
        .map((bubble) => ({ ...bubble, score: getScore(bubble) }))
        .sort((a, b) => b.score - a.score
          || new Date(b.updatedAt || b.createdAt) - new Date(a.updatedAt || a.createdAt))
        .slice(0, 15);
      setBubbles(ranked);
      setError(false);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (!enabled) return undefined;
    refresh();
    const interval = setInterval(() => refresh({ quiet: true }), REFRESH_INTERVAL);
    return () => clearInterval(interval);
  }, [enabled, refresh]);

  return { bubbles, loading, refreshing, error, refresh };
}
