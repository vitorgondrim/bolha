import { useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';

export function RippleRingsRenderer({ rings }) {
  return (
    <AnimatePresence>
      {rings.map((ring) => (
        <motion.div
          key={ring.id}
          className="absolute inset-0 rounded-full pointer-events-none"
          style={{ border: `1.5px solid rgba(${ring.colorRgb}, 0.5)` }}
          initial={{ opacity: 0.6, scale: 1 }}
          animate={{ opacity: 0, scale: ring.scale }}
          exit={{ opacity: 0 }}
          transition={{ duration: ring.duration, ease: [0.25, 0.1, 0.25, 1] }}
        />
      ))}
    </AnimatePresence>
  );
}

export function SoproTrailRenderer({ trails }) {
  return (
    <AnimatePresence>
      {trails.map((trail) => (
        <motion.div
          key={trail.id}
          className="fixed pointer-events-none z-50"
          initial={{ left: trail.fromX, top: trail.fromY, opacity: 0.8, scale: 0.5 }}
          animate={{ left: trail.toX, top: trail.toY, opacity: 0, scale: 0.2 }}
          transition={{ duration: 0.8, ease: [0.25, 0.1, 0.25, 1] }}
        >
          {[0, 1, 2].map((index) => (
            <div
              key={index}
              className="absolute rounded-full"
              style={{
                width: 3 + index * 1.5,
                height: 3 + index * 1.5,
                background: `rgba(57, 255, 20, ${0.5 - index * 0.15})`,
                filter: 'blur(2px)',
                left: index * 5,
                top: index * -4,
              }}
            />
          ))}
        </motion.div>
      ))}
    </AnimatePresence>
  );
}

export function ConnectionLines({ bubbles, userId }) {
  const connectedBubbles = useMemo(() => {
    if (!userId) return [];
    return bubbles.filter((bubble) =>
      bubble.likes?.includes(userId) || bubble.sopros?.includes(userId)
    );
  }, [bubbles, userId]);

  if (connectedBubbles.length === 0) return null;

  return (
    <svg className="absolute inset-0 pointer-events-none z-0" style={{ width: '100%', height: '100%' }}>
      {connectedBubbles.map((bubble, index) => {
        const x = bubble._posX || 50;
        const y = bubble._posY || 50;
        return (
          <motion.path
            key={`conn-${bubble._id}`}
            d={`M 50% 45% Q ${(50 + x) / 2}% ${(45 + y) / 2}%, ${x}% ${y}%`}
            stroke={`rgba(124, 58, 237, ${0.03 + (bubble._glowIntensity || 0.5) * 0.1})`}
            strokeWidth={0.5 + (bubble._glowIntensity || 0.5) * 1.2}
            fill="none"
            initial={{ pathLength: 0, opacity: 0 }}
            animate={{ pathLength: [0.6, 1, 0.6], opacity: [0.03, 0.12, 0.03] }}
            transition={{ duration: 4 + (index % 3) * 2, repeat: Infinity, ease: 'easeInOut', delay: index * 0.3 }}
          />
        );
      })}
    </svg>
  );
}
