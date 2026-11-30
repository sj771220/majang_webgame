import { describe, expect, it } from 'vitest';
import { sniffImage } from '../src/image.js';

const bytes = (...xs: number[]) => new Uint8Array(xs);
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));

describe('이미지 형식 판정 (파일 앞부분 바이트)', () => {
  it('PNG·JPEG·WebP', () => {
    expect(sniffImage(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0))).toBe('image/png');
    expect(sniffImage(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe('image/jpeg');
    expect(sniffImage(bytes(...ascii('RIFF'), 1, 2, 3, 4, ...ascii('WEBP')))).toBe('image/webp');
  });

  it('SVG·GIF·HTML·빈 파일은 거부', () => {
    expect(sniffImage(bytes(...ascii('<svg xmlns="http://www.w3.org/2000/svg">')))).toBeNull();
    expect(sniffImage(bytes(...ascii('GIF89a')))).toBeNull();
    expect(sniffImage(bytes(...ascii('<html><script>')))).toBeNull();
    expect(sniffImage(bytes(...ascii('RIFF'), 1, 2, 3, 4, ...ascii('WAVE')))).toBeNull(); // RIFF지만 WebP 아님
    expect(sniffImage(bytes())).toBeNull();
  });
});
