import type { Action, GameState } from './types.js';

/**
 * 선언 창 위장 지연 (서버용).
 *
 * 선언 창은 누군가 울기·론을 할 수 있을 때만 열리므로, 타패 후 다음 쯔모까지 걸린 시간으로
 * 창 유무를 짐작할 수 있다. 매번 기다리면 진행이 느려지므로, 창이 열리지 않은 타패(깡·북 뽑기 포함) 뒤에
 * config.decoyDelay.chance 확률로 config.decoyDelay.ms 만큼 기다린 뒤 결과를 보낸다.
 *
 * random 은 반드시 서버 쪽 난수(예: crypto)를 쓴다. 게임 시드로 만든 난수를 쓰면
 * 리플레이·시드 공개 시 위장이 드러난다.
 *
 * @returns 기다릴 밀리초 (0이면 바로 진행)
 */
export function decoyDelayMs(prev: GameState, action: Action, next: GameState, random: () => number): number {
  const opensWindowCandidate =
    prev.phase === 'turn' && (action.type === 'discard' || action.type === 'ankan' || action.type === 'kakan' || action.type === 'nuki');
  // 실제로 창이 열렸거나 국이 끝났으면 위장할 필요 없음
  if (!opensWindowCandidate || next.phase !== 'turn') return 0;
  const { chance, ms } = prev.config.decoyDelay;
  return random() < chance ? ms : 0;
}
