import type { RiichiState, TileId, TileKind, YakumanTenpaiStatus } from '@riichi/rules';
import { legalActions } from './engine.js';
import { isFuriten, playerWaits, visibleDora } from './helpers.js';
import type {
  DiscardInfo, EngineMeld, FinalStanding, GameEvent, GameState, Phase, PlayerAction, RoundResult, Seat,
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
}

export interface SelfInfo {
  hand: TileId[];
  drawn: TileId | null;
  /** 텐파이면 대기 종류 (UI 힌트) */
  waits: TileKind[];
  furiten: boolean;
  yakumanStatus: YakumanTenpaiStatus;
}

export interface GameView {
  seat: Seat;
  phase: Phase;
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
  pending: { from: Seat; tile: TileId; kind: 'discard' | 'chankan' | 'ankan' } | null;
  legal: PlayerAction[];
  lastResult: RoundResult | null;
  standings: FinalStanding[] | null;
}

export function getView(s: GameState, seat: Seat): GameView {
  const me = s.players[seat]!;
  return {
    seat,
    phase: s.phase,
    roundWind: s.roundWind,
    dealer: s.dealer,
    honba: s.honba,
    kyoutaku: s.kyoutaku,
    wallCount: s.wall.length,
    doraIndicators: visibleDora(s),
    turn: s.turn,
    players: s.players.map((p, i) => ({
      seat: i,
      score: p.score,
      connected: p.connected,
      melds: structuredClone(p.melds),
      discards: structuredClone(p.discards),
      nuki: p.nuki.slice(),
      riichi: p.riichi,
      handCount: p.hand.length,
    })),
    self: {
      hand: me.hand.slice(),
      drawn: me.drawn,
      waits: playerWaits(me),
      furiten: isFuriten(me),
      yakumanStatus: me.yakumanStatus,
    },
    pending: s.phase === 'call' && s.pending ? { from: s.pending.from, tile: s.pending.tile, kind: s.pending.kind } : null,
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
    } else if (e.type === 'yakumanTenpai' && e.seat !== seat) {
      continue;
    } else {
      out.push(e);
    }
  }
  return out;
}
