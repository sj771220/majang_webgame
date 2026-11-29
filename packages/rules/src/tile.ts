/**
 * 패 표현.
 *
 * - TileKind (0~33): 패의 "종류". 계산은 모두 종류 기준으로 한다.
 *     0~8   만수 1~9 (m)
 *     9~17  통수 1~9 (p)
 *     18~26 삭수 1~9 (s)
 *     27~30 동 남 서 북
 *     31~33 백 발 중
 * - TileId (0~135): 실물 패 한 장. id = kind * 4 + copy (copy 0~3).
 *   적도라는 5m/5p/5s의 copy 0 으로 표현한다(사용 여부는 룰 설정).
 * - Counts: 길이 34 배열. counts[kind] = 보유 장수. 손패 계산용.
 */

export type TileKind = number;
export type TileId = number;
export type Counts = number[];

export const KIND_COUNT = 34;
export const TILE_COUNT = 136;

export const EAST = 27;
export const SOUTH = 28;
export const WEST = 29;
export const NORTH = 30;
export const HAKU = 31;
export const HATSU = 32;
export const CHUN = 33;

export type Suit = 'm' | 'p' | 's' | 'z';
const SUITS: readonly Suit[] = ['m', 'p', 's', 'z'];

export const suitOf = (k: TileKind): Suit => SUITS[Math.floor(k / 9)]!;
/** 수패면 1~9, 자패면 1~7 */
export const numberOf = (k: TileKind): number => (k % 9) + 1;
export const isHonor = (k: TileKind): boolean => k >= 27;
export const isWind = (k: TileKind): boolean => k >= EAST && k <= NORTH;
export const isDragon = (k: TileKind): boolean => k >= HAKU;
export const isTerminal = (k: TileKind): boolean => !isHonor(k) && (k % 9 === 0 || k % 9 === 8);
/** 요구패(1·9·자패) */
export const isYaochu = (k: TileKind): boolean => isHonor(k) || isTerminal(k);
export const isSimple = (k: TileKind): boolean => !isYaochu(k);

export const YAOCHU: readonly TileKind[] = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];

/** 삼마에서 빠지는 패: 2m~8m */
export const isSanmaRemoved = (k: TileKind): boolean => k >= 1 && k <= 7;

export const kindOfId = (id: TileId): TileKind => id >> 2;
export const copyOfId = (id: TileId): number => id & 3;
export const makeId = (kind: TileKind, copy: number): TileId => kind * 4 + copy;
const FIVES = new Set([4, 13, 22]);
/** 적도라 사용 시 이 id가 적5인지 */
export const isRedId = (id: TileId): boolean => copyOfId(id) === 0 && FIVES.has(kindOfId(id));

/** 도라 표시패 → 도라. 삼마에서는 1m 다음이 9m. */
export function doraFromIndicator(ind: TileKind, sanma = false): TileKind {
  if (ind < 27) {
    if (sanma && ind === 0) return 8;
    if (sanma && ind === 8) return 0;
    return ind % 9 === 8 ? ind - 8 : ind + 1;
  }
  if (ind <= NORTH) return ind === NORTH ? EAST : ind + 1;
  return ind === CHUN ? HAKU : ind + 1;
}

// ---------------------------------------------------------------------------
// 표기법 (mpsz): "123m456p789s1122z", 0 = 적5 (예: "0m" = 적5만)
// ---------------------------------------------------------------------------

export interface ParsedTile {
  kind: TileKind;
  red: boolean;
}

export function parseTiles(text: string): ParsedTile[] {
  const out: ParsedTile[] = [];
  let digits: number[] = [];
  for (const ch of text.replace(/\s+/g, '')) {
    if (ch >= '0' && ch <= '9') {
      digits.push(Number(ch));
      continue;
    }
    const suitIdx = SUITS.indexOf(ch as Suit);
    if (suitIdx < 0) throw new Error(`잘못된 패 표기: '${ch}' in "${text}"`);
    if (digits.length === 0) throw new Error(`숫자 없는 수트 표기: "${text}"`);
    for (const d of digits) {
      const red = d === 0;
      const n = red ? 5 : d;
      if (suitIdx === 3 && (red || n > 7)) throw new Error(`잘못된 자패: ${d}z`);
      if (n < 1) throw new Error(`잘못된 숫자: ${d}`);
      out.push({ kind: suitIdx * 9 + n - 1, red });
    }
    digits = [];
  }
  if (digits.length) throw new Error(`수트가 빠진 표기: "${text}"`);
  return out;
}

export const parseKinds = (text: string): TileKind[] => parseTiles(text).map((t) => t.kind);

export function toCounts(kinds: readonly TileKind[]): Counts {
  const c = new Array<number>(KIND_COUNT).fill(0);
  for (const k of kinds) {
    if (k < 0 || k >= KIND_COUNT) throw new Error(`잘못된 패 종류: ${k}`);
    c[k]!++;
  }
  return c;
}

export const parseCounts = (text: string): Counts => toCounts(parseKinds(text));

export function countsToKinds(c: Counts): TileKind[] {
  const out: TileKind[] = [];
  for (let k = 0; k < KIND_COUNT; k++) for (let i = 0; i < c[k]!; i++) out.push(k);
  return out;
}

export const countTiles = (c: Counts): number => c.reduce((a, b) => a + b, 0);

/** 종류 목록을 mpsz 표기로 (정렬됨). red 정보가 있으면 해당 5를 0으로 표기. */
export function formatTiles(tiles: readonly (TileKind | ParsedTile)[]): string {
  const norm = tiles
    .map((t) => (typeof t === 'number' ? { kind: t, red: false } : t))
    .sort((a, b) => a.kind - b.kind || Number(b.red) - Number(a.red));
  let out = '';
  for (let s = 0; s < 4; s++) {
    const ds = norm.filter((t) => Math.floor(t.kind / 9) === s).map((t) => (t.red ? 0 : numberOf(t.kind)));
    if (ds.length) out += ds.join('') + SUITS[s];
  }
  return out;
}

export const formatKind = (k: TileKind): string => `${numberOf(k)}${suitOf(k)}`;
