import { apply, legalActions, seatsToAct } from './engine.js';
import type { ApplyResult, GameEvent, GameState, PlayerAction, Seat } from './types.js';

/**
 * 자동 행동 (공통 규칙 3: 접속이 끊긴 동안은 쯔모기리만, 화료·울기 없음).
 * 시간 초과 처리에도 같은 행동을 쓴다.
 * - 자기 차례: 쯔모한 패를 그대로 버림 (울고 난 직후라 쯔모패가 없으면 버릴 수 있는 첫 패)
 * - 선언 창: 패스
 */
export function autoAction(s: GameState, seat: Seat): PlayerAction | null {
  const legal = legalActions(s, seat);
  if (legal.length === 0) return null;
  if (s.phase === 'call') return legal.find((a) => a.type === 'pass') ?? null;
  const p = s.players[seat]!;
  const discards = legal.filter((a) => a.type === 'discard' && !a.riichi);
  return discards.find((a) => a.type === 'discard' && a.tile === p.drawn) ?? discards[0] ?? null;
}

/**
 * 접속이 끊긴 자리가 행동해야 하는 동안 자동 행동을 반복 적용한다.
 * 접속한 사람이 행동해야 하거나 국이 끝나면 멈춘다.
 */
export function runDisconnected(state: GameState): ApplyResult {
  let s = state;
  const events: GameEvent[] = [];
  for (let guard = 0; guard < 10000; guard++) {
    const seat = seatsToAct(s).find((x) => !s.players[x]!.connected);
    if (seat === undefined) return { state: s, events };
    const action = autoAction(s, seat);
    if (!action) return { state: s, events };
    const r = apply(s, action);
    s = r.state;
    events.push(...r.events);
  }
  throw new Error('자동 진행이 끝나지 않음');
}
