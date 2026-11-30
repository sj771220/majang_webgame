import { computeGameStats, type GameRecord } from './room/stats.js';

/**
 * D1 전적 기록·조회 (docs/server-spec.md 9장). 게임 종료 시 한 번에 batch(한 트랜잭션)로 기록한다.
 *
 * - 여러 번 실행해도 안전(재시도용): 모든 집계 문장은 "이 게임이 아직 기록되지 않았을 때만" 실행되고,
 *   games 행은 같은 트랜잭션의 마지막에 넣는다. 이미 기록된 게임이면 아무것도 바뀌지 않는다.
 * - 문장 수를 작게(보통 5개 안팎): 여러 행을 한 문장으로 넣는다. D1 무료 플랜의 호출당 쿼리 수 한도(50)와
 *   문장당 바인딩 변수 한도(100)를 넘지 않도록 역 통계는 20행씩 나눈다.
 */
export interface SqlStatement {
  sql: string;
  params: (string | number)[];
}

const NOT_RECORDED = 'WHERE NOT EXISTS (SELECT 1 FROM games WHERE id = ?)';
const YAKU_ROWS_PER_STATEMENT = 20; // 20행 × 4변수 + 1 = 81 ≤ 100

function multiRow(width: number, rows: number): string {
  const one = `(${new Array(width).fill('?').join(', ')})`;
  return new Array(rows).fill(one).join(', ');
}

export function buildRecordStatements(rec: GameRecord): SqlStatement[] {
  const stats = computeGameStats(rec);
  const out: SqlStatement[] = [];

  out.push({
    sql: `INSERT INTO game_players (game_id, seat, user_id, final_score, rank)
          SELECT column1, column2, column3, column4, column5 FROM (VALUES ${multiRow(5, stats.length)}) ${NOT_RECORDED}`,
    params: [...stats.flatMap((p) => [rec.gameId, p.seat, p.userId, p.finalScore, p.rank]), rec.gameId],
  });

  out.push({
    sql: `INSERT INTO player_stats (user_id, mode, games, firsts, rounds, wins, deal_ins)
          SELECT column1, column2, 1, column3, column4, column5, column6 FROM (VALUES ${multiRow(6, stats.length)}) ${NOT_RECORDED}
          ON CONFLICT(user_id, mode) DO UPDATE SET
            games = games + 1, firsts = firsts + excluded.firsts, rounds = rounds + excluded.rounds,
            wins = wins + excluded.wins, deal_ins = deal_ins + excluded.deal_ins`,
    params: [...stats.flatMap((p) => [p.userId, p.mode, p.first ? 1 : 0, p.rounds, p.wins, p.dealIns]), rec.gameId],
  });

  const yakuRows = stats.flatMap((p) => Object.entries(p.yaku).map(([id, n]) => [p.userId, p.mode, id, n] as (string | number)[]));
  for (let i = 0; i < yakuRows.length; i += YAKU_ROWS_PER_STATEMENT) {
    const chunk = yakuRows.slice(i, i + YAKU_ROWS_PER_STATEMENT);
    out.push({
      sql: `INSERT INTO yaku_stats (user_id, mode, yaku_id, count)
            SELECT column1, column2, column3, column4 FROM (VALUES ${multiRow(4, chunk.length)}) ${NOT_RECORDED}
            ON CONFLICT(user_id, mode, yaku_id) DO UPDATE SET count = count + excluded.count`,
      params: [...chunk.flat(), rec.gameId],
    });
  }

  out.push({ sql: "UPDATE rooms SET status = 'finished' WHERE id = ?", params: [rec.roomId] });
  // 마지막: 이 행이 들어가면 "기록됨" — 같은 트랜잭션이라 위 집계와 함께 들어가거나 함께 실패한다
  out.push({
    sql: 'INSERT OR IGNORE INTO games (id, room_id, mode, started_at, ended_at) VALUES (?, ?, ?, ?, ?)',
    params: [rec.gameId, rec.roomId, rec.mode, rec.startedAt, rec.endedAt],
  });
  return out;
}

export async function recordGame(db: D1Database, rec: GameRecord): Promise<void> {
  await db.batch(buildRecordStatements(rec).map((s) => db.prepare(s.sql).bind(...s.params)));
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
