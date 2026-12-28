import React from 'react';
import { AvatarId } from '../../types/multiplayer';

interface AvatarBadgeProps {
  avatarId: AvatarId;
  colorHex: number;
  size?: number;
}

export const AvatarBadge: React.FC<AvatarBadgeProps> = ({
  avatarId,
  colorHex,
  size = 36,
}) => {
  const accent = `#${colorHex.toString(16).padStart(6, '0')}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      className="rounded-lg shrink-0 bg-slate-900 border border-white/15"
      aria-hidden="true"
    >
      <rect width="48" height="48" rx="8" fill="#0f172a" />
      {/* Shoulders / vest */}
      <path d="M9 46 C10 35, 38 35, 39 46 Z" fill={accent} />
      <path d="M16 37 L24 44 L32 37" fill="none" stroke="#f8fafc" strokeWidth="2" opacity="0.85" />
      {/* Head */}
      <circle cx="24" cy="23" r="9.5" fill="#d49a6a" />

      {avatarId === 'capacete_laranja' && (
        <>
          <path d="M13 22 C13 13, 35 13, 35 22 Z" fill={accent} />
          <rect x="14" y="20" width="20" height="4.5" rx="2" fill="#0f172a" opacity="0.75" />
        </>
      )}
      {avatarId === 'bone_azul' && (
        <>
          <path d="M14 20 C14 13, 34 13, 34 20 Z" fill="#1d4ed8" />
          <rect x="14" y="18.5" width="24" height="3" rx="1.5" fill="#38bdf8" />
        </>
      )}
      {avatarId === 'jaqueta_verde' && (
        <>
          <path d="M14 19 C15 12, 33 12, 34 19 C30 16, 18 16, 14 19 Z" fill="#1c1917" />
          <circle cx="20.5" cy="23.5" r="1.3" fill="#0f172a" />
          <circle cx="27.5" cy="23.5" r="1.3" fill="#0f172a" />
        </>
      )}
      {avatarId === 'oculos_pro' && (
        <>
          <path d="M14 19 C15 12, 33 12, 34 19 Z" fill="#1e293b" />
          <rect x="16" y="20.5" width="7" height="4.2" rx="1.2" fill="#0f172a" stroke="#facc15" strokeWidth="1" />
          <rect x="25" y="20.5" width="7" height="4.2" rx="1.2" fill="#0f172a" stroke="#facc15" strokeWidth="1" />
          <line x1="23" y1="22.5" x2="25" y2="22.5" stroke="#facc15" strokeWidth="1" />
        </>
      )}
    </svg>
  );
};
