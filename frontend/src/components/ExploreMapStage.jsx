import { useEffect, useMemo, useRef, useState } from 'react';
import { LocateFixed } from 'lucide-react';
import { clampExplorePan, layoutExploreOrbs } from '../utils/exploreMapLayout';

function readCamera(key) {
  try {
    const stored = sessionStorage.getItem('bolha:explore-camera:' + key);
    if (stored) {
      sessionStorage.removeItem('bolha:explore-camera:' + key);
      const point = JSON.parse(stored);
      if (Number.isFinite(point.x) && Number.isFinite(point.y)) return point;
    }
  } catch { /* Storage may be unavailable. */ }
  return { x: 0, y: 0 };
}

export default function ExploreMapStage({ items, renderOrb, children, cameraRef, restoreKey, resetKey, active }) {
  const stageRef = useRef(null);
  const pointer = useRef(null);
  const dragged = useRef(false);
  const previousKey = useRef(resetKey);
  const [viewport, setViewport] = useState({ width: window.innerWidth, height: window.innerHeight });
  const [pan, setPan] = useState(() => readCamera(restoreKey));
  const [dragging, setDragging] = useState(false);
  const layout = useMemo(() => layoutExploreOrbs(items.length, viewport.width <= 700), [items.length, viewport.width]);

  useEffect(() => {
    const stage = stageRef.current;
    const update = () => {
      const { width, height } = stage.getBoundingClientRect();
      if (width && height) setViewport({ width, height });
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(stage);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (previousKey.current !== resetKey) {
      previousKey.current = resetKey;
      setPan(readCamera(restoreKey));
    }
  }, [resetKey, restoreKey]);
  useEffect(() => { cameraRef.current = pan; }, [pan, cameraRef]);

  const down = event => {
    if (!active || event.button !== 0 || event.target.closest('[data-explore-ui]')) return;
    pointer.current = { id: event.pointerId, x: event.clientX, y: event.clientY, origin: pan, target: event.target };
    dragged.current = false;
    try { event.target.setPointerCapture?.(event.pointerId); } catch { /* Pointer already released. */ }
  };
  const move = event => {
    const p = pointer.current;
    if (!p || p.id !== event.pointerId) return;
    const dx = event.clientX - p.x, dy = event.clientY - p.y;
    if (!dragged.current && Math.hypot(dx, dy) < 6) return;
    dragged.current = true;
    setDragging(true);
    setPan(clampExplorePan({ x: p.origin.x + dx, y: p.origin.y + dy }, layout, viewport));
  };
  const up = event => {
    const p = pointer.current;
    if (!p || p.id !== event.pointerId) return;
    pointer.current = null;
    setDragging(false);
    if (p.target.hasPointerCapture?.(event.pointerId)) p.target.releasePointerCapture(event.pointerId);
    window.setTimeout(() => { dragged.current = false; }, 0);
  };
  const focusOrb = event => {
    const target = event.target;
    if (!target.matches(':focus-visible') || !target.closest('.explore-map-world')) return;
    const rect = target.getBoundingClientRect(), bounds = stageRef.current.getBoundingClientRect();
    const dx = rect.left < bounds.left + 12 || rect.right > bounds.right - 12
      ? bounds.left + bounds.width / 2 - (rect.left + rect.width / 2) : 0;
    const dy = rect.top < bounds.top + 96 || rect.bottom > bounds.bottom - 90
      ? bounds.top + bounds.height / 2 - (rect.top + rect.height / 2) : 0;
    if (dx || dy) setPan(clampExplorePan({ x: pan.x + dx, y: pan.y + dy }, layout, viewport));
  };
  return <div ref={stageRef} className={'explore-map-stage' + (active ? ' is-active' : '') + (dragging ? ' is-dragging' : '')}
    onPointerDown={down} onPointerMove={move} onPointerUp={up}
    onPointerCancel={() => { pointer.current = null; dragged.current = false; setDragging(false); }}
    onFocusCapture={focusOrb} onClickCapture={event => {
      if (dragged.current && event.detail !== 0) { event.preventDefault(); event.stopPropagation(); dragged.current = false; }
    }}>
    <div className="explore-map-world" style={{ transform: `translate(${pan.x}px, ${pan.y}px)` }}>
      <div className="explore-map-core" data-explore-ui>{children}</div>
      {items.map((item, index) => <div key={item.type + ':' + (item._id || item.name)} className="explore-map-node"
        style={{ left: layout.positions[index].x, top: layout.positions[index].y, width: layout.orbSize, height: layout.orbSize }}>
        {renderOrb(item)}
      </div>)}
    </div>
    {active && <button type="button" className="explore-map-center" data-explore-ui aria-label="Centralizar exploração"
      onClick={() => setPan({ x: 0, y: 0 })}><LocateFixed size={20} aria-hidden="true" /></button>}
  </div>;
}
