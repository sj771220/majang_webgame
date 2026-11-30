import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { centerCropRect } from '../src/avatar/upload.js';

const publicDir = fileURLToPath(new URL('../public/', import.meta.url));

describe('프로필 사진', () => {
  it('가운데 기준 정사각형 자르기', () => {
    expect(centerCropRect(400, 300)).toEqual({ sx: 50, sy: 0, size: 300 }); // 가로 사진
    expect(centerCropRect(300, 500)).toEqual({ sx: 0, sy: 100, size: 300 }); // 세로 사진
    expect(centerCropRect(256, 256)).toEqual({ sx: 0, sy: 0, size: 256 });
    expect(centerCropRect(301, 300)).toEqual({ sx: 0, sy: 0, size: 300 }); // 홀수 차이는 버림
  });

  it('기본 아이콘과 라이선스 파일이 있음', () => {
    expect(existsSync(`${publicDir}avatar/default.svg`)).toBe(true);
    const svg = readFileSync(`${publicDir}avatar/default.svg`, 'utf8');
    expect(svg).not.toMatch(/<script|on\w+=/i);
    expect(readFileSync(`${publicDir}avatar/LICENSE.txt`, 'utf8')).toContain('Apache License');
  });
});
