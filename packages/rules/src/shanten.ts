import { type Counts, type TileKind, KIND_COUNT, YAOCHU, countTiles } from './tile.js';
import { isAgari } from './decompose.js';

/**
 * 샹텐 수 계산.
 *
 * - 입력: 부로하지 않은 손패의 Counts. 3n+1장(대기 상태) 또는 3n+2장(타패 전) 모두 가능.
 * - 부로 면자 수는 장수로부터 추정한다: melds = floor((14 - 장수) / 3).
 * - 결과: -1 = 화료, 0 = 텐파이, 1 = 이샹텐, ...
 */

export const AGARI = -1;
export const TENPAI = 0;

const meldCountFor = (total: number): number => Math.floor((14 - total) / 3);

/**
 * 일반형 샹텐 계산 방식:
 * 수트(만/통/삭)와 자패는 서로 면자를 공유하지 않으므로 그룹별로 따로 계산한다.
 * 각 그룹의 패 배치에 대해 가능한 (면자 m, 탑쓰 t, 작두 p) 조합을 구해 캐시하고,
 * 4개 그룹의 조합을 합쳐 8 - 2m - min(t, 4-m) - p 의 최솟값을 구한다.
 * 점수 2m + min(t,4-m) + p 는 m, t, p 각각에 대해 단조 증가하므로
 * 같은 p 안에서 지배당하는 조합은 버려도 된다.
 */
type Option = readonly [m: number, t: number, p: number];

function pruneOptions(opts: Option[]): Option[] {
  const out: Option[] = [];
  for (const a of opts) {
    let dominated = false;
    for (const b of opts) {
      if (a === b || a[2] !== b[2]) continue;
      if (b[0] >= a[0] && b[1] >= a[1] && (b[0] > a[0] || b[1] > a[1])) {
        dominated = true;
        break;
      }
    }
    if (!dominated && !out.some((o) => o[0] === a[0] && o[1] === a[1] && o[2] === a[2])) out.push(a);
  }
  return out;
}

function computeGroupOptions(arr: number[], honor: boolean): Option[] {
  const n = arr.length;
  const found: Option[] = [];
  const dfs = (i: number, m: number, t: number, p: number): void => {
    while (i < n && arr[i] === 0) i++;
    if (i === n) {
      found.push([m, t, p]);
      return;
    }
    if (arr[i]! >= 3) {
      arr[i]! -= 3;
      dfs(i, m + 1, t, p);
      arr[i]! += 3;
    }
    if (!honor && i <= 6 && arr[i + 1]! > 0 && arr[i + 2]! > 0) {
      arr[i]!--; arr[i + 1]!--; arr[i + 2]!--;
      dfs(i, m + 1, t, p);
      arr[i]!++; arr[i + 1]!++; arr[i + 2]!++;
    }
    if (arr[i]! >= 2) {
      arr[i]! -= 2;
      if (p === 0) dfs(i, m, t, 1);
      dfs(i, m, t + 1, p);
      arr[i]! += 2;
    }
    if (!honor && i <= 7 && arr[i + 1]! > 0) {
      arr[i]!--; arr[i + 1]!--;
      dfs(i, m, t + 1, p);
      arr[i]!++; arr[i + 1]!++;
    }
    if (!honor && i <= 6 && arr[i + 2]! > 0) {
      arr[i]!--; arr[i + 2]!--;
      dfs(i, m, t + 1, p);
      arr[i]!++; arr[i + 2]!++;
    }
    const saved = arr[i]!;
    arr[i] = 0;
    dfs(i + 1, m, t, p);
    arr[i] = saved;
  };
  dfs(0, 0, 0, 0);
  return pruneOptions(found);
}

const suitCache = new Map<number, Option[]>();
const honorCache = new Map<number, Option[]>();

function groupOptions(counts: Counts, start: number, len: number): Option[] {
  const honor = len === 7;
  let key = 0;
  for (let i = 0; i < len; i++) key = key * 5 + counts[start + i]!;
  const cache = honor ? honorCache : suitCache;
  let opts = cache.get(key);
  if (!opts) {
    opts = computeGroupOptions(counts.slice(start, start + len), honor);
    cache.set(key, opts);
  }
  return opts;
}

/** 일반형(4면자 1작두) 샹텐 */
export function normalShanten(counts: Counts): number {
  const total = countTiles(counts);
  if (total > 14 || total % 3 === 0) throw new Error(`샹텐 계산 불가 장수: ${total}`);
  let acc: Option[] = [[meldCountFor(total), 0, 0]];
  for (const [start, len] of [[0, 9], [9, 9], [18, 9], [27, 7]] as const) {
    const opts = groupOptions(counts, start, len);
    const next: Option[] = [];
    for (const a of acc) {
      for (const o of opts) {
        if (a[2] + o[2] > 1) continue;
        next.push([a[0] + o[0], a[1] + o[1], a[2] + o[2]]);
      }
    }
    acc = pruneOptions(next);
  }
  let best = 8;
  for (const [m, t, p] of acc) {
    const s = 8 - 2 * m - Math.min(t, 4 - m) - p;
    if (s < best) best = s;
  }
  return best;
}

/** 치또이 샹텐. 부로가 있거나 13장 미만이면 Infinity. */
export function chiitoitsuShanten(counts: Counts): number {
  if (countTiles(counts) < 13) return Infinity;
  let pairs = 0;
  let kinds = 0;
  for (let k = 0; k < KIND_COUNT; k++) {
    if (counts[k]! > 0) kinds++;
    if (counts[k]! >= 2) pairs++;
  }
  return 6 - pairs + Math.max(0, 7 - kinds);
}

/** 국사무쌍 샹텐. 부로가 있거나 13장 미만이면 Infinity. */
export function kokushiShanten(counts: Counts): number {
  if (countTiles(counts) < 13) return Infinity;
  let kinds = 0;
  let hasPair = false;
  for (const k of YAOCHU) {
    if (counts[k]! > 0) kinds++;
    if (counts[k]! >= 2) hasPair = true;
  }
  return 13 - kinds - (hasPair ? 1 : 0);
}

export function shanten(counts: Counts): number {
  return Math.min(normalShanten(counts), chiitoitsuShanten(counts), kokushiShanten(counts));
}

/**
 * 대기패 목록 (3n+1장 손패).
 * 손패에 이미 4장 모두 가진 패는 제외한다(실제로 나올 수 없는 패).
 * 대기패가 전부 이렇게 제외되는 "공텐(空聴)"이면 빈 배열이 된다.
 */
export function waits(counts: Counts): TileKind[] {
  const total = countTiles(counts);
  if (total % 3 !== 1) throw new Error(`대기 계산은 3n+1장이어야 함: ${total}`);
  const c = counts.slice();
  const out: TileKind[] = [];
  for (let k = 0; k < KIND_COUNT; k++) {
    if (c[k]! >= 4) continue;
    c[k]!++;
    if (isAgari(c)) out.push(k);
    c[k]!--;
  }
  return out;
}

export const isTenpai = (counts: Counts): boolean => waits(counts).length > 0;

/**
 * 3n+2장 손패에서 각 타패 후보별 샹텐/유효패.
 * 봇과 UI 힌트용. 같은 종류는 한 번만 계산한다.
 */
export interface DiscardOption {
  discard: TileKind;
  shanten: number;
  /** 샹텐을 줄이는 패 종류들 (텐파이 상태면 대기패) */
  ukeire: TileKind[];
}

export function discardOptions(counts: Counts): DiscardOption[] {
  const total = countTiles(counts);
  if (total % 3 !== 2) throw new Error(`타패 후보 계산은 3n+2장이어야 함: ${total}`);
  const c = counts.slice();
  const out: DiscardOption[] = [];
  for (let d = 0; d < KIND_COUNT; d++) {
    if (c[d] === 0) continue;
    c[d]!--;
    const s = shanten(c);
    const ukeire: TileKind[] = [];
    for (let k = 0; k < KIND_COUNT; k++) {
      if (c[k]! >= 4) continue;
      c[k]!++;
      if (shanten(c) < s) ukeire.push(k);
      c[k]!--;
    }
    out.push({ discard: d, shanten: s, ukeire });
    c[d]!++;
  }
  return out;
}
