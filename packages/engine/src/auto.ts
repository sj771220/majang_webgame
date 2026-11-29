import { apply, autoAction, seatsToAct } from './engine.js';
import type { ApplyResult, GameEvent, GameState } from './types.js';

export { autoAction };

/**
 * 접속이 끊긴 자리가 행동해야 하는 동안 자동 행동을 반복 적용한다.
 * 접속한 사람이 행동해야 하거나 국이 끝나면 멈춘다.
 * (끊긴 사람은 기다리지 않고 바로 자동 행동하므로 시간 초과로 치지 않는다)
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
