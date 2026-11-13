import React from 'react';

interface CircularHealthRingProps {
  score: number;
  size?: number;
  strokeWidth?: number;
}

export const CircularHealthRing: React.FC<CircularHealthRingProps> = ({
  score,
  size = 42,
  strokeWidth = 3.5,
}) => {
  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (clamped / 100) * circumference;

  const strokeColor =
    clamped >= 80 ? '#059669' : clamped >= 65 ? '#D97706' : '#E11D48';

  return (
    <div
      className="relative inline-flex items-center justify-center shrink-0"
      style={{ width: size, height: size }}
      aria-label={`Health score ${clamped} percent`}
    >
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="rgba(30, 36, 51, 0.14)"
          strokeWidth={strokeWidth}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={strokeColor}
          strokeWidth={strokeWidth}
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          strokeLinecap="round"
        />
      </svg>
      <span className="absolute font-mono text-[11px] font-bold tabular-nums text-[#1E2433]">
        {clamped}
      </span>
    </div>
  );
};
