import { type TileKind, YAOCHU, toCounts } from './tile.js';
import { decompose } from './decompose.js';
import { type Meld, type WinContext, isOpenMeld } from './types.js';

/**
 * 화료형 구조 = 분해 + 화료패가 어디에 들어갔는지(대기 형태)까지 정해진 손패 해석.
 * 같은 손패라도 해석마다 부수와 역이 달라지므로, 가능한 해석을 모두 만들고
 * 점수 계산에서 가장 높은 것을 고른다.
 */

export type SetType = 'shuntsu' | 'koutsu' | 'kantsu';

export interface TileSet {
  type: SetType;
  /** shuntsu는 가장 낮은 패 */
  tile: TileKind;
  /**
   * 부수·안커 판정용 공개 여부.
   * 부로 면자이거나, 샤보 대기를 론으로 완성한 커쯔(명커 취급)이면 true.
   */
  open: boolean;
  /** 부로로 만들어진 면자인지 */
  called: boolean;
}

export type WaitType = 'ryanmen' | 'kanchan' | 'penchan' | 'shanpon' | 'tanki' | 'kokushi13';

export type HandStructure =
  | { form: 'standard'; sets: TileSet[]; pair: TileKind; wait: WaitType }
  | { form: 'chiitoitsu'; pairs: TileKind[]; wait: 'tanki' }
  | { form: 'kokushi'; pair: TileKind; wait: 'tanki' | 'kokushi13' };

export function meldToSet(m: Meld): TileSet {
  const open = isOpenMeld(m);
  switch (m.type) {
    case 'chi':
      return { type: 'shuntsu', tile: m.tile, open, called: true };
    case 'pon':
      return { type: 'koutsu', tile: m.tile, open, called: true };
    default:
      return { type: 'kantsu', tile: m.tile, open, called: true };
  }
}

/** 화료 상황에서 가능한 모든 구조. 화료형이 아니면 빈 배열. */
export function buildStructures(ctx: WinContext): HandStructure[] {
  const closed = toCounts([...ctx.hand, ctx.winTile]);
  const meldSets = ctx.melds.map(meldToSet);
  const win = ctx.winTile;
  const out: HandStructure[] = [];
  const seen = new Set<string>();
  const push = (s: HandStructure) => {
    const key = JSON.stringify(s);
    if (!seen.has(key)) {
      seen.add(key);
      out.push(s);
    }
  };

  for (const d of decompose(closed)) {
    if (d.form === 'chiitoitsu') {
      push({ form: 'chiitoitsu', pairs: d.pairs, wait: 'tanki' });
      continue;
    }
    if (d.form === 'kokushi') {
      // 화료 전 13장이 요구패 13종 1장씩이면 13면 대기
      const before = toCounts(ctx.hand);
      const thirteen = YAOCHU.every((k) => before[k] === 1);
      push({ form: 'kokushi', pair: d.pair, wait: thirteen ? 'kokushi13' : 'tanki' });
      continue;
    }

    const baseSets: TileSet[] = d.blocks.map((b) => ({ type: b.type, tile: b.tile, open: false, called: false }));

    // 화료패가 작두에 들어간 경우: 단기
    if (d.pair === win) {
      push({ form: 'standard', sets: [...baseSets, ...meldSets], pair: d.pair, wait: 'tanki' });
    }
    // 화료패가 손안의 면자에 들어간 경우
    baseSets.forEach((set, i) => {
      let wait: WaitType | null = null;
      if (set.type === 'koutsu' && set.tile === win) {
        wait = 'shanpon';
      } else if (set.type === 'shuntsu' && win >= set.tile && win <= set.tile + 2) {
        const pos = set.tile % 9; // 0 = 123 순자
        if (win === set.tile + 1) wait = 'kanchan';
        else if (win === set.tile) wait = pos === 6 ? 'penchan' : 'ryanmen'; // 789를 7로
        else wait = pos === 0 ? 'penchan' : 'ryanmen'; // 123을 3으로
      }
      if (!wait) return;
      const sets = baseSets.map((s, j) => (j === i && wait === 'shanpon' && !ctx.isTsumo ? { ...s, open: true } : { ...s }));
      push({ form: 'standard', sets: [...sets, ...meldSets], pair: d.pair, wait });
    });
  }
  return out;
}
