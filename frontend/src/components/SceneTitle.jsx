import { useLayoutEffect, useRef } from "react";
import { fitSceneTitle } from "../utils/sceneTitleFit";

export default function SceneTitle({ children }) {
  const ref = useRef(null);

  useLayoutEffect(() => {
    const title = ref.current;
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!title || !context) return undefined;
    let lastWidth = 0;
    let active = true;
    function fit() {
      if (!active) return;
      const width = title.clientWidth;
      if (!width) return;
      lastWidth = width;
      title.style.removeProperty("font-size");
      const style = getComputedStyle(title);
      const base = parseFloat(style.fontSize);
      const minimum = Math.min(base, parseFloat(getComputedStyle(document.documentElement).fontSize) * 1.125);
      const spacing = parseFloat(style.letterSpacing) || 0;
      const size = fitSceneTitle(String(children), width, base, minimum, (text, pixels) => {
        context.font = `${style.fontStyle} ${style.fontWeight} ${pixels}px ${style.fontFamily}`;
        return context.measureText(text).width + Math.max(0, Array.from(text).length - 1) * spacing;
      });
      if (size < base) title.style.fontSize = `${size}px`;
    }
    fit();
    const observer = new ResizeObserver(() => {
      if (title.clientWidth !== lastWidth) fit();
    });
    observer.observe(title);
    window.addEventListener("resize", fit);
    document.fonts?.ready.then(fit);
    return () => {
      active = false;
      observer.disconnect();
      window.removeEventListener("resize", fit);
      title.style.removeProperty("font-size");
    };
  }, [children]);

  return <h1 ref={ref} className="scene-idea__title">{children}</h1>;
}
