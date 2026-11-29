import { type TileKind, toCounts } from './tile.js';
import { waits } from './shanten.js';
import { scoreWin } from './score.js';
import { type Meld, type RuleConfig, DEFAULT_RULES } from './types.js';

/**
 * 역만 텐파이 판정 ("역만 준비!" / "역만 확정!" 연출용).
 *
 * 타패 후 텐파이가 된 손패(3n+1장)에 대해, 모든 대기패 × (쯔모, 론)으로 화료했을 때
 * 손패 구성만으로 역만이 되는지 본다.
 * - 'confirmed' 화료 가능한 모든 경우가 역만 (예: 국사무쌍, 스안커 단기)
 * - 'possible'  일부 경우만 역만 (예: 스안커 샤보 대기 — 쯔모면 스안커, 론이면 또이또이·산안커)
 * - 'none'      역만 가능성 없음
 *
 * 천화·지화·인화처럼 상황으로 성립하는 역만과 헤아림 역만(도라 의존)은 제외한다.
 * 후리텐 여부는 보지 않는다(손패 모양만 판정).
 */

export type YakumanTenpaiStatus = 'none' | 'possible' | 'confirmed';

export interface YakumanWaitInfo {
  tile: TileKind;
  /** 해당 화료 방식의 역만 배수. 0 = 역만 아님, null = 그 방식으로는 화료 불가(역 없음) */
  tsumo: number | null;
  ron: number | null;
  /** 역만 ID 목록 (쯔모·론 중 성립하는 것 합집합) */
  yakuman: string[];
}

export interface YakumanTenpaiResult {
  status: YakumanTenpaiStatus;
  waits: YakumanWaitInfo[];
}

export interface YakumanTenpaiInput {
  hand: TileKind[];
  melds: Meld[];
  seatWind: TileKind;
  roundWind: TileKind;
}

export function yakumanTenpai(input: YakumanTenpaiInput, rules: RuleConfig = DEFAULT_RULES): YakumanTenpaiResult {
  const ws = waits(toCounts(input.hand));
  const infos: YakumanWaitInfo[] = [];
  let anyYakuman = false;
  let allYakuman = true;

  for (const tile of ws) {
    const ids = new Set<string>();
    const evalWay = (isTsumo: boolean): number | null => {
      const r = scoreWin({ ...input, winTile: tile, isTsumo }, { isDealer: false }, rules);
      if (!r) return null;
      const mult = r.limit === 'yakuman' ? r.yakumanMultiplier : 0;
      if (mult > 0) r.yaku.forEach((y) => ids.add(y.id));
      return mult;
    };
    const tsumo = evalWay(true);
    const ron = evalWay(false);
    // 무역(null)도 '역만 아님'으로 본다: 리치를 걸면 그 방식으로 역만이 아닌 화료가 가능해지기 때문
    for (const m of [tsumo, ron]) {
      if (m !== null && m > 0) anyYakuman = true;
      else allYakuman = false;
    }
    infos.push({ tile, tsumo, ron, yakuman: [...ids].sort() });
  }

  const status: YakumanTenpaiStatus = !anyYakuman ? 'none' : allYakuman ? 'confirmed' : 'possible';
  return { status, waits: infos };
}
