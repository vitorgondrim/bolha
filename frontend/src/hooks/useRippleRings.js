import { useCallback, useState } from 'react';

let ringIdCounter = 0;

export default function useRippleRings() {
  const [rings, setRings] = useState([]);

  const addRing = useCallback((type = 'sopro', colorRgb = '57, 255, 20') => {
    const id = ++ringIdCounter;
    const ring = {
      id,
      colorRgb,
      scale: type === 'sopro' ? 1.8 : 2.5,
      duration: type === 'sopro' ? 0.8 : 1.5,
    };
    setRings((current) => [...current, ring]);
    setTimeout(() => {
      setRings((current) => current.filter((item) => item.id !== id));
    }, ring.duration * 1000 + 100);
  }, []);

  const triggerSopro = useCallback(() => addRing('sopro', '57, 255, 20'), [addRing]);
  const triggerAttention = useCallback(() => addRing('attention', '245, 158, 11'), [addRing]);

  return { rings, triggerSopro, triggerAttention };
}
