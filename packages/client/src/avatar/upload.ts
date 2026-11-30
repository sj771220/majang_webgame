/**
 * 프로필 사진 (docs/server-spec.md 10장)
 * - 가운데 기준 정사각형 자동 자르기 → 256×256 WebP로 줄여서 업로드.
 * - 캔버스에 다시 그리므로 사진의 촬영 위치(GPS) 같은 메타데이터는 지워진다.
 */

export const AVATAR_SIZE = 256;
export const AVATAR_MAX_BYTES = 200 * 1024;
export const DEFAULT_AVATAR_URL = `${(import.meta.env?.BASE_URL ?? '/').replace(/\/?$/, '/')}avatar/default.svg`;

/** 가운데 기준 정사각형 자르기 영역 */
export function centerCropRect(width: number, height: number): { sx: number; sy: number; size: number } {
  const size = Math.min(width, height);
  return { sx: Math.floor((width - size) / 2), sy: Math.floor((height - size) / 2), size };
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

/** 사진 파일 → 가운데 정사각형 256×256 WebP (지원하지 않는 브라우저는 PNG). 200KB를 넘으면 화질을 낮춰 다시 시도 */
export async function resizeAvatar(file: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  try {
    const { sx, sy, size } = centerCropRect(bitmap.width, bitmap.height);
    const canvas = document.createElement('canvas');
    canvas.width = AVATAR_SIZE;
    canvas.height = AVATAR_SIZE;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('이 브라우저에서는 사진을 처리할 수 없습니다.');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, sx, sy, size, size, 0, 0, AVATAR_SIZE, AVATAR_SIZE);
    for (const quality of [0.85, 0.7, 0.5]) {
      const blob = await canvasToBlob(canvas, 'image/webp', quality);
      if (blob && blob.size <= AVATAR_MAX_BYTES) return blob;
    }
    throw new Error('사진 용량을 줄이지 못했습니다. 다른 사진을 골라 주세요.');
  } finally {
    bitmap.close();
  }
}

/** 업로드. 성공하면 새 사진 주소 */
export async function uploadAvatar(file: Blob): Promise<string> {
  const blob = await resizeAvatar(file);
  const res = await fetch('/api/me/avatar', { method: 'POST', body: blob, headers: { 'content-type': blob.type }, credentials: 'same-origin' });
  const data = (await res.json()) as { avatarUrl?: string; message?: string };
  if (!res.ok || !data.avatarUrl) throw new Error(data.message ?? '사진을 올리지 못했습니다.');
  return data.avatarUrl;
}

export async function deleteAvatar(): Promise<void> {
  const res = await fetch('/api/me/avatar', { method: 'DELETE', credentials: 'same-origin' });
  if (!res.ok) throw new Error('사진을 지우지 못했습니다.');
}
