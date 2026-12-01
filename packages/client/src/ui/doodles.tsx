import type { CSSProperties } from 'react';

/**
 * 손그림 낙서 장식 (전부 인라인 SVG, 외부 이미지 없음).
 * 선은 굵고 끝이 둥글게, 일부러 살짝 삐뚤게 그려 "작장 테이블 위 낙서" 느낌을 낸다.
 */

const INK = 'var(--ink)';
const line = { stroke: INK, strokeWidth: 4, strokeLinecap: 'round', strokeLinejoin: 'round', fill: 'none' } as const;

interface DoodleProps {
  size?: number;
  color?: string;
  className?: string;
  style?: CSSProperties;
}

export function Star({ size = 40, color = 'var(--pop-yellow)', className, style }: DoodleProps) {
  return (
    <svg viewBox="0 0 50 50" width={size} height={size} className={className} style={style} aria-hidden>
      <path d="M25 4 L31 18 L46 19 L34 29 L38 45 L25 36 L12 45 L16 29 L4 19 L19 18 Z" {...line} fill={color} strokeWidth={3.5} />
    </svg>
  );
}

export function Sparkle({ size = 30, color = 'var(--pop-pink)', className, style }: DoodleProps) {
  return (
    <svg viewBox="0 0 40 40" width={size} height={size} className={className} style={style} aria-hidden>
      <path d="M20 3 C21 15 25 19 37 20 C25 21 21 25 20 37 C19 25 15 21 3 20 C15 19 19 15 20 3 Z" {...line} fill={color} strokeWidth={3} />
    </svg>
  );
}

export function Swirl({ size = 50, color = INK, className, style }: DoodleProps) {
  return (
    <svg viewBox="0 0 60 60" width={size} height={size} className={className} style={style} aria-hidden>
      <path d="M30 30 C33 27 36 31 33 35 C29 40 21 36 22 29 C23 20 35 17 41 24 C48 33 41 47 29 47 C16 47 10 35 13 24" {...line} stroke={color} />
    </svg>
  );
}

export function Arrow({ size = 70, color = 'var(--pop-red)', className, style }: DoodleProps) {
  return (
    <svg viewBox="0 0 90 50" width={size} height={(size * 50) / 90} className={className} style={style} aria-hidden>
      <path d="M6 38 C24 10 52 8 78 22" {...line} stroke={color} strokeWidth={5} />
      <path d="M64 12 L80 22 L66 34" {...line} stroke={color} strokeWidth={5} />
    </svg>
  );
}

/** 방장 왕관 */
export function Crown({ size = 34, className, style }: DoodleProps) {
  return (
    <svg viewBox="0 0 50 40" width={size} height={(size * 40) / 50} className={className} style={style} aria-label="방장" role="img">
      <path d="M6 32 L4 10 L16 20 L25 5 L34 20 L46 9 L44 32 Z" {...line} fill="var(--pop-yellow)" strokeWidth={3.5} />
      <path d="M7 32 L43 32" {...line} strokeWidth={3.5} />
      <circle cx="25" cy="5" r="3" fill="var(--pop-red)" stroke={INK} strokeWidth={2} />
    </svg>
  );
}

/** 주사위 (작장 소품) */
export function Dice({ size = 46, pips = 5, className, style }: DoodleProps & { pips?: 1 | 2 | 3 | 4 | 5 | 6 }) {
  const P: Record<number, [number, number][]> = {
    1: [[25, 25]],
    2: [[16, 16], [34, 34]],
    3: [[15, 15], [25, 25], [35, 35]],
    4: [[16, 16], [34, 16], [16, 34], [34, 34]],
    5: [[15, 15], [35, 15], [25, 25], [15, 35], [35, 35]],
    6: [[16, 13], [34, 13], [16, 25], [34, 25], [16, 37], [34, 37]],
  };
  return (
    <svg viewBox="0 0 50 50" width={size} height={size} className={className} style={style} aria-hidden>
      <rect x="4" y="4" width="42" height="42" rx="10" {...line} fill="#fff" strokeWidth={3.5} />
      {P[pips]!.map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r={pips === 1 ? 6 : 4} fill={pips === 1 ? 'var(--pop-red)' : INK} />
      ))}
    </svg>
  );
}

/** 점봉 (점수 막대) */
export function ScoreStick({ size = 120, dots = 1, color = 'var(--pop-red)', className, style }: DoodleProps & { dots?: 1 | 4 }) {
  return (
    <svg viewBox="0 0 120 18" width={size} height={(size * 18) / 120} className={className} style={style} aria-hidden>
      <rect x="3" y="3" width="114" height="12" rx="6" {...line} fill="#fff" strokeWidth={3} />
      {dots === 1 ? (
        <circle cx="60" cy="9" r="3.5" fill={color} />
      ) : (
        [42, 54, 66, 78].map((x) => <circle key={x} cx={x} cy="9" r="2.6" fill={INK} />)
      )}
    </svg>
  );
}

/** 작은 패 낙서 (통수 무늬) */
export function TileDoodle({ size = 44, pins = 2, className, style }: DoodleProps & { pins?: 1 | 2 | 3 }) {
  const spots: Record<number, [number, number][]> = { 1: [[20, 28]], 2: [[20, 17], [20, 39]], 3: [[11, 13], [20, 28], [29, 43]] };
  return (
    <svg viewBox="0 0 40 56" width={(size * 40) / 56} height={size} className={className} style={style} aria-hidden>
      <rect x="4" y="7" width="32" height="46" rx="6" fill="var(--pop-mint)" stroke={INK} strokeWidth={3} />
      <rect x="4" y="3" width="32" height="46" rx="6" fill="#fffdf5" stroke={INK} strokeWidth={3} />
      {spots[pins]!.map(([x, y], i) => (
        <g key={i} transform="translate(0,-2)">
          <circle cx={x} cy={y} r={pins === 1 ? 10 : 7} fill="none" stroke={i % 2 ? 'var(--pop-blue)' : 'var(--pop-red)'} strokeWidth={3} />
          <circle cx={x} cy={y} r={2.5} fill={INK} />
        </g>
      ))}
    </svg>
  );
}

/** 밑줄 낙서 */
export function Scribble({ width = 160, color = 'var(--pop-red)', className, style }: { width?: number; color?: string; className?: string; style?: CSSProperties }) {
  return (
    <svg viewBox="0 0 160 16" width={width} height={(width * 16) / 160} className={className} style={style} aria-hidden>
      <path d="M4 10 C30 4 50 14 80 8 C105 3 130 13 156 6" {...line} stroke={color} strokeWidth={4} />
    </svg>
  );
}
