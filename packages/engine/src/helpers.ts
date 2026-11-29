import {
  type Meld, type TileId, type TileKind, type WinContext, type ScoreResult,
  EAST, isRedId, kindOfId, scoreWin, toCounts, waits,
} from '@riichi/rules';
import type { EngineMeld, GameState, PlayerState, Seat } from './types.js';

export const kinds = (ids: readonly TileId[]): TileKind[] => ids.map(kindOfId);
export const countKind = (ids: readonly TileId[], k: TileKind): number => ids.filter((id) => kindOfId(id) === k).length;
export const nextSeat = (s: GameState, seat: Seat): Seat => (seat + 1) % s.config.players;

export const seatWindOf = (s: GameState, seat: Seat): TileKind =>
  EAST + ((seat - s.dealer + s.config.players) % s.config.players);
export const roundWindKind = (s: GameState): TileKind => EAST + s.roundWind;

export const isMenzenPlayer = (p: PlayerState): boolean => p.melds.every((m) => m.type === 'ankan');

export function toRulesMeld(m: EngineMeld): Meld {
  return { type: m.type, tile: Math.min(...kinds(m.tiles)) };
}

export const meldTiles = (p: PlayerState): TileId[] => p.melds.flatMap((m) => m.tiles);

export function redCount(s: GameState, ids: readonly TileId[]): number {
  return s.config.redFives ? ids.filter(isRedId).length : 0;
}

export const visibleDora = (s: GameState): TileId[] => s.deadWall.indicators.slice(0, s.doraCount);
export const visibleUra = (s: GameState): TileId[] => s.deadWall.ura.slice(0, s.doraCount);

/** 3n+1장 손패의 대기 종류 */
export function playerWaits(p: PlayerState): TileKind[] {
  if (p.hand.length % 3 !== 1) return [];
  return waits(toCounts(kinds(p.hand)));
}

/** 후리텐: 동순/리치 후리텐, 또는 대기패를 스스로 버린 적 있음 */
export function isFuriten(p: PlayerState): boolean {
  if (p.furitenTemp || p.furitenRiichi) return true;
  const ws = playerWaits(p);
  return p.discards.some((d) => ws.includes(kindOfId(d.tile)));
}

export interface WinFlags {
  rinshan?: boolean;
  chankan?: boolean;
}

/** 화료 판정용 상황 정보 구성 */
export function buildWinContext(s: GameState, seat: Seat, winTile: TileId, isTsumo: boolean, flags: WinFlags = {}): WinContext {
  const p = s.players[seat]!;
  const handIds = isTsumo ? p.hand.filter((id) => id !== winTile) : p.hand;
  const firstTurn = !p.hasDiscarded && s.noCallsYet;
  const isDealer = seat === s.dealer;
  const riichi = p.riichi !== 'none';
  const allIds = [...handIds, winTile, ...meldTiles(p)];
  const ctx: WinContext = {
    hand: kinds(handIds),
    melds: p.melds.map(toRulesMeld),
    winTile: kindOfId(winTile),
    isTsumo,
    seatWind: seatWindOf(s, seat),
    roundWind: roundWindKind(s),
    riichi: p.riichi,
    ippatsu: p.ippatsu,
    lastTile: s.wall.length === 0 && !(isTsumo && flags.rinshan),
    rinshan: isTsumo && (flags.rinshan ?? false),
    chankan: !isTsumo && (flags.chankan ?? false),
    tenhou: isTsumo && isDealer && firstTurn,
    chiihou: isTsumo && !isDealer && firstTurn,
    renhou: !isTsumo && !isDealer && firstTurn,
    doraIndicators: kinds(visibleDora(s)),
    redCount: redCount(s, allIds),
    nukiCount: p.nuki.length,
  };
  if (riichi) ctx.uraIndicators = kinds(visibleUra(s));
  return ctx;
}

export function evaluateWin(s: GameState, seat: Seat, winTile: TileId, isTsumo: boolean, flags: WinFlags = {}): ScoreResult | null {
  const ctx = buildWinContext(s, seat, winTile, isTsumo, flags);
  return scoreWin(ctx, { isDealer: seat === s.dealer, honba: s.honba }, s.config.rules);
}

/** 레드 여부까지 구분해서 같은 종류 패 중 서로 다른 선택지만 남긴다 */
export function distinctByRed(ids: TileId[]): TileId[] {
  const seen = new Set<string>();
  const out: TileId[] = [];
  for (const id of ids) {
    const key = `${kindOfId(id)}:${isRedId(id)}`;
    if (!seen.has(key)) {
      seen.add(key);
      out.push(id);
    }
  }
  return out;
}

/** 손패에서 종류 k인 패 n장 고르기 (적도라가 아닌 패 우선) */
export function pickKind(hand: TileId[], k: TileKind, n: number): TileId[] {
  return hand
    .filter((id) => kindOfId(id) === k)
    .sort((a, b) => Number(isRedId(a)) - Number(isRedId(b)) || a - b)
    .slice(0, n);
}

export function removeIds(arr: TileId[], ids: readonly TileId[]): void {
  for (const id of ids) {
    const i = arr.indexOf(id);
    if (i < 0) throw new Error(`패 ${id} 없음`);
    arr.splice(i, 1);
  }
}

/** 행동 비교용 안정 키 */
export function actionKey(a: object): string {
  const norm: Record<string, unknown> = {};
  for (const key of Object.keys(a).sort()) {
    const v = (a as Record<string, unknown>)[key];
    if (v === undefined) continue;
    norm[key] = Array.isArray(v) ? [...v].sort((x, y) => Number(x) - Number(y)) : v;
  }
  return JSON.stringify(norm);
}
