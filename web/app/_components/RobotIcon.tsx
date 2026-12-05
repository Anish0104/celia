// A plain, generic grey robot: the unguarded agent in Act 5 (deliberately not Celia).
export default function RobotIcon({ size = 96 }: { size?: number }) {
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} role="img" aria-label="A generic AI agent with no safety layer">
      <line x1="50" y1="8" x2="50" y2="22" stroke="#7d7a77" strokeWidth="4" strokeLinecap="round" />
      <circle cx="50" cy="8" r="5" fill="#8f8b87" />
      <rect x="18" y="22" width="64" height="50" rx="10" fill="#5e5b58" stroke="#77736f" strokeWidth="2" />
      <rect x="28" y="36" width="16" height="10" rx="2" fill="#b9b5b0" />
      <rect x="56" y="36" width="16" height="10" rx="2" fill="#b9b5b0" />
      <rect x="34" y="56" width="32" height="5" rx="2" fill="#8f8b87" />
      <rect x="10" y="38" width="8" height="18" rx="3" fill="#4d4a47" />
      <rect x="82" y="38" width="8" height="18" rx="3" fill="#4d4a47" />
      <rect x="30" y="74" width="40" height="18" rx="6" fill="#4d4a47" />
    </svg>
  );
}
