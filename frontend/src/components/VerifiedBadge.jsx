import { BadgeCheck } from 'lucide-react';

const LABELS = {
  popular: 'Popular na Bolha',
  purchased: 'Assinante verificado',
  network: 'Reconhecido pela Bolha',
};

export default function VerifiedBadge({ verificationTypes = [], compact = false }) {
  const labels = [...new Set(verificationTypes)]
    .map((type) => LABELS[type])
    .filter(Boolean);

  if (labels.length === 0) return null;

  return (
    <span
      className="inline-flex items-center gap-1 text-sky-300"
      title={labels.join(' · ')}
      aria-label={`Conta verificada: ${labels.join(', ')}`}
    >
      <BadgeCheck aria-hidden="true" size={compact ? 15 : 18} />
      {!compact && <span className="text-xs font-medium">{labels.join(' · ')}</span>}
    </span>
  );
}
