import { useLayoutEffect, useRef, useState } from "react";

export default function SceneBubbleCopy({ children, expanded, onExpand, triggerRef }) {
  const textRef = useRef(null);
  const [truncated, setTruncated] = useState(false);
  const [scrollable, setScrollable] = useState(false);

  useLayoutEffect(() => {
    const text = textRef.current;
    if (!text || expanded) return undefined;
    const measure = () => {
      const overflowing = text.scrollHeight > text.clientHeight + 1;
      const mobile = window.matchMedia("(max-width: 700px)").matches;
      setTruncated(mobile && overflowing);
      setScrollable(!mobile && overflowing);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(text);
    return () => observer.disconnect();
  }, [children, expanded]);

  return (
    <>
      <p ref={textRef} tabIndex={expanded || scrollable ? 0 : undefined}
        aria-label={scrollable ? "Texto da conversa" : undefined}
        className={`scene-copy${expanded ? " scene-copy--expanded" : " scene-copy--preview"}`}>
        {children}
      </p>
      {!expanded && truncated && (
        <button ref={triggerRef} type="button" className="scene-read-more" aria-expanded={expanded}
          onClick={() => onExpand(true)}>
          Ler mais
        </button>
      )}
    </>
  );
}
