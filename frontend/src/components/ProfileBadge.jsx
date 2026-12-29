import { useId } from 'react';

const tierColors = { Bronze: ['#e0aa79', '#865334'], Prata: ['#e0e8e8', '#74878c'], Ouro: ['#f4d184', '#a47832'], Neon: ['#b1ebd2', '#4b9581'] };
const marks = {
  fura_bolha: 'M8 14l5-5 5 5M13 9v10',
  soprador_lendario: 'M7 12c4-5 7 5 13 0M7 16c4-4 7 4 12 0',
  o_estouro: 'M13 7l2 5 5 1-5 2-2 5-2-5-5-2 5-1z',
  sobrevivente: 'M9 9h8M9 19h8M10 9c0 4 6 5 6 8l-6 2c0-4 6-5 6-10',
};

export default function ProfileBadge({ badge }) {
  const gradient = useId();
  const [light, dark] = tierColors[badge.tier] || tierColors.Bronze;
  const label = `${badge.name} · ${badge.tier}`;
  return <span className="profile-badge-art" role="img" aria-label={label} title={label} data-label={label} tabIndex={0}>
    <svg viewBox="0 0 26 26" aria-hidden="true">
      <defs><linearGradient id={gradient} x2="0.8" y2="1"><stop stopColor={light} /><stop offset="1" stopColor={dark} /></linearGradient></defs>
      <circle cx="13" cy="13" r="11.5" fill={`url(#${gradient})`} stroke={light} strokeWidth="1" />
      <circle cx="13" cy="13" r="9" fill="none" stroke={dark} strokeWidth=".8" />
      <path d={marks[badge.id]} fill="none" stroke="#24322c" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  </span>;
}
