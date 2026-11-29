import { type Counts, KIND_COUNT, countTiles } from '../src/tile.js';

/** 느리지만 단순한 기준 구현 (교차 검증용). 이전 normalShanten. */
export function referenceNormalShanten(counts: Counts): number {
  const total = countTiles(counts);
  if (total > 14 || total % 3 === 0) throw new Error(`샹텐 계산 불가 장수: ${total}`);
  const melds = Math.floor((14 - total) / 3);
  const c = counts.slice();
  let best = 8;

  // m: 면자 수(부로 포함), t: 탑쓰 수, p: 작두 유무
  const dfs = (i: number, m: number, t: number, p: number): void => {
    while (i < KIND_COUNT && c[i] === 0) i++;
    if (i === KIND_COUNT) {
      const tt = Math.min(t, 4 - m);
      const s = 8 - 2 * m - tt - p;
      if (s < best) best = s;
      return;
    }
    const isNum = i < 27;
    const pos = i % 9;

    // 면자
    if (c[i]! >= 3) {
      c[i]! -= 3;
      dfs(i, m + 1, t, p);
      c[i]! += 3;
    }
    if (isNum && pos <= 6 && c[i + 1]! > 0 && c[i + 2]! > 0) {
      c[i]!--; c[i + 1]!--; c[i + 2]!--;
      dfs(i, m + 1, t, p);
      c[i]!++; c[i + 1]!++; c[i + 2]!++;
    }
    // 탑쓰 (면자+탑쓰가 4를 넘는 경우는 의미 없음)
    if (m + t < 4) {
      if (c[i]! >= 2) {
        c[i]! -= 2;
        dfs(i, m, t + 1, p);
        c[i]! += 2;
      }
      if (isNum && pos <= 7 && c[i + 1]! > 0) {
        c[i]!--; c[i + 1]!--;
        dfs(i, m, t + 1, p);
        c[i]!++; c[i + 1]!++;
      }
      if (isNum && pos <= 6 && c[i + 2]! > 0) {
        c[i]!--; c[i + 2]!--;
        dfs(i, m, t + 1, p);
        c[i]!++; c[i + 2]!++;
      }
    }
    // 남은 i를 고립패로 처리
    const saved = c[i]!;
    c[i] = 0;
    dfs(i + 1, m, t, p);
    c[i] = saved;
  };

  // 작두 없이
  dfs(0, melds, 0, 0);
  // 작두 후보마다
  for (let k = 0; k < KIND_COUNT; k++) {
    if (c[k]! >= 2) {
      c[k]! -= 2;
      dfs(0, melds, 0, 1);
      c[k]! += 2;
    }
  }
  return best;
}
