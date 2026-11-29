import type { CSSProperties } from 'react';
import { BACK, type TileArt } from './catalog.js';
import { resolveTileImage } from './resolve.js';
import { useTileSettings } from './TileSettingsContext.js';

export interface TileProps {
  art: TileArt;
  /** 가로 px (세로는 3:4 비율로 자동) */
  width?: number;
  /** 0 = 정자세, 90 = 옆으로 눕힘 (울기·리치 선언패 등) */
  rotate?: 0 | 90 | 180 | 270;
  title?: string;
  style?: CSSProperties;
  onClick?: () => void;
}

/** 패 한 장. 이미지는 resolveTileImage로만 결정한다 */
export function Tile({ art, width = 48, rotate = 0, title, style, onClick }: TileProps) {
  const { settings, options } = useTileSettings();
  const { layers } = resolveTileImage(art, settings, options);
  const height = (width * 4) / 3;
  const sideways = rotate === 90 || rotate === 270;
  return (
    <span
      role="img"
      aria-label={title ?? art}
      title={title ?? (art === BACK ? '뒷면' : art)}
      onClick={onClick}
      style={{
        display: 'inline-block',
        position: 'relative',
        width: sideways ? height : width,
        height: sideways ? width : height,
        cursor: onClick ? 'pointer' : undefined,
        ...style,
      }}
    >
      {layers.map((src, i) => (
        <img
          key={i}
          src={src}
          alt=""
          draggable={false}
          style={{
            position: 'absolute',
            left: '50%',
            top: '50%',
            width,
            height,
            transform: `translate(-50%, -50%) rotate(${rotate}deg)`,
            pointerEvents: 'none',
          }}
        />
      ))}
    </span>
  );
}
