import { useCallback, useState } from 'react';

let trailIdCounter = 0;

export default function useSoproTrails() {
  const [trails, setTrails] = useState([]);

  const spawnTrail = useCallback((fromX, fromY, toX, toY) => {
    const id = ++trailIdCounter;
    setTrails((current) => [...current, { id, fromX, fromY, toX, toY }]);
    setTimeout(() => {
      setTrails((current) => current.filter((trail) => trail.id !== id));
    }, 900);
    return id;
  }, []);

  return { trails, spawnTrail };
}
