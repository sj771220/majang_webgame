import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { YAKU_NAMES, yakuName } from '../src/index.js';

describe('역 이름표', () => {
  it('yaku.ts의 모든 역 ID가 같은 이름으로 들어 있음', () => {
    const src = readFileSync(fileURLToPath(new URL('../src/yaku.ts', import.meta.url)), 'utf8');
    const found = [...src.matchAll(/(?:hit|ykm)\('([a-z0-9_]+)', '([^']*)'/g)];
    expect(found.length).toBeGreaterThan(40);
    for (const [, id, name] of found) expect(YAKU_NAMES[id!], id).toBe(name);
    // 이름이 변수인 역 (대차륜 계열)
    for (const m of src.matchAll(/(?:hit|ykm)\('([a-z0-9_]+)', [A-Z_]+/g)) expect(YAKU_NAMES[m[1]!], m[1]).toBeTruthy();
  });

  it('모르는 ID는 ID 그대로', () => {
    expect(yakuName('riichi')).toBe('리치');
    expect(yakuName('unknown_x')).toBe('unknown_x');
  });
});
