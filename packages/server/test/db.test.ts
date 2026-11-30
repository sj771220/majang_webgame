import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildRecordStatements } from '../src/db.js';
import type { GameRecord } from '../src/room/stats.js';

// D1은 SQLite이므로 Node 내장 SQLite에 실제 마이그레이션을 적용해 문장을 검증한다
const require = createRequire(import.meta.url);
const { DatabaseSync } = require('node:sqlite') as typeof import('node:sqlite');
const schema = readFileSync(fileURLToPath(new URL('../migrations/0001_init.sql', import.meta.url)), 'utf8');

function freshDb() {
  const db = new DatabaseSync(':memory:');
  db.exec(schema);
  db.prepare("INSERT INTO rooms (id, invite_token, mode, host_user_id, status, created_at) VALUES ('r1', 't1', 4, 'a', 'playing', 0)").run();
  return db;
}

/** D1 batch처럼 한 트랜잭션으로 실행 */
function runBatch(db: InstanceType<typeof DatabaseSync>, rec: GameRecord) {
  const stmts = buildRecordStatements(rec);
  db.exec('BEGIN');
  try {
    for (const s of stmts) db.prepare(s.sql).run(...s.params);
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  return stmts;
}

const win = (seat: number, from: number | null, yaku: string[]) => ({
  seat, from, winTile: 0, hand: [], melds: [],
  score: { yaku: yaku.map((id) => ({ id, name: id, han: 1, yakuman: 0 })), limit: 'none' },
});

function record(gameId: string, yakuPerWin = ['riichi', 'pinfu']): GameRecord {
  return {
    gameId, roomId: 'r1', mode: 4, startedAt: 1, endedAt: 2, seats: ['a', 'b', 'c', 'd'],
    standings: [{ seat: 1, score: 40000, rank: 1 }, { seat: 2, score: 30000, rank: 2 }, { seat: 3, score: 20000, rank: 3 }, { seat: 0, score: 10000, rank: 4 }],
    rounds: [
      { wins: [win(1, 0, yakuPerWin), win(2, 0, ['tanyao'])] },
      { wins: [win(1, null, ['riichi'])] },
      { wins: [] },
    ] as never,
  };
}

describe('전적 기록 SQL (실제 스키마에 실행)', () => {
  it('한 판 기록: 게임·참가자·통계·역 통계', () => {
    const db = freshDb();
    const stmts = runBatch(db, record('g1'));
    expect(stmts.length).toBeLessThanOrEqual(6);
    expect(db.prepare('SELECT COUNT(*) n FROM games').get()).toEqual({ n: 1 });
    expect(db.prepare('SELECT COUNT(*) n FROM game_players').get()).toEqual({ n: 4 });
    expect(db.prepare("SELECT games, firsts, rounds, wins, deal_ins FROM player_stats WHERE user_id = 'b'").get())
      .toEqual({ games: 1, firsts: 1, rounds: 3, wins: 2, deal_ins: 0 });
    expect(db.prepare("SELECT games, firsts, wins, deal_ins FROM player_stats WHERE user_id = 'a'").get())
      .toEqual({ games: 1, firsts: 0, wins: 0, deal_ins: 1 });
    expect(db.prepare("SELECT count FROM yaku_stats WHERE user_id = 'b' AND yaku_id = 'riichi'").get()).toEqual({ count: 2 });
    expect(db.prepare("SELECT status FROM rooms WHERE id = 'r1'").get()).toEqual({ status: 'finished' });
  });

  it('같은 게임을 다시 기록해도(재시도) 통계가 두 번 더해지지 않음', () => {
    const db = freshDb();
    runBatch(db, record('g1'));
    runBatch(db, record('g1'));
    runBatch(db, record('g1'));
    expect(db.prepare('SELECT COUNT(*) n FROM game_players').get()).toEqual({ n: 4 });
    expect(db.prepare("SELECT games, wins FROM player_stats WHERE user_id = 'b'").get()).toEqual({ games: 1, wins: 2 });
    expect(db.prepare("SELECT count FROM yaku_stats WHERE user_id = 'b' AND yaku_id = 'riichi'").get()).toEqual({ count: 2 });
  });

  it('다른 게임은 누적', () => {
    const db = freshDb();
    runBatch(db, record('g1'));
    runBatch(db, record('g2'));
    expect(db.prepare("SELECT games, firsts, wins FROM player_stats WHERE user_id = 'b'").get()).toEqual({ games: 2, firsts: 2, wins: 4 });
    expect(db.prepare("SELECT count FROM yaku_stats WHERE user_id = 'b' AND yaku_id = 'riichi'").get()).toEqual({ count: 4 });
  });

  it('역 종류가 많아도 문장당 바인딩 100개 이하로 나뉨', () => {
    const many = Array.from({ length: 45 }, (_, i) => `yaku${i}`);
    const stmts = buildRecordStatements(record('g3', many));
    for (const s of stmts) expect(s.params.length).toBeLessThanOrEqual(100);
    expect(stmts.length).toBeLessThan(50);
    const db = freshDb();
    runBatch(db, record('g3', many));
    expect(db.prepare("SELECT COUNT(*) n FROM yaku_stats WHERE user_id = 'b'").get()).toEqual({ n: 46 }); // 45 + riichi
  });
});
