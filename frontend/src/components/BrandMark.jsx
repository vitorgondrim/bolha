export default function BrandMark({ compact = false }) {
  return (
    <span className={`brand-mark${compact ? ' brand-mark--compact' : ''}`}>
      <span className="brand-mark__icon" aria-hidden="true">
        <svg viewBox="0 0 32 32" fill="none">
          <circle cx="14" cy="17" r="9" stroke="currentColor" strokeWidth="1.6" />
          <circle cx="20" cy="13" r="6" stroke="currentColor" strokeWidth="1.4" />
          <circle cx="11" cy="14" r="2" fill="var(--color-neon-lime)" />
        </svg>
      </span>
      <span className="brand-mark__copy">
        <strong>bolha</strong>
        {!compact && <small>Rede social efêmera</small>}
      </span>
    </span>
  );
}
