import { useState } from 'react';
import { DEFAULT_AVATAR_URL } from './upload.js';

export interface AvatarProps {
  /** 프로필 사진 주소 (없으면 기본 아이콘) */
  url: string | null;
  /** 지름 px */
  size?: number;
  alt?: string;
}

/** 원형 프로필 사진. 사진이 없거나 불러오지 못하면 기본 사람 아이콘 */
export function Avatar({ url, size = 48, alt = '프로필 사진' }: AvatarProps) {
  const [failed, setFailed] = useState<string | null>(null);
  const src = url && failed !== url ? url : DEFAULT_AVATAR_URL;
  return (
    <img
      src={src}
      alt={alt}
      width={size}
      height={size}
      draggable={false}
      onError={() => url && setFailed(url)}
      style={{ width: size, height: size, borderRadius: '50%', objectFit: 'cover', display: 'inline-block', background: '#cbd5e1' }}
    />
  );
}
