import type { TileKind } from './tile.js';

/** 부로(울기) 면자. chi의 tile은 가장 낮은 패. kakan(가깡)은 퐁에서 올린 깡으로 공개 깡이다. */
export type MeldType = 'chi' | 'pon' | 'minkan' | 'ankan' | 'kakan';

export interface Meld {
  type: MeldType;
  tile: TileKind;
}

export const isOpenMeld = (m: Meld): boolean => m.type !== 'ankan';
export const isKanMeld = (m: Meld): boolean => m.type === 'minkan' || m.type === 'ankan' || m.type === 'kakan';

export type RiichiState = 'none' | 'riichi' | 'double';

/**
 * 화료 판정에 필요한 상황 정보. 게임 엔진이 채워서 넘긴다.
 * 바람: EAST(27) ~ NORTH(30) 의 TileKind.
 */
export interface WinContext {
  /** 화료패를 제외한 부로하지 않은 손패 (3n+1장) */
  hand: TileKind[];
  melds: Meld[];
  winTile: TileKind;
  isTsumo: boolean;
  /** 자풍 */
  seatWind: TileKind;
  /** 장풍 */
  roundWind: TileKind;
  riichi?: RiichiState;
  ippatsu?: boolean;
  /** 해저모월(쯔모) / 하저로어(론) — 마지막 패 */
  lastTile?: boolean;
  /** 영상개화 */
  rinshan?: boolean;
  /** 창깡 */
  chankan?: boolean;
  /** 천화(친의 배패 쯔모) / 지화(자의 첫 쯔모, 그 전에 울기 없음) */
  tenhou?: boolean;
  chiihou?: boolean;
  /** 인화(자가 첫 쯔모 전에 론, 그 전에 울기 없음) — 로컬 역 */
  renhou?: boolean;
  /** 도라 표시패(깡도라 포함) */
  doraIndicators?: TileKind[];
  /** 뒷도라 표시패 (리치 시에만 계산) */
  uraIndicators?: TileKind[];
  /** 손패·부로·화료패에 포함된 적도라 장수 */
  redCount?: number;
  /** 삼마 북 뽑기 장수 */
  nukiCount?: number;
}

/**
 * 로컬 역 ID. 제작자 설정으로 켜고 끈다.
 * - daichisei       대칠성: 자패 치또이 (더블 역만, 자일색 대체)
 * - renhou          인화 (역만 또는 만관)
 * - junchan_ittsu   순일기통관전대요구: 일기통관 + 나머지 준찬타형 (4판/울면 3판, 일기통관 대체, 청일색과 불복합)
 * - suubukou        일색사보고: 한 수트 순자 4개가 1칸 또는 2칸씩 (6판/울면 5판)
 * - kinmonkyou      금문교: 한 수트 123·345·567·789 (역만, 추가 조건 없음)
 * - kachoufuugetsu  화조풍월: 5통·1삭·1통·자풍 커쯔 (역만)
 * - fuukasetsugetsu 풍화설월: 자풍·5통·백·1통 커쯔 (역만)
 * - chousangen      초삼원: 삼원패 3종 모두 깡 (더블 역만, 대삼원 대체)
 * - heiiisou        흑일색: 2·4·8통과 풍패만 (역만)
 * - kaga            카가백만석: 만수만으로 숫자 합 정확히 100, 깡은 4장 (더블 역만)
 * - daisharin       대차륜(통)/대수린(만)/대죽림(삭): 한 수트 2~8 치또이 = 청일색 탕야오 치또이 (역만)
 */
export type LocalYakuId =
  | 'daichisei'
  | 'renhou'
  | 'junchan_ittsu'
  | 'suubukou'
  | 'kinmonkyou'
  | 'kachoufuugetsu'
  | 'fuukasetsugetsu'
  | 'chousangen'
  | 'heiiisou'
  | 'kaga'
  | 'daisharin';

export const ALL_LOCAL_YAKU: readonly LocalYakuId[] = [
  'daichisei', 'renhou', 'junchan_ittsu', 'suubukou', 'kinmonkyou', 'kachoufuugetsu',
  'fuukasetsugetsu', 'chousangen', 'heiiisou', 'kaga', 'daisharin',
];

export interface RuleConfig {
  players: 3 | 4;
  /** 쿠이탕(울어도 탕야오 인정). 기본 true */
  kuitan: boolean;
  /** 역만 중첩 (복합 역만 합산). 기본 true */
  yakumanStacking: boolean;
  /** 국사13면·스안커단기·순정구련·대사희를 더블 역만으로. 기본 true */
  doubleYakuman: boolean;
  /** 13판 이상 헤아림 역만. 기본 true */
  kazoeYakuman: boolean;
  /** 4판30부·3판60부를 만관으로 절상. 기본 false */
  kiriageMangan: boolean;
  /** 연풍패 작두 부수 (2 또는 4). 기본 2 (온라인 게임 룰) */
  doubleWindPairFu: 2 | 4;
  /** 켜진 로컬 역 (기본: 전부 켜짐) */
  localYaku: Partial<Record<LocalYakuId, boolean>>;
  /** 대칠성 역만 배수. 기본 2 (자일색을 대체) */
  daichiseiMultiplier: number;
  /** 인화 처리: 'yakuman' | 'mangan'. 기본 'yakuman' */
  renhouValue: 'yakuman' | 'mangan';
  /** 삼마 쯔모 지불: 'tsumozon'(없는 사람 몫 생략) | 'split'(북가 몫을 둘이 반씩). 기본 'tsumozon' */
  sanmaTsumo: 'tsumozon' | 'split';
}

export const DEFAULT_RULES: RuleConfig = {
  players: 4,
  kuitan: true,
  yakumanStacking: true,
  doubleYakuman: true,
  kazoeYakuman: true,
  kiriageMangan: false,
  doubleWindPairFu: 2,
  localYaku: Object.fromEntries(ALL_LOCAL_YAKU.map((id) => [id, true])),
  daichiseiMultiplier: 2,
  renhouValue: 'yakuman',
  sanmaTsumo: 'tsumozon',
};

export const makeRules = (overrides: Partial<RuleConfig> = {}): RuleConfig => ({
  ...DEFAULT_RULES,
  ...overrides,
  localYaku: { ...DEFAULT_RULES.localYaku, ...overrides.localYaku },
});
