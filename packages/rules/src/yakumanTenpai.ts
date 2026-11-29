import { type TileKind, toCounts } from './tile.js';
import { waits } from './shanten.js';
import { scoreWin } from './score.js';
import { type Meld, type RiichiState, type RuleConfig, DEFAULT_RULES } from './types.js';

/**
 * 역만 텐파이 판정 ("역만 준비!" / "역만 확정!" 연출용).
 *
 * 타패 후 텐파이가 된 손패(3n+1장)에 대해, 모든 대기패 × (쯔모, 론)으로 화료했을 때를 계산한다.
 * - 'confirmed' 화료 가능한 모든 경우가 (진짜) 역만 (예: 국사무쌍, 스안커 단기)
 * - 'possible'  일부 경우만 역만이거나, 헤아림 역만이 가능한 경우
 *               (예: 스안커 샤보 대기 — 쯔모면 스안커, 론이면 또이또이·산안커)
 * - 'none'      역만 가능성 없음
 *
 * 헤아림 역만: 텐파이 시점에 이미 확정된 판수만으로 13판 이상일 때에 한해 'possible'로 친다.
 *   포함: 손패 역, 리치/더블 리치(선언했으면), 쯔모로 화료 시 멘젠 쯔모, 공개된 도라, 손에 든 적도라, 북 뽑기
 *   제외: 우라도라, 일발·해저·하저·영상개화·창깡 같은 상황 역, 화료패가 적도라일 가능성
 *   헤아림 역만은 'confirmed'가 되지 않는다(항상 '역만 준비!').
 * 천화·지화·인화처럼 상황으로 성립하는 역만도 제외한다.
 * 후리텐 여부는 보지 않는다(손패 모양만 판정).
 */

export type YakumanTenpaiStatus = 'none' | 'possible' | 'confirmed';

export interface YakumanWaitInfo {
  tile: TileKind;
  /** 해당 화료 방식의 역만 배수. 0 = 역만 아님, null = 그 방식으로는 화료 불가(역 없음). 헤아림은 1 */
  tsumo: number | null;
  ron: number | null;
  /** 헤아림 역만으로 판정된 방식이 있는지 */
  kazoe: boolean;
  /** 역만 ID 목록 (쯔모·론 중 성립하는 것 합집합, 헤아림은 'kazoe') */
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
  /** 이번 타패로 리치를 선언했거나 이미 리치 중이면 지정 */
  riichi?: RiichiState;
  /** 공개된 도라 표시패 */
  doraIndicators?: TileKind[];
  /** 손패·부로에 이미 있는 적도라 장수 */
  redCount?: number;
  nukiCount?: number;
}

export function yakumanTenpai(input: YakumanTenpaiInput, rules: RuleConfig = DEFAULT_RULES): YakumanTenpaiResult {
  const ws = waits(toCounts(input.hand));
  const infos: YakumanWaitInfo[] = [];
  let anyYakuman = false;
  let allRealYakuman = true;

  for (const tile of ws) {
    const ids = new Set<string>();
    let kazoe = false;
    let realBoth = true;
    const evalWay = (isTsumo: boolean): number | null => {
      // uraIndicators·상황 역 플래그는 넘기지 않는다
      const r = scoreWin(
        {
          hand: input.hand, melds: input.melds, seatWind: input.seatWind, roundWind: input.roundWind,
          winTile: tile, isTsumo,
          ...(input.riichi ? { riichi: input.riichi } : {}),
          ...(input.doraIndicators ? { doraIndicators: input.doraIndicators } : {}),
          ...(input.redCount ? { redCount: input.redCount } : {}),
          ...(input.nukiCount ? { nukiCount: input.nukiCount } : {}),
        },
        { isDealer: false },
        rules,
      );
      if (!r) {
        realBoth = false;
        return null;
      }
      if (r.limit === 'yakuman') {
        r.yaku.forEach((y) => ids.add(y.id));
        return r.yakumanMultiplier;
      }
      realBoth = false;
      if (r.limit === 'kazoe') {
        kazoe = true;
        ids.add('kazoe');
        return 1;
      }
      return 0;
    };
    const tsumo = evalWay(true);
    const ron = evalWay(false);
    if ((tsumo ?? 0) > 0 || (ron ?? 0) > 0) anyYakuman = true;
    // 무역(null)도 '역만 아님'으로 본다: 리치를 걸면 그 방식으로 역만이 아닌 화료가 가능해지기 때문
    if (!realBoth) allRealYakuman = false;
    infos.push({ tile, tsumo, ron, kazoe, yakuman: [...ids].sort() });
  }

  const status: YakumanTenpaiStatus = !anyYakuman ? 'none' : allRealYakuman ? 'confirmed' : 'possible';
  return { status, waits: infos };
}
