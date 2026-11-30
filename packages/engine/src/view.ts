import type { RiichiState, TileId, TileKind, YakumanTenpaiStatus } from '@riichi/rules';
import { legalActions, seatsToAct, timeLimitMs } from './engine.js';
import { isFuriten, playerWaits, visibleDora } from './helpers.js';
import type {
  DiscardInfo, EngineMeld, FinalStanding, GameEvent, GameState, PendingKind, Phase, PlayerAction, RoundResult, Seat,
} from './types.js';

/**
 * 플레이어별 시점. 서버는 이것만 클라이언트로 보낸다.
 * 다른 사람 손패·산패·뒷도라는 포함하지 않는다 (국 종료 결과 화면은 예외).
 */

export interface PublicPlayer {
  seat: Seat;
  score: number;
  connected: boolean;
  melds: EngineMeld[];
  discards: DiscardInfo[];
  nuki: TileId[];
  riichi: RiichiState;
  handCount: number;
  /** 1행동 제한 시간 ms (이번 국에 시간 초과했으면 짧음) — 본인만. 남의 값은 null (선언 창 시간 초과 여부가 드러나지 않게) */
  timeLimitMs: number | null;
  /** 지금 행동을 기다리는 중인지 (선언 창은 본인에게만 표시되므로 남의 창 대기는 false) */
  acting: boolean;
}

export interface SelfInfo {
  hand: TileId[];
  drawn: TileId | null;
  /** 텐파이면 대기 종류 (UI 힌트) */
  waits: TileKind[];
  furiten: boolean;
  yakumanStatus: YakumanTenpaiStatus;
}

/**
 * 화면용 진행 단계. 선언 창이 열려도 선택지가 없는 사람에게는 'waiting'으로 보인다
 * (창이 열렸다는 사실 자체가 "누군가 울기·론 가능"이라는 정보이므로 숨긴다).
 */
export type ViewPhase = Phase | 'waiting';

export interface GameView {
  seat: Seat;
  phase: ViewPhase;
  roundWind: number;
  dealer: Seat;
  honba: number;
  kyoutaku: number;
  wallCount: number;
  doraIndicators: TileId[];
  turn: Seat;
  players: PublicPlayer[];
  self: SelfInfo;
  /** 선언 창: 어떤 패에 대한 창인지 */
  pending: { from: Seat; tile: TileId; kind: PendingKind } | null;
  legal: PlayerAction[];
  lastResult: RoundResult | null;
  standings: FinalStanding[] | null;
}

export function getView(s: GameState, seat: Seat): GameView {
  const me = s.players[seat]!;
  const inWindow = s.phase === 'call' && s.pending !== null && s.pending.options[seat] !== undefined;
  const hidden = s.phase === 'call' && !inWindow;
  // 이 사람 화면에서 "행동 중"으로 보일 자리: 선언 창에서는 자기 자신만, 숨김이면 타패한 사람
  const actingSeats = new Set<Seat>(
    s.phase === 'turn' ? [s.turn]
      : s.phase === 'call' ? (seatsToAct(s).includes(seat) ? [seat] : [s.pending!.from])
        : [],
  );
  return {
    seat,
    phase: hidden ? 'waiting' : s.phase,
    roundWind: s.roundWind,
    dealer: s.dealer,
    honba: s.honba,
    kyoutaku: s.kyoutaku,
    wallCount: s.wall.length,
    doraIndicators: visibleDora(s),
    // 숨김 상태에서는 타패(깡)한 사람이 아직 행동 중인 것처럼 보인다
    turn: hidden ? s.pending!.from : s.turn,
    players: s.players.map((p, i) => ({
      seat: i,
      score: p.score,
      connected: p.connected,
      melds: structuredClone(p.melds),
      discards: structuredClone(p.discards),
      nuki: p.nuki.slice(),
      riichi: p.riichi,
      handCount: p.hand.length,
      timeLimitMs: i === seat ? timeLimitMs(s, i) : null,
      acting: actingSeats.has(i),
    })),
    self: {
      hand: me.hand.slice(),
      drawn: me.drawn,
      waits: playerWaits(me),
      furiten: isFuriten(me),
      yakumanStatus: me.yakumanStatus,
    },
    pending: inWindow ? { from: s.pending!.from, tile: s.pending!.tile, kind: s.pending!.kind } : null,
    legal: legalActions(s, seat),
    lastResult: s.lastResult ? structuredClone(s.lastResult) : null,
    standings: s.standings ? structuredClone(s.standings) : null,
  };
}

/** 이벤트를 해당 자리에 보낼 수 있는 형태로 거른다 (남의 쯔모패·역만 텐파이 연출 숨김) */
export function eventsFor(events: readonly GameEvent[], seat: Seat): GameEvent[] {
  const out: GameEvent[] = [];
  for (const e of events) {
    if (e.type === 'draw' && e.seat !== seat) {
      out.push({ type: 'draw', seat: e.seat, rinshan: e.rinshan });
    } else if ((e.type === 'yakumanTenpai' || (e.type === 'timeout' && e.inCall)) && e.seat !== seat) {
      // 역만 연출과 선언 창 시간 초과는 본인에게만
      continue;
    } else {
      out.push(e);
    }
  }
  return out;
}
