import { useEffect, useMemo, useState } from 'react';

// Remove da apresentação dados em cache assim que o prazo termina, inclusive
// ao retornar de uma aba suspensa. O servidor continua sendo a autoridade.
export function useLiveBubbles(items) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    let timer;
    const schedule = () => {
      clearTimeout(timer);
      const current = Date.now();
      setNow(current);
      const deadlines = [];
      const collect = rows => rows.forEach(row => {
        const deadline = Date.parse(row.expiresAt);
        if (deadline > current) deadlines.push(deadline);
        if (Array.isArray(row.children)) collect(row.children);
      });
      collect(items);
      if (deadlines.length) timer = setTimeout(schedule, Math.min(2147483647, Math.min(...deadlines) - current + 1));
    };
    schedule();
    window.addEventListener('pageshow', schedule);
    document.addEventListener('visibilitychange', schedule);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('pageshow', schedule);
      document.removeEventListener('visibilitychange', schedule);
    };
  }, [items]);
  return useMemo(() => {
    const filter = rows => rows.filter(row => !row.diedAt &&
      (!row.expiresAt || Date.parse(row.expiresAt) > now))
      .map(row => Array.isArray(row.children) ? { ...row, children: filter(row.children) } : row);
    return filter(items);
  }, [items, now]);
}
