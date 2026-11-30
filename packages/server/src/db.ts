import { computeGameStats, type GameRecord } from './room/stats.js';

/**
 * D1 전적 기록·조회 (docs/server-spec.md 9장). 게임 종료 시 한 번에 batch로 기록한다.
 */
export async function recordGame(db: D1Database, rec: GameRecord): Promise<void> {
  const stats = computeGameStats(rec);
  const stmts: D1PreparedStatement[] = [
    db.prepare('INSERT OR IGNORE INTO games (id, room_id, mode, started_at, ended_at) VALUES (?, ?, ?, ?, ?)')
      .bind(rec.gameId, rec.roomId, rec.mode, rec.startedAt, rec.endedAt),
    db.prepare("UPDATE rooms SET status = 'finished' WHERE id = ?").bind(rec.roomId),
  ];
  for (const p of stats) {
    stmts.push(
      db.prepare('INSERT OR IGNORE INTO game_players (game_id, seat, user_id, final_score, rank) VALUES (?, ?, ?, ?, ?)')
        .bind(rec.gameId, p.seat, p.userId, p.finalScore, p.rank),
      db.prepare(
        `INSERT INTO player_stats (user_id, mode, games, firsts, rounds, wins, deal_ins) VALUES (?1, ?2, 1, ?3, ?4, ?5, ?6)
         ON CONFLICT(user_id, mode) DO UPDATE SET
           games = games + 1, firsts = firsts + ?3, rounds = rounds + ?4, wins = wins + ?5, deal_ins = deal_ins + ?6`,
      ).bind(p.userId, p.mode, p.first ? 1 : 0, p.rounds, p.wins, p.dealIns),
    );
    for (const [yakuId, count] of Object.entries(p.yaku)) {
      stmts.push(
        db.prepare(
          `INSERT INTO yaku_stats (user_id, mode, yaku_id, count) VALUES (?1, ?2, ?3, ?4)
           ON CONFLICT(user_id, mode, yaku_id) DO UPDATE SET count = count + ?4`,
        ).bind(p.userId, p.mode, yakuId, count),
      );
    }
  }
  await db.batch(stmts);
}

export interface StatsResponse {
  mode: 3 | 4;
  games: number;
  firstRate: number | null;
  winRate: number | null;
  dealInRate: number | null;
  yaku: { id: string; count: number }[];
  recent: { gameId: string; endedAt: number; rank: number; score: number }[];
}

export async function getStats(db: D1Database, userId: string, mode: 3 | 4): Promise<StatsResponse> {
  const [ps, yaku, recent] = await db.batch([
    db.prepare('SELECT games, firsts, rounds, wins, deal_ins FROM player_stats WHERE user_id = ? AND mode = ?').bind(userId, mode),
    db.prepare('SELECT yaku_id, count FROM yaku_stats WHERE user_id = ? AND mode = ? ORDER BY count DESC').bind(userId, mode),
    db.prepare(
      `SELECT g.id, g.ended_at, gp.rank, gp.final_score FROM game_players gp JOIN games g ON g.id = gp.game_id
       WHERE gp.user_id = ? AND g.mode = ? ORDER BY g.ended_at DESC LIMIT 20`,
    ).bind(userId, mode),
  ]);
  const s = (ps!.results[0] ?? null) as { games: number; firsts: number; rounds: number; wins: number; deal_ins: number } | null;
  const rate = (a: number, b: number) => (b > 0 ? a / b : null);
  return {
    mode,
    games: s?.games ?? 0,
    firstRate: s ? rate(s.firsts, s.games) : null,
    winRate: s ? rate(s.wins, s.rounds) : null,
    dealInRate: s ? rate(s.deal_ins, s.rounds) : null,
    yaku: (yaku!.results as { yaku_id: string; count: number }[]).map((r) => ({ id: r.yaku_id, count: r.count })),
    recent: (recent!.results as { id: string; ended_at: number; rank: number; final_score: number }[])
      .map((r) => ({ gameId: r.id, endedAt: r.ended_at, rank: r.rank, score: r.final_score })),
  };
}
