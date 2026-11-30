import type {
  MeldType, RiichiState, RuleConfig, ScoreResult, TileId, TileKind, YakumanTenpaiStatus,
} from '@riichi/rules';
import { makeRules } from '@riichi/rules';

export type Seat = number;

// ---------------------------------------------------------------------------
// 설정
// ---------------------------------------------------------------------------

export interface GameConfig {
  players: 3 | 4;
  /** 역·점수 룰 (players는 위 값과 동기화됨) */
  rules: RuleConfig;
  /** 시작 점수. 기본 4인 25000 / 3인 35000 */
  startingPoints: number;
  /** 적도라 사용 (5m·5p·5s 각 1장, 삼마는 5p·5s) */
  redFives: boolean;
  /** 더블·트리플 론 인정. false면 방총자에서 가까운 한 명만 (선착) */
  multiRon: boolean;
  /** 유국만관 */
  nagashiMangan: boolean;
  /** 도중 유국 (구종구패, 사풍연타, 사가리치, 사개깡) */
  abortiveDraws: boolean;
  /** 들통 (0점 미만이면 종료) */
  tobi: boolean;
  /** 오라스 친이 1위로 화료/텐파이하면 종료 (아가리야메·텐파이야메) */
  agariYame: boolean;
  /**
   * 선언 창 위장 지연 (서버에서 사용). 창이 열리지 않은 타패 뒤에도 chance 확률로 ms만큼 기다려
   * "다음 쯔모까지 걸린 시간"으로 창 유무를 알 수 없게 한다. 기본 5% / 2000ms (약 20타패에 1회)
   */
  decoyDelay: { chance: number; ms: number };
  /**
   * 행동 제한 시간 (타패·선언 창 모두 1행동당). 서버가 타이머로 사용.
   * 한 국에서 한 번이라도 시간 초과한 사람은 그 국이 끝날 때까지 penaltyMs, 다음 국에 normalMs로 복귀.
   * 기본 20000ms / 5000ms
   */
  timeLimit: { normalMs: number; penaltyMs: number };
}

export function makeConfig(players: 3 | 4 = 4, overrides: Partial<Omit<GameConfig, 'players'>> = {}): GameConfig {
  return {
    players,
    startingPoints: players === 4 ? 25000 : 35000,
    redFives: true,
    multiRon: true,
    nagashiMangan: true,
    abortiveDraws: true,
    tobi: true,
    agariYame: true,
    decoyDelay: { chance: 0.05, ms: 2000 },
    timeLimit: { normalMs: 20000, penaltyMs: 5000 },
    ...overrides,
    rules: makeRules({ ...overrides.rules, players }),
  };
}

// ---------------------------------------------------------------------------
// 행동
// ---------------------------------------------------------------------------

export type Action =
  | { type: 'discard'; seat: Seat; tile: TileId; riichi?: true }
  | { type: 'tsumo'; seat: Seat }
  | { type: 'ankan'; seat: Seat; kind: TileKind }
  | { type: 'kakan'; seat: Seat; kind: TileKind }
  | { type: 'nuki'; seat: Seat }
  | { type: 'kyuushu'; seat: Seat }
  | { type: 'ron'; seat: Seat }
  | { type: 'chi'; seat: Seat; tiles: [TileId, TileId] }
  | { type: 'pon'; seat: Seat; tiles: [TileId, TileId] }
  | { type: 'daiminkan'; seat: Seat }
  | { type: 'pass'; seat: Seat }
  /** 시스템: 국 결과 확인 후 다음 국으로 */
  | { type: 'nextRound' }
  /** 시스템: 접속 상태 변경 */
  | { type: 'setConnected'; seat: Seat; connected: boolean }
  /** 시스템: 제한 시간 초과 → 자동 행동(쯔모기리/패스) + 그 국 동안 짧은 제한 시간 */
  | { type: 'timeout'; seat: Seat };

export type PlayerAction = Exclude<Action, { type: 'nextRound' } | { type: 'setConnected' } | { type: 'timeout' }>;

// ---------------------------------------------------------------------------
// 상태
// ---------------------------------------------------------------------------

export interface EngineMeld {
  type: MeldType;
  tiles: TileId[];
  /** 남에게서 가져온 패 (안깡은 없음) */
  called?: TileId;
  from?: Seat;
}

export interface DiscardInfo {
  tile: TileId;
  tsumogiri: boolean;
  riichi: boolean;
  /** 울어서 가져간 사람 */
  calledBy?: Seat;
}

export interface PlayerState {
  score: number;
  connected: boolean;
  /** 부로하지 않은 손패 (쯔모한 패 포함) */
  hand: TileId[];
  /** 방금 쯔모한 패 (타패·울기 후 null) */
  drawn: TileId | null;
  melds: EngineMeld[];
  discards: DiscardInfo[];
  /** 삼마 북 뽑기 */
  nuki: TileId[];
  riichi: RiichiState;
  /** 리치 선언패가 아직 통과되지 않음 */
  riichiPending: RiichiState;
  ippatsu: boolean;
  /** 동순 후리텐 (자기 다음 타패까지) */
  furitenTemp: boolean;
  /** 리치 후 놓친 론 → 영구 후리텐 */
  furitenRiichi: boolean;
  /** 울고 나서 버릴 수 없는 패 종류 (쿠이카에 금지) */
  kuikaeBan: TileKind[];
  /** 이번 국에서 타패한 적 있는지 */
  hasDiscarded: boolean;
  /** 마지막으로 알린 역만 텐파이 상태 */
  yakumanStatus: YakumanTenpaiStatus;
  /** 이번 국에서 시간 초과한 적 있음 → 이 국 동안 짧은 제한 시간 (다음 국에 초기화) */
  timedOut: boolean;
}

export interface DeadWall {
  /** 영상패 (꺼낼 때마다 산패 끝에서 1장 보충) */
  rinshan: TileId[];
  indicators: TileId[];
  ura: TileId[];
}

/** discard = 타패, chankan = 가깡, ankan = 안깡(국사만), nuki = 삼마 북 뽑기 */
export type PendingKind = 'discard' | 'chankan' | 'ankan' | 'nuki';

export interface PendingCall {
  kind: PendingKind;
  from: Seat;
  tile: TileId;
  options: Partial<Record<Seat, PlayerAction[]>>;
  responses: Partial<Record<Seat, PlayerAction>>;
  /** chankan/ankan 창에서 론이 없으면 완성할 깡 */
  kan?: { seat: Seat; kind: TileKind; type: 'kakan' | 'ankan' };
}

export interface WinResult {
  seat: Seat;
  /** 론이면 방총자, 쯔모면 null */
  from: Seat | null;
  winTile: TileId;
  hand: TileId[];
  melds: EngineMeld[];
  score: ScoreResult;
}

export type AbortReason = 'kyuushu' | 'suufon' | 'suucha' | 'suukaikan';

export interface RoundResult {
  kind: 'win' | 'exhaustive' | 'abortive';
  abortReason?: AbortReason;
  wins: WinResult[];
  /** 유국 시 텐파이한 자리 */
  tenpai: Seat[];
  /** 유국만관 달성자 */
  nagashi: Seat[];
  /** 자리별 점수 변동 (리치봉 공탁 회수 포함) */
  deltas: number[];
  doraIndicators: TileId[];
  uraIndicators: TileId[];
  /** 국 종료 시 공개 손패: 화료자·텐파이한 사람·구종구패 선언자, 나머지는 null */
  hands: (TileId[] | null)[];
  renchan: boolean;
  gameOver: boolean;
}

export interface FinalStanding {
  seat: Seat;
  score: number;
  rank: number;
}

export type Phase = 'turn' | 'call' | 'roundEnd' | 'gameEnd';

export interface GameState {
  config: GameConfig;
  seed: string;
  players: PlayerState[];
  /** 0 = 동장, 1 = 남장 */
  roundWind: number;
  dealer: Seat;
  honba: number;
  /** 공탁 리치봉 개수 */
  kyoutaku: number;
  /** 0부터 증가하는 국 번호 (산패 시드에 사용) */
  roundCounter: number;
  wall: TileId[];
  deadWall: DeadWall;
  /** 공개된 도라 표시패 수 */
  doraCount: number;
  /** 명깡·가깡 후 타패 시 공개할 깡도라 수 */
  pendingKanDora: number;
  turn: Seat;
  /** 'draw' = 쯔모 후, 'call' = 치·퐁 후 (쯔모/깡 불가) */
  turnKind: 'draw' | 'call';
  phase: Phase;
  pending: PendingCall | null;
  /** 영상패로 쯔모한 직후 */
  afterKan: boolean;
  /** 이번 국 첫 순회 중 울기(안깡 포함)가 없었음 */
  noCallsYet: boolean;
  kanSeats: Seat[];
  lastResult: RoundResult | null;
  standings: FinalStanding[] | null;
}

// ---------------------------------------------------------------------------
// 이벤트 (UI 애니메이션·로그용)
// ---------------------------------------------------------------------------

export type GameEvent =
  | { type: 'roundStart'; roundWind: number; dealer: Seat; honba: number; kyoutaku: number; doraIndicator: TileId }
  /** tile은 본인에게만 보인다 (eventsFor에서 제거) */
  | { type: 'draw'; seat: Seat; tile?: TileId; rinshan: boolean }
  | { type: 'discard'; seat: Seat; tile: TileId; tsumogiri: boolean; riichi: boolean }
  | { type: 'riichiEstablished'; seat: Seat; double: boolean }
  | { type: 'call'; seat: Seat; meld: EngineMeld }
  | { type: 'kan'; seat: Seat; meld: EngineMeld }
  | { type: 'nuki'; seat: Seat; tile: TileId }
  | { type: 'doraReveal'; indicator: TileId }
  /** 역만 텐파이 연출 — 본인에게만 */
  | { type: 'yakumanTenpai'; seat: Seat; status: Exclude<YakumanTenpaiStatus, 'none'> }
  | { type: 'win'; result: RoundResult }
  | { type: 'ryuukyoku'; result: RoundResult }
  | { type: 'connection'; seat: Seat; connected: boolean }
  /** 시간 초과로 자동 행동함 (이어서 그 행동의 이벤트가 따라온다) */
  | { type: 'timeout'; seat: Seat; inCall: boolean }
  | { type: 'gameEnd'; standings: FinalStanding[] };

export interface ApplyResult {
  state: GameState;
  events: GameEvent[];
}
