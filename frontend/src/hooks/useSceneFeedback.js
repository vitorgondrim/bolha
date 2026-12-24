import { useCallback, useEffect, useRef, useState } from 'react';

// O PATCH atual distingue a inclusão efetiva pela mensagem de confirmação.
export const isConfirmedLike = data => typeof data?.message === 'string' && data.message.includes('Curtida!');

export default function useSceneFeedback(id) {
  const current = useRef(null);
  const played = useRef(false);
  const timers = useRef({});
  const sequence = useRef(0);
  const [feedback, setFeedback] = useState(null);
  const [gain, setGain] = useState(null);
  const [announcement, setAnnouncement] = useState('');

  useEffect(() => {
    current.current = { id };
    played.current = false;
    setFeedback(null);
    setGain(null);
    setAnnouncement('');
    const activeTimers = timers.current;
    return () => {
      current.current = null;
      Object.values(activeTimers).forEach(window.clearTimeout);
      timers.current = {};
    };
  }, [id]);

  const getVisit = useCallback(() => current.current, []);

  const trigger = useCallback((kind, visit) => {
    if (!visit || current.current !== visit || (kind === 'like' && played.current)) return;
    const targetId = visit.id;
    if (kind === 'like') played.current = true;
    window.clearTimeout(timers.current[kind]);
    const stamp = ++sequence.current;
    setFeedback(previous => ({ ...(previous?.id === targetId ? previous : {}), id: targetId, [kind]: stamp }));
    timers.current[kind] = window.setTimeout(() => {
      setFeedback(previous => previous?.id === targetId && previous[kind] === stamp
        ? { ...previous, [kind]: 0 } : previous);
    }, kind === 'like' ? 1100 : 1350);
  }, []);

  const cancelLike = useCallback((visit) => {
    if (!visit || current.current !== visit) return;
    const targetId = visit.id;
    window.clearTimeout(timers.current.like);
    setFeedback(previous => previous?.id === targetId ? { ...previous, like: 0 } : previous);
    setGain(previous => previous?.id === targetId && previous.kind === 'like' ? null : previous);
  }, []);

  const showGain = useCallback((kind, milliseconds, visit) => {
    if (!visit || current.current !== visit || !Number.isFinite(milliseconds) || milliseconds <= 0) return;
    window.clearTimeout(timers.current.gain);
    const stamp = ++sequence.current;
    setGain({ id: visit.id, kind, milliseconds, stamp });
    setAnnouncement('');
    // A nova chave da região também permite anunciar ganhos iguais consecutivos.
    setAnnouncement({ stamp, milliseconds });
    timers.current.gain = window.setTimeout(() => setGain(null), 1750);
  }, []);

  return { feedback: feedback?.id === id ? feedback : null, gain: gain?.id === id ? gain : null,
    announcement, getVisit, trigger, cancelLike, showGain };
}
