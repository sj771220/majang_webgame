import { useEffect, useRef, useState, type CSSProperties } from 'react';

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

// ---------------------------------------------------------------------------
// 마스코트: 눈 달린 패 (엉뚱·약 올리는 느낌)
// ---------------------------------------------------------------------------

export type MascotMood = 'idle' | 'peek' | 'no' | 'yay';

/**
 * 1통 무늬 패에 눈·팔다리를 단 낙서 캐릭터.
 * - idle: 눈동자가 마우스를 따라감, 살짝 비죽 웃음
 * - peek: 비밀번호 입력 중. 두 손으로 눈을 가리지만 한쪽은 몰래 봄
 * - no: 로그인 실패. 고개를 도리도리
 * - yay: 성공. 만세
 */
export function Mascot({ mood = 'idle', size = 130, className, style }: { mood?: MascotMood; size?: number; className?: string; style?: CSSProperties }) {
  const ref = useRef<SVGSVGElement>(null);
  const [look, setLook] = useState({ x: 0, y: 0 });

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const el = ref.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const dx = e.clientX - (r.left + r.width / 2);
      const dy = e.clientY - (r.top + r.height * 0.35);
      const d = Math.hypot(dx, dy) || 1;
      const k = Math.min(1, d / 160);
      setLook({ x: (dx / d) * 4.5 * k, y: (dy / d) * 4.5 * k });
    };
    window.addEventListener('pointermove', onMove);
    return () => window.removeEventListener('pointermove', onMove);
  }, []);

  // 몰래 보는 쪽 눈은 오른쪽 아래를 흘끔
  const pupil = mood === 'peek' ? { x: 3, y: 2 } : mood === 'yay' ? { x: 0, y: -2 } : look;
  const animClass = mood === 'no' ? 'shake-no' : mood === 'yay' ? 'pop-in' : 'float';

  return (
    <svg
      ref={ref}
      viewBox="0 0 140 160"
      width={size}
      height={(size * 160) / 140}
      className={[animClass, className].filter(Boolean).join(' ')}
      style={{ overflow: 'visible', ...style }}
      aria-hidden
      // 같은 mood로 다시 바뀌어도 애니메이션이 다시 돌도록 key는 부모에서 관리
    >
      {/* 그림자 */}
      <ellipse cx="70" cy="152" rx="40" ry="6" fill="rgba(43,29,18,0.25)" />

      {/* 다리 */}
      <path d="M55 128 L52 146 L44 147" {...line} />
      <path d="M85 128 L88 146 L96 147" {...line} />

      {/* 팔 (손 위치는 기분에 따라) */}
      {mood === 'peek' ? (
        <>
          <path d="M30 80 C22 70 30 58 42 56" {...line} />
          <path d="M110 80 C118 72 112 66 100 66" {...line} />
        </>
      ) : mood === 'yay' ? (
        <>
          <path d="M30 78 C18 64 14 50 12 36" {...line} />
          <path d="M110 78 C122 64 126 50 128 36" {...line} />
        </>
      ) : (
        <>
          <path d="M30 84 C20 88 16 96 18 104" {...line} />
          <path d="M110 84 C120 86 126 92 128 100" {...line} />
        </>
      )}

      {/* 패 두께(뒷면 색) + 앞면 */}
      <rect x="30" y="18" width="80" height="112" rx="16" fill="var(--pop-mint)" stroke={INK} strokeWidth={4} />
      <rect x="30" y="10" width="80" height="112" rx="16" fill="#fffdf5" stroke={INK} strokeWidth={4} />

      {/* 1통 무늬 = 배 */}
      <circle cx="70" cy="92" r="17" fill="none" stroke="var(--pop-red)" strokeWidth={4} />
      <circle cx="70" cy="92" r="10" fill="none" stroke="var(--pop-blue)" strokeWidth={3.5} />
      <circle cx="70" cy="92" r="3.5" fill={INK} />

      {/* 볼터치 */}
      <ellipse cx="44" cy="62" rx="7" ry="4" fill="var(--pop-pink)" opacity="0.7" />
      <ellipse cx="96" cy="62" rx="7" ry="4" fill="var(--pop-pink)" opacity="0.7" />

      {/* 눈 */}
      <circle cx="55" cy="44" r="11" fill="#fff" stroke={INK} strokeWidth={3.5} />
      <circle cx="85" cy="44" r="12.5" fill="#fff" stroke={INK} strokeWidth={3.5} />
      {mood === 'no' ? (
        <>
          <path d="M49 40 L61 48 M61 40 L49 48" {...line} strokeWidth={3.5} />
          <path d="M79 40 L91 48 M91 40 L79 48" {...line} strokeWidth={3.5} />
        </>
      ) : (
        <>
          <circle cx={55 + pupil.x} cy={44 + pupil.y} r="4.5" fill={INK} />
          <circle cx={85 + pupil.x} cy={44 + pupil.y} r="5.5" fill={INK} />
        </>
      )}

      {/* 입 */}
      {mood === 'no' ? (
        <path d="M58 70 C62 66 66 72 70 68 C74 64 78 72 82 68" {...line} strokeWidth={3.5} />
      ) : mood === 'yay' ? (
        <path d="M56 64 C60 78 80 78 84 64 Z" {...line} fill="var(--pop-red)" strokeWidth={3.5} />
      ) : (
        <>
          {/* 비죽 웃음 + 메롱 */}
          <path d="M56 66 C64 74 76 72 86 62" {...line} strokeWidth={3.5} />
          <path d="M70 71 C70 78 78 79 79 70" {...line} fill="var(--pop-pink)" strokeWidth={3} />
        </>
      )}

      {/* 손 (peek: 눈 가리기 — 오른쪽 손은 살짝 내려 몰래 봄) */}
      {mood === 'peek' && (
        <>
          <ellipse cx="52" cy="46" rx="15" ry="12" fill="var(--pop-yellow)" stroke={INK} strokeWidth={3.5} />
          <ellipse cx="94" cy="60" rx="14" ry="11" fill="var(--pop-yellow)" stroke={INK} strokeWidth={3.5} />
        </>
      )}
      {mood === 'yay' && (
        <>
          <circle cx="12" cy="32" r="7" fill="var(--pop-yellow)" stroke={INK} strokeWidth={3.5} />
          <circle cx="128" cy="32" r="7" fill="var(--pop-yellow)" stroke={INK} strokeWidth={3.5} />
        </>
      )}
    </svg>
  );
}
