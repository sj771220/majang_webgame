import { describe, expect, it } from 'vitest';
import {
  CHUN, EAST, HAKU, NORTH,
  decompose, discardOptions, doraFromIndicator, formatTiles, isAgari, isRedId,
  kindOfId, normalShanten, parseCounts, parseKinds, parseTiles, shanten, toCounts, waits,
  type Decomposition,
} from '../src/index.js';
import { referenceNormalShanten } from './reference.js';

const k = parseKinds;
const c = parseCounts;

describe('tile', () => {
  it('mpsz 표기 파싱', () => {
    expect(k('123m')).toEqual([0, 1, 2]);
    expect(k('9p1s7z')).toEqual([17, 18, CHUN]);
    expect(parseTiles('0p')).toEqual([{ kind: 13, red: true }]);
    expect(() => k('8z')).toThrow();
    expect(() => k('123')).toThrow();
  });

  it('표기 왕복', () => {
    expect(formatTiles(k('321m77z4p'))).toBe('123m4p77z');
    expect(formatTiles(parseTiles('5m0m5m'))).toBe('055m');
  });

  it('적도라 id', () => {
    expect(isRedId(4 * 4)).toBe(true); // 5m copy0
    expect(isRedId(4 * 4 + 1)).toBe(false);
    expect(kindOfId(135)).toBe(CHUN);
  });

  it('도라 표시패', () => {
    expect(doraFromIndicator(8)).toBe(0); // 9m → 1m
    expect(doraFromIndicator(NORTH)).toBe(EAST);
    expect(doraFromIndicator(CHUN)).toBe(HAKU);
    expect(doraFromIndicator(0, true)).toBe(8); // 삼마: 1m → 9m
    expect(doraFromIndicator(8, true)).toBe(0);
  });
});

const forms = (ds: Decomposition[]) => ds.map((d) => d.form).sort();

describe('decompose', () => {
  it('일반형', () => {
    expect(isAgari(c('123m456p789s11222z'))).toBe(true);
    expect(isAgari(c('123m456p789s11223z'))).toBe(false);
  });

  it('여러 분해: 111222333m', () => {
    const ds = decompose(c('111222333m789p11z'));
    expect(ds).toHaveLength(2);
    const kinds = ds.map((d) => (d.form === 'standard' ? d.blocks.map((b) => b.type).sort().join() : ''));
    expect(kinds).toContain('koutsu,koutsu,koutsu,shuntsu');
    expect(kinds).toContain('shuntsu,shuntsu,shuntsu,shuntsu');
  });

  it('이배구 형태는 일반형 + 치또이 둘 다', () => {
    expect(forms(decompose(c('112233m445566p11z')))).toEqual(['chiitoitsu', 'standard']);
  });

  it('치또이: 같은 패 4장은 2대자가 아님', () => {
    expect(decompose(c('1111m3344p5566s77z'))).toEqual([]);
  });

  it('대칠성 형태 (자패 치또이)', () => {
    const ds = decompose(c('11223344556677z'));
    expect(ds).toEqual([{ form: 'chiitoitsu', pairs: [27, 28, 29, 30, 31, 32, 33] }]);
  });

  it('국사무쌍', () => {
    expect(decompose(c('19m19p19s12345677z'))).toEqual([{ form: 'kokushi', pair: CHUN }]);
    expect(isAgari(c('119m19p19s1234567z'))).toBe(true);
  });

  it('부로 후 남은 손패 (5장 / 2장)', () => {
    expect(isAgari(c('123m11z'))).toBe(true);
    expect(isAgari(c('55z'))).toBe(true);
  });
});

describe('shanten / waits', () => {
  it('구련보등 9면 대기', () => {
    const h = c('1112345678999m');
    expect(shanten(h)).toBe(0);
    expect(waits(h)).toEqual(k('123456789m'));
  });

  it('국사 13면 대기', () => {
    expect(waits(c('19m19p19s1234567z'))).toEqual(k('19m19p19s1234567z'));
  });

  it('치또이 텐파이', () => {
    const h = c('1122m3344p5566s7z');
    expect(shanten(h)).toBe(0);
    expect(waits(h)).toEqual([CHUN]);
  });

  it('샤보 / 노베탄', () => {
    expect(waits(c('123m456p789s1122z'))).toEqual(k('12z'));
    expect(waits(c('123456789m1234p'))).toEqual(k('14p'));
  });

  it('부로 후 펜짱', () => {
    expect(waits(c('12m11z'))).toEqual([2]);
  });

  it('공텐: 대기패를 4장 다 들고 있으면 대기 없음', () => {
    const h = c('1111m');
    expect(shanten(h)).toBe(0);
    expect(waits(h)).toEqual([]);
  });

  it('알려진 샹텐 값', () => {
    expect(shanten(c('123m456p789s1234z'))).toBe(2); // 3면자 + 고립 4장
    expect(normalShanten(c('147m258p369s1234z'))).toBe(8);
    expect(shanten(c('19m19p19s1234567z'))).toBe(0);
    expect(shanten(c('13579m13579p135s'))).toBe(4);
  });

  it('타패 후보', () => {
    const opts = discardOptions(c('123m456p789s11235z'));
      // 3면자 + 1z 작두 + 고립 3장 → 하나 버리면 이샹텐
    const best = Math.min(...opts.map((o) => o.shanten));
    expect(best).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// 랜덤 손패 성질 검사
// ---------------------------------------------------------------------------

function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

function randomHand(rand: () => number, n: number): number[] {
  const wall = Array.from({ length: 136 }, (_, i) => i >> 2);
  for (let i = wall.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [wall[i], wall[j]] = [wall[j]!, wall[i]!];
  }
  return wall.slice(0, n);
}

describe('랜덤 성질 검사', () => {
  const rand = rng(12345);

  it('14장 샹텐 = 타패 후 13장 샹텐의 최솟값, 화료 ⇔ -1', () => {
    for (let t = 0; t < 400; t++) {
      const h = toCounts(randomHand(rand, 14));
      const s14 = shanten(h);
      const min13 = Math.min(...discardOptions(h).map((o) => o.shanten));
      expect(s14).toBe(isAgari(h) ? -1 : min13);
      expect(isAgari(h)).toBe(s14 === -1);
    }
  });

  it('텐파이 손패에 대기패를 더하면 화료', () => {
    let tenpaiSeen = 0;
    for (let t = 0; t < 3000; t++) {
      const h = toCounts(randomHand(rand, 13));
      const ws = waits(h);
      if (ws.length) tenpaiSeen++;
      for (const w of ws) {
        const h2 = h.slice();
        h2[w]!++;
        expect(isAgari(h2)).toBe(true);
        expect(decompose(h2).length).toBeGreaterThan(0);
      }
      if (ws.length) expect(shanten(h)).toBe(0);
    }
    expect(tenpaiSeen).toBeGreaterThanOrEqual(0);
  });

  it('완성형 손패를 만들어 분해 검증', () => {
    for (let t = 0; t < 500; t++) {
      const kinds: number[] = [];
      const cnt = new Array(34).fill(0);
      const put = (x: number) => { kinds.push(x); cnt[x]++; };
      const ok = (x: number, n: number) => cnt[x] + n <= 4;
      let pair: number;
      do pair = Math.floor(rand() * 34); while (!ok(pair, 2));
      put(pair); put(pair);
      let made = 0;
      while (made < 4) {
        if (rand() < 0.5) {
          const x = Math.floor(rand() * 34);
          if (!ok(x, 3)) continue;
          put(x); put(x); put(x);
        } else {
          const suit = Math.floor(rand() * 3);
          const x = suit * 9 + Math.floor(rand() * 7);
          if (!ok(x, 1) || !ok(x + 1, 1) || !ok(x + 2, 1)) continue;
          put(x); put(x + 1); put(x + 2);
        }
        made++;
      }
      const h = toCounts(kinds);
      expect(isAgari(h)).toBe(true);
      expect(shanten(h)).toBe(-1);
      const std = decompose(h).filter((d) => d.form === 'standard');
      expect(std.length).toBeGreaterThan(0);
      for (const d of std) if (d.form === 'standard') expect(d.blocks).toHaveLength(4);
    }
  });
});

describe('빠른 샹텐 ↔ 기준 구현 교차 검증', () => {
  const rand = rng(777);
  it('랜덤 손패 (부로 0~4개 상당 장수)', () => {
    for (let t = 0; t < 4000; t++) {
      const sizes = [14, 13, 11, 10, 8, 7, 5, 4, 2, 1];
      const n = sizes[t % sizes.length]!;
      const h = toCounts(randomHand(rand, n));
      expect(normalShanten(h)).toBe(referenceNormalShanten(h));
    }
  });
  it('한 수트에 몰린 손패', () => {
    for (let t = 0; t < 200; t++) {
      const kinds: number[] = [];
      const cnt = new Array(34).fill(0);
      while (kinds.length < 13) {
        const x = Math.floor(rand() * 9) + (t % 4 === 3 ? 27 - 2 : 0);
        const kk = Math.min(x, 33);
        if (cnt[kk] < 4) { cnt[kk]++; kinds.push(kk); }
      }
      const h = toCounts(kinds);
      expect(normalShanten(h)).toBe(referenceNormalShanten(h));
    }
  });
});
