import { describe, expect, it } from 'vitest';
import { parseKinds } from '@riichi/rules';
import { ALL_FACES, BACK, type CustomTileOption, faceNameOf, faceNameOfId, resolveTileImage } from '../src/tiles/index.js';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const one = (s: string) => parseKinds(s)[0]!;
const publicDir = fileURLToPath(new URL('../public/', import.meta.url));

describe('패 그림 이름', () => {
  it('종류·적도라 → 파일 이름', () => {
    expect(faceNameOf(one('1m'))).toBe('Man1');
    expect(faceNameOf(one('9p'))).toBe('Pin9');
    expect(faceNameOf(one('5s'), true)).toBe('Sou5-Dora');
    expect(faceNameOf(one('5s'), false)).toBe('Sou5');
    expect(faceNameOf(one('3z'))).toBe('Shaa');
    expect(faceNameOf(one('7z'))).toBe('Chun');
    expect(faceNameOfId(4 * 4)).toBe('Man5-Dora'); // 5m copy0 = 적5
    expect(faceNameOfId(4 * 4, false)).toBe('Man5');
  });

  it('모든 패 그림 파일이 두 테마에 다 있음', () => {
    for (const theme of ['regular', 'black']) {
      for (const art of [...ALL_FACES, BACK, 'Front']) {
        expect(existsSync(`${publicDir}tiles/fluffy/${theme}/${art}.svg`), `${theme}/${art}`).toBe(true);
      }
    }
  });
});

describe('resolveTileImage', () => {
  const opts: CustomTileOption[] = [
    { id: 'a', name: 'A', mode: 'face', tiles: { Chun: 'a/Chun.svg', Man1: 'a/Man1.svg' } },
    { id: 'b', name: 'B', mode: 'full', tiles: { Chun: 'b/Chun.png', Back: 'b/Back.png' } },
    { id: 'blackOnly', name: 'C', mode: 'face', tiles: { Pin1: 'c/Pin1.svg' }, themes: ['black'] },
  ];

  it('기본: 테마 바탕 + 문양', () => {
    expect(resolveTileImage('Man1', { theme: 'regular', customEnabled: [] }, opts)).toEqual({
      layers: ['/tiles/fluffy/regular/Front.svg', '/tiles/fluffy/regular/Man1.svg'],
      customId: null,
    });
    expect(resolveTileImage(BACK, { theme: 'black', customEnabled: [] }, opts).layers).toEqual(['/tiles/fluffy/black/Back.svg']);
  });

  it('커스텀 face: 테마 바탕은 유지하고 문양만 교체', () => {
    const r = resolveTileImage('Man1', { theme: 'black', customEnabled: ['a'] }, opts);
    expect(r).toEqual({ layers: ['/tiles/fluffy/black/Front.svg', '/tiles/custom/a/Man1.svg'], customId: 'a' });
  });

  it('커스텀 full: 패 전체 교체, 뒷면도 교체 가능', () => {
    expect(resolveTileImage('Chun', { theme: 'regular', customEnabled: ['b'] }, opts).layers).toEqual(['/tiles/custom/b/Chun.png']);
    expect(resolveTileImage(BACK, { theme: 'regular', customEnabled: ['b'] }, opts).layers).toEqual(['/tiles/custom/b/Back.png']);
  });

  it('같은 패를 여러 옵션이 바꾸면 목록 뒤쪽 옵션 우선, 끄면 원래대로', () => {
    expect(resolveTileImage('Chun', { theme: 'regular', customEnabled: ['a', 'b'] }, opts).customId).toBe('b');
    expect(resolveTileImage('Chun', { theme: 'regular', customEnabled: ['b', 'a'] }, opts).customId).toBe('b');
    expect(resolveTileImage('Chun', { theme: 'regular', customEnabled: ['a'] }, opts).customId).toBe('a');
    expect(resolveTileImage('Chun', { theme: 'regular', customEnabled: [] }, opts).customId).toBeNull();
  });

  it('특정 테마 전용 옵션은 다른 테마에서 적용되지 않음', () => {
    expect(resolveTileImage('Pin1', { theme: 'regular', customEnabled: ['blackOnly'] }, opts).customId).toBeNull();
    expect(resolveTileImage('Pin1', { theme: 'black', customEnabled: ['blackOnly'] }, opts).customId).toBe('blackOnly');
  });

  it('옵션에 없는 패는 기본 테마', () => {
    expect(resolveTileImage('Sou9', { theme: 'regular', customEnabled: ['a', 'b'] }, opts).customId).toBeNull();
  });
});
