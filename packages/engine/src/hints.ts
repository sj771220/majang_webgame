import {
  type TileId, type TileKind, type WinContext,
  EAST, isRedId, kindOfId, scoreWin, toCounts, waits,
} from '@riichi/rules';
import { toRulesMeld } from './helpers.js';
import { makeConfig } from './types.js';
import type { GameView } from './view.js';

/**
 * 화면 힌트: 대기패·남은 장수·예상 역 (본인 화면 정보 GameView만 사용 — 숨겨진 정보 없음, 서버는 쓰지 않음).
 * - 텐파이일 때 지금 대기 (waitHints)
 * - 내 차례에 이 패를 버리면 텐파이가 되는지, 그때 대기·예상 역 (discardHint)
 * 예상 점수는 공개된 도라·적도라·북만 반영한다. 뒷도라·일발·해저·영상개화 등 그때 상황에 따른 것은 빠진다.
 */

export interface ScorePreview {
  yaku: { id: string; name: string; han: number; yakuman: number }[];
  han: number;
  fu: number;
  yakumanMultiplier: number;
  dora: number;
  /** 받는 점수 합계 (본장 포함) */
  points: number;
  limit: string;
}

export interface WaitHint {
  kind: TileKind;
  /** 내 화면에서 보이지 않는 남은 장수 (산·남의 손패에 있을 수 있는 수) */
  remaining: number;
  /** 론으로 났을 때 (역이 없으면 null) */
  ron: ScorePreview | null;
  /** 쯔모로 났을 때 (역이 없으면 null) */
  tsumo: ScorePreview | null;
  /** 내 버림패에 있는 패라 론할 수 없음(후리텐) */
  furiten: boolean;
}

export interface DiscardHint {
  /** 버릴 패 */
  tile: TileId;
  waits: WaitHint[];
}

type HintOptions = { riichi?: boolean };

/** 내 화면에서 보이는 패 장수 (종류별) */
function visibleCounts(view: GameView, myHand: readonly TileId[]): number[] {
  const c = new Array<number>(34).fill(0);
  const add = (id: TileId) => c[kindOfId(id)]!++;
  myHand.forEach(add);
  view.doraIndicators.forEach(add);
  for (const p of view.players) {
    for (const d of p.discards) if (d.calledBy === undefined) add(d.tile); // 울어 간 패는 그 사람의 부로에서 센다
    for (const m of p.melds) m.tiles.forEach(add);
    p.nuki.forEach(add);
  }
  return c;
}

function preview(view: GameView, hand13: readonly TileId[], winKind: TileKind, isTsumo: boolean, riichi: boolean): ScorePreview | null {
  const me = view.players[view.seat]!;
  const n = view.players.length;
  const config = makeConfig(n as 3 | 4);
  const red = config.redFives ? [...hand13, ...me.melds.flatMap((m) => m.tiles)].filter(isRedId).length : 0;
  const ctx: WinContext = {
    hand: hand13.map(kindOfId),
    melds: me.melds.map(toRulesMeld),
    winTile: winKind,
    isTsumo,
    seatWind: EAST + ((view.seat - view.dealer + n) % n),
    roundWind: EAST + view.roundWind,
    riichi: riichi || me.riichi !== 'none' ? (me.riichi === 'double' ? 'double' : 'riichi') : 'none',
    doraIndicators: view.doraIndicators.map(kindOfId),
    redCount: red,
    nukiCount: me.nuki.length,
  };
  const r = scoreWin(ctx, { isDealer: view.seat === view.dealer, honba: view.honba }, config.rules);
  if (!r) return null;
  return {
    yaku: r.yaku.map((y) => ({ id: y.id, name: y.name, han: y.han, yakuman: y.yakuman })),
    han: r.han,
    fu: r.fu,
    yakumanMultiplier: r.yakumanMultiplier,
    dora: r.dora.dora + r.dora.red + r.dora.nuki,
    points: r.payment.total,
    limit: r.limit,
  };
}

function hintsFor(view: GameView, hand13: readonly TileId[], extraVisible: readonly TileId[], opts: HintOptions): WaitHint[] {
  const kinds = waits(toCounts(hand13.map(kindOfId)));
  if (kinds.length === 0) return [];
  const seen = visibleCounts(view, [...hand13, ...extraVisible]);
  const myDiscards = new Set([...view.players[view.seat]!.discards.map((d) => kindOfId(d.tile)), ...extraVisible.map(kindOfId)]);
  return kinds.map((kind) => ({
    kind,
    remaining: Math.max(0, 4 - seen[kind]!),
    ron: preview(view, hand13, kind, false, opts.riichi ?? false),
    tsumo: preview(view, hand13, kind, true, opts.riichi ?? false),
    furiten: myDiscards.has(kind),
  }));
}

/** 지금 손패가 텐파이면 대기별 힌트 (내 차례에 패를 뽑은 상태면 뽑은 패를 뺀 손패 기준 — 리치 중 표시용) */
export function waitHints(view: GameView): WaitHint[] {
  const { hand: all, drawn } = view.self;
  const hand = all.length % 3 === 2 && drawn !== null ? all.filter((t) => t !== drawn) : all;
  if (hand.length % 3 !== 1) return [];
  return hintsFor(view, hand, [], {});
}

/** 내 차례(뽑은 상태)에 tile을 버리면 텐파이인지, 그때 대기·예상 역. riichi=true면 리치 선언 기준 */
export function discardHint(view: GameView, tile: TileId, opts: HintOptions = {}): DiscardHint | null {
  const all = view.self.hand;
  if (all.length % 3 !== 2 || !all.includes(tile)) return null;
  const rest = all.filter((t) => t !== tile);
  const w = hintsFor(view, rest, [tile], opts);
  return w.length ? { tile, waits: w } : null;
}
