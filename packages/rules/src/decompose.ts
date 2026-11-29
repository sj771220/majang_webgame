import { type Counts, type TileKind, KIND_COUNT, YAOCHU, countTiles } from './tile.js';

/**
 * 화료형 분해.
 *
 * 입력은 "부로하지 않은 손패 부분"의 Counts(화료패 포함, 3n+2장).
 * 부로한 면자는 호출 측이 따로 들고 있다가 역/부수 계산 단계에서 합친다.
 *
 * 하나의 손패가 여러 방식으로 분해될 수 있고(예: 111222333m = 안커 3개 또는 순자 3개,
 * 이량역 형태는 치또이와 일반형 둘 다) 분해마다 역·부수가 달라지므로 가능한 분해를 모두 돌려준다.
 * 최고 점수 선택은 점수 계산 단계의 몫이다.
 */

export type BlockType = 'shuntsu' | 'koutsu';

/** 면자. shuntsu의 tile은 가장 낮은 패. */
export interface Block {
  type: BlockType;
  tile: TileKind;
}

export type Decomposition =
  | { form: 'standard'; pair: TileKind; blocks: Block[] }
  | { form: 'chiitoitsu'; pairs: TileKind[] }
  | { form: 'kokushi'; pair: TileKind };

const canShuntsuFrom = (k: TileKind): boolean => k < 27 && k % 9 <= 6;

function extractBlocks(c: Counts, acc: Block[], out: Block[][]): void {
  let i = 0;
  while (i < KIND_COUNT && c[i] === 0) i++;
  if (i === KIND_COUNT) {
    out.push(acc.slice());
    return;
  }
  if (c[i]! >= 3) {
    c[i]! -= 3;
    acc.push({ type: 'koutsu', tile: i });
    extractBlocks(c, acc, out);
    acc.pop();
    c[i]! += 3;
  }
  if (canShuntsuFrom(i) && c[i + 1]! > 0 && c[i + 2]! > 0) {
    c[i]!--;
    c[i + 1]!--;
    c[i + 2]!--;
    acc.push({ type: 'shuntsu', tile: i });
    extractBlocks(c, acc, out);
    acc.pop();
    c[i]!++;
    c[i + 1]!++;
    c[i + 2]!++;
  }
  // 둘 다 불가능하면 이 경로는 실패 (아무것도 push하지 않음)
}

export function decomposeStandard(counts: Counts): Decomposition[] {
  const total = countTiles(counts);
  if (total % 3 !== 2) return [];
  const c = counts.slice();
  const out: Decomposition[] = [];
  for (let p = 0; p < KIND_COUNT; p++) {
    if (c[p]! < 2) continue;
    c[p]! -= 2;
    const found: Block[][] = [];
    extractBlocks(c, [], found);
    for (const blocks of found) out.push({ form: 'standard', pair: p, blocks });
    c[p]! += 2;
  }
  return out;
}

/** 치또이: 서로 다른 7종의 대자. 같은 패 4장을 2대자로 보는 것은 허용하지 않는다. */
export function decomposeChiitoitsu(counts: Counts): Decomposition | null {
  if (countTiles(counts) !== 14) return null;
  const pairs: TileKind[] = [];
  for (let k = 0; k < KIND_COUNT; k++) {
    const n = counts[k]!;
    if (n === 0) continue;
    if (n !== 2) return null;
    pairs.push(k);
  }
  return pairs.length === 7 ? { form: 'chiitoitsu', pairs } : null;
}

export function decomposeKokushi(counts: Counts): Decomposition | null {
  if (countTiles(counts) !== 14) return null;
  let pair = -1;
  for (const k of YAOCHU) {
    const n = counts[k]!;
    if (n === 0 || n > 2) return null;
    if (n === 2) {
      if (pair >= 0) return null;
      pair = k;
    }
  }
  return pair >= 0 ? { form: 'kokushi', pair } : null;
}

/** 가능한 모든 화료형 분해. 화료형이 아니면 빈 배열. */
export function decompose(counts: Counts): Decomposition[] {
  const out = decomposeStandard(counts);
  const chiitoi = decomposeChiitoitsu(counts);
  if (chiitoi) out.push(chiitoi);
  const kokushi = decomposeKokushi(counts);
  if (kokushi) out.push(kokushi);
  return out;
}

// ---------------------------------------------------------------------------
// 화료 여부만 빠르게 판정 (분해 목록을 만들지 않음)
// ---------------------------------------------------------------------------

function canFormBlocks(c: Counts, from: number): boolean {
  let i = from;
  while (i < KIND_COUNT && c[i] === 0) i++;
  if (i === KIND_COUNT) return true;
  if (c[i]! >= 3) {
    c[i]! -= 3;
    const ok = canFormBlocks(c, i);
    c[i]! += 3;
    if (ok) return true;
  }
  if (canShuntsuFrom(i) && c[i + 1]! > 0 && c[i + 2]! > 0) {
    c[i]!--;
    c[i + 1]!--;
    c[i + 2]!--;
    const ok = canFormBlocks(c, i);
    c[i]!++;
    c[i + 1]!++;
    c[i + 2]!++;
    if (ok) return true;
  }
  return false;
}

export function isStandardAgari(counts: Counts): boolean {
  if (countTiles(counts) % 3 !== 2) return false;
  const c = counts.slice();
  for (let p = 0; p < KIND_COUNT; p++) {
    if (c[p]! < 2) continue;
    c[p]! -= 2;
    const ok = canFormBlocks(c, 0);
    c[p]! += 2;
    if (ok) return true;
  }
  return false;
}

export function isAgari(counts: Counts): boolean {
  return isStandardAgari(counts) || decomposeChiitoitsu(counts) !== null || decomposeKokushi(counts) !== null;
}
