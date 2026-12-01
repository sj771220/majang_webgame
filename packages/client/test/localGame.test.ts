import { describe, expect, it } from 'vitest';
import { autoAction } from '@riichi/engine';
import { LocalGame, type Scheduler, type TableData } from '../src/room/localGame.js';

/** 가짜 시계: 예약된 타이머를 시간순으로 하나씩 실행 */
function fakeScheduler() {
  let now = 0;
  let id = 0;
  const timers = new Map<number, { at: number; fn: () => void }>();
  const sched: Scheduler = {
    now: () => now,
    setTimer(ms, fn) {
      const k = ++id;
      timers.set(k, { at: now + ms, fn });
      return () => timers.delete(k);
    },
  };
  const runNext = (): boolean => {
    let best: [number, { at: number; fn: () => void }] | null = null;
    for (const e of timers) if (!best || e[1].at < best[1].at) best = e;
    if (!best) return false;
    timers.delete(best[0]);
    now = best[1].at;
    best[1].fn();
    return true;
  };
  return { sched, runNext };
}

const me = { userId: 'me', nickname: '나', avatarUrl: null };

describe('개발자 모드 로컬 진행 (나 1명 + 쯔모기리 봇)', () => {
  for (const mode of [3, 4] as const) {
    it(`${mode}인: 내가 화료 가능하면 화료, 아니면 쯔모기리로 반장전이 끝까지 진행된다`, () => {
      const { sched, runNext } = fakeScheduler();
      const g = new LocalGame({ mode, me, seed: `dev-${mode}`, mySeat: 1, scheduler: sched });
      let last: TableData | null = null;
      g.subscribe((d) => (last = d));
      g.start();

      let wins = 0;
      for (let i = 0; i < 20000 && !g.finalStandings; i++) {
        const d = last as TableData | null;
        const v = d?.view;
        // 다른 사람 손패·봇 정보는 보이지 않아야 한다
        if (v) expect(v.seat).toBe(1);
        const win = v?.legal.find((a) => a.type === 'tsumo' || a.type === 'ron');
        if (win) {
          wins++;
          expect(g.act(win)).toBeNull();
          continue;
        }
        if (v && v.legal.length > 0) {
          // 사람 차례: 엔진 자동 행동(쯔모기리/패스)으로 진행
          const a = autoAction((g as unknown as { state: Parameters<typeof autoAction>[0] }).state, 1);
          if (a) {
            expect(g.act(a)).toBeNull();
            continue;
          }
        }
        if (v?.phase === 'roundEnd') {
          g.ready();
          continue;
        }
        if (!runNext()) break;
      }
      const standings = g.finalStandings;
      expect(standings).not.toBeNull();
      // 점수 합 보존 (공탁 리치봉이 남는 경우 제외: 봇은 리치하지 않고 나도 리치하지 않음)
      expect(standings!.reduce((a, s) => a + s.score, 0)).toBe(mode === 4 ? 100000 : 105000);
      expect(g.roster.filter((r) => r.userId.startsWith('bot-'))).toHaveLength(mode - 1);
    });
  }

  it('내 차례에 아무것도 안 하면 제한 시간 뒤 자동으로 진행된다', () => {
    const { sched, runNext } = fakeScheduler();
    const g = new LocalGame({ mode: 4, me, seed: 'timeout', mySeat: 0, scheduler: sched });
    let last: TableData | null = null;
    g.subscribe((d) => (last = d));
    g.start();
    const first = last as unknown as TableData;
    expect(first.view.turn).toBe(0);
    expect(first.myDeadline).toBe(20000);
    runNext(); // 20초 경과 → 시간 초과 자동 쯔모기리
    const after = last as unknown as TableData;
    expect(after.events.some((e) => e.type === 'timeout' && e.seat === 0)).toBe(true);
    expect(after.view.players[0]!.discards).toHaveLength(1);
  });

  it('불가능한 행동은 오류 문구를 돌려주고 상태를 바꾸지 않는다', () => {
    const { sched } = fakeScheduler();
    const g = new LocalGame({ mode: 3, me, seed: 'bad', mySeat: 0, scheduler: sched });
    g.start();
    const before = g.current!.seq;
    expect(g.act({ type: 'ron', seat: 0 })).not.toBeNull();
    expect(g.current!.seq).toBe(before);
  });
});
