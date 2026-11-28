import React from 'react';

interface LogoRombelProps {
  className?: string;
  size?: number;
}

export const LogoRombel: React.FC<LogoRombelProps> = ({ className = 'w-full h-full', size }) => {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 100 100"
      className={className}
      width={size}
      height={size}
      fill="none"
    >
      <defs>
        <linearGradient id="shieldGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#1E3A8A" />
          <stop offset="50%" stopColor="#0F172A" />
          <stop offset="100%" stopColor="#1E293B" />
        </linearGradient>
        <linearGradient id="goldGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#FDE047" />
          <stop offset="50%" stopColor="#EAB308" />
          <stop offset="100%" stopColor="#CA8A04" />
        </linearGradient>
        <linearGradient id="flameGrad" x1="0%" y1="100%" x2="0%" y2="0%">
          <stop offset="0%" stopColor="#EF4444" />
          <stop offset="50%" stopColor="#F97316" />
          <stop offset="100%" stopColor="#FACC15" />
        </linearGradient>
      </defs>

      {/* Shield Base */}
      <path
        d="M 50 4 Q 85 4 88 32 C 88 64 50 96 50 96 C 50 96 12 64 12 32 Q 15 4 50 4 Z"
        fill="url(#shieldGrad)"
        stroke="url(#goldGrad)"
        strokeWidth="3.5"
      />

      {/* Inner Rim Accent */}
      <path
        d="M 50 10 Q 79 10 82 34 C 82 60 50 88 50 88 C 50 88 18 60 18 34 Q 21 10 50 10 Z"
        fill="none"
        stroke="#FDE047"
        strokeWidth="1"
        strokeDasharray="3 2"
        opacity="0.6"
      />

      {/* Open Book (Education / Rombel) */}
      <path
        d="M 28 54 Q 50 48 50 56 Q 50 48 72 54 L 72 72 Q 50 66 50 74 Q 50 66 28 72 Z"
        fill="#FFFFFF"
        opacity="0.95"
      />
      <path
        d="M 50 56 L 50 74"
        stroke="#0F172A"
        strokeWidth="1.5"
      />

      {/* Torch & Flame (Karang Taruna Spirit) */}
      {/* Torch Handle */}
      <path
        d="M 47 48 L 53 48 L 51 60 L 49 60 Z"
        fill="url(#goldGrad)"
        stroke="#A16207"
        strokeWidth="0.8"
      />
      {/* Flame */}
      <path
        d="M 50 22 C 55 28 58 35 55 42 C 52 46 48 46 45 42 C 42 35 45 28 50 22 Z"
        fill="url(#flameGrad)"
      />
      <path
        d="M 50 28 C 52 32 54 36 52 40 C 50 42 48 42 47 40 C 45 36 47 32 50 28 Z"
        fill="#FEF08A"
      />

      {/* 5 Stars of Pancasila */}
      <circle cx="50" cy="15" r="2.2" fill="#FDE047" />
      <circle cx="38" cy="19" r="1.8" fill="#FDE047" />
      <circle cx="62" cy="19" r="1.8" fill="#FDE047" />
      <circle cx="30" cy="26" r="1.5" fill="#FDE047" />
      <circle cx="70" cy="26" r="1.5" fill="#FDE047" />

      {/* Golden Ribbon Banner */}
      <path
        d="M 22 78 L 78 78 L 72 86 L 28 86 Z"
        fill="url(#goldGrad)"
        stroke="#854D0E"
        strokeWidth="1"
      />
      <text
        x="50"
        y="84"
        textAnchor="middle"
        fontSize="6"
        fontWeight="900"
        fill="#1E293B"
        fontFamily="sans-serif"
        letterSpacing="1"
      >
        KTCT
      </text>
    </svg>
  );
};

export default LogoRombel;
