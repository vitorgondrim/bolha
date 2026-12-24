export function formatLifetimeGain(milliseconds) {
  if (!Number.isFinite(milliseconds) || milliseconds <= 0) return '';
  const seconds = Math.round(milliseconds / 1000);
  if (seconds < 1) return '<1s';
  if (seconds % 60 === 0) return `+${seconds / 60}min`;
  if (seconds >= 60) return `+${Math.floor(seconds / 60)}min ${seconds % 60}s`;
  return `+${seconds}s`;
}
