import type { FinalStanding, RoundResult } from '@riichi/engine';

/** 게임 1판 기록 (게임 종료 시 D1에 저장) */
export interface GameRecord {
  gameId: string;
  roomId: string;
  mode: 3 | 4;
  startedAt: number;
  endedAt: number;
  /** 자리 → userId */
  seats: string[];
  standings: FinalStanding[];
  rounds: RoundResult[];
}

export interface PlayerGameStats {
  userId: string;
  mode: 3 | 4;
  seat: number;
  finalScore: number;
  rank: number;
  first: boolean;
  /** 참여한 국 수 */
  rounds: number;
  /** 화료한 국 수 (더블 론도 화료자마다 1) */
  wins: number;
  /** 방총한 국 수 */
  dealIns: number;
  /** 역 ID → 달성 횟수 (역만·헤아림·로컬 역 포함) */
  yaku: Record<string, number>;
}

/**
 * 전적 집계 (docs/server-spec.md 9장, CLAUDE.md 전적 규칙)
 * - 승률 = 1위율, 화료율 = 화료 국 ÷ 참여 국, 방총율 = 방총 국 ÷ 참여 국
 * - 더블 론은 방총자 1회(국 기준), 화료자는 각자 1회
 */
export function computeGameStats(rec: GameRecord): PlayerGameStats[] {
  return rec.seats.map((userId, seat) => {
    const standing = rec.standings.find((s) => s.seat === seat)!;
    let wins = 0;
    let dealIns = 0;
    const yaku: Record<string, number> = {};
    for (const r of rec.rounds) {
      const mine = r.wins.filter((w) => w.seat === seat);
      if (mine.length) wins++;
      if (r.wins.some((w) => w.from === seat)) dealIns++;
      for (const w of mine) {
        for (const y of w.score.yaku) yaku[y.id] = (yaku[y.id] ?? 0) + 1;
        if (w.score.limit === 'kazoe') yaku['kazoe'] = (yaku['kazoe'] ?? 0) + 1;
      }
    }
    return {
      userId, mode: rec.mode, seat, finalScore: standing.score, rank: standing.rank, first: standing.rank === 1,
      rounds: rec.rounds.length, wins, dealIns, yaku,
    };
  });
}
