import { describe, expect, it } from 'vitest';
import { PROTOCOL_VERSION, type UpdateMessage } from '@riichi/protocol';
import { RoomCore, ROUND_RESULT_MS } from '../src/room/core.js';
import { computeGameStats } from '../src/room/stats.js';
import { FakeClock, FakeConn, MemoryStorage, makeHooks, member } from './fakes.js';

const send = (core: RoomCore, conn: FakeConn, o: object) => core.message(conn, JSON.stringify({ v: PROTOCOL_VERSION, ...o }));

function setup(mode: 3 | 4 = 4, random?: () => number) {
  const storage = new MemoryStorage();
  const clock = new FakeClock();
  const { hooks, ended } = makeHooks(random);
  const core = new RoomCore(storage, clock, hooks);
  core.init('room-1', mode, 'u0');
  const conns = Array.from({ length: mode }, (_, i) => new FakeConn(`u${i}`));
  conns.forEach((c) => core.connect(c, member(c.userId)));
  return { storage, clock, hooks, ended, core, conns };
}

function started(mode: 3 | 4 = 4, random?: () => number) {
  const x = setup(mode, random);
  send(x.core, x.conns[0]!, { type: 'start' });
  return x;
}

/** 자리 → 연결 */
const bySeat = (x: ReturnType<typeof setup>) => {
  const seats = x.storage.meta!.seats!;
  return seats.map((u) => x.conns.find((c) => c.userId === u)!);
};

describe('대기실', () => {
  it('인원이 차기 전까지 참가, 초과 인원은 거부', () => {
    const x = setup(4);
    expect(x.conns[0]!.last('lobby')!.members.map((m) => m.userId)).toEqual(['u0', 'u1', 'u2', 'u3']);
    const extra = new FakeConn('u9');
    x.core.connect(extra, member('u9'));
    expect(extra.last('error')!.code).toBe('room_full');
    expect(extra.closed).not.toBeNull();
  });

  it('방장만, 인원이 찼을 때만 시작', () => {
    const x = setup(4);
    send(x.core, x.conns[1]!, { type: 'start' });
    expect(x.conns[1]!.last('error')!.code).toBe('not_host');
    expect(x.core.status).toBe('lobby');
  });

  it('방을 만든 사람보다 다른 사람이 먼저 들어와도 방장은 만든 사람', () => {
    const storage = new MemoryStorage();
    const core = new RoomCore(storage, new FakeClock(), makeHooks().hooks);
    core.init('room-x', 4, 'u0');
    const conns = ['u3', 'u2', 'u1', 'u0'].map((u) => new FakeConn(u)); // 역순 접속
    conns.forEach((c) => core.connect(c, member(c.userId)));
    expect(conns[0]!.last('lobby')!.hostUserId).toBe('u0');
    send(core, conns[0]!, { type: 'start' });
    expect(conns[0]!.last('error')!.code).toBe('not_host');
    send(core, conns[3]!, { type: 'start' });
    expect(core.status).toBe('playing');
  });

  it('방장이 나가 대기실이 비면, 다음에 들어온 사람이 방장', () => {
    const storage = new MemoryStorage();
    const core = new RoomCore(storage, new FakeClock(), makeHooks().hooks);
    core.init('room-y', 3, 'u0');
    const host = new FakeConn('u0');
    core.connect(host, member('u0'));
    core.disconnect(host);
    const next = new FakeConn('u5');
    core.connect(next, member('u5'));
    expect(next.last('lobby')!.hostUserId).toBe('u5');
  });

  it('대기실에서 방장이 나가면 다음 참가자가 방장', () => {
    const x = setup(4);
    x.core.disconnect(x.conns[0]!);
    const lobby = x.conns[1]!.last('lobby')!;
    expect(lobby.hostUserId).toBe('u1');
    expect(lobby.members.map((m) => m.userId)).toEqual(['u1', 'u2', 'u3']);
  });

  it('잘못된 메시지·버전·비참가자 거부', () => {
    const x = setup(4);
    x.core.message(x.conns[0]!, 'garbage');
    expect(x.conns[0]!.last('error')!.code).toBe('bad_message');
    x.core.message(x.conns[0]!, JSON.stringify({ v: 999, type: 'hello' }));
    expect(x.conns[0]!.last('error')!.code).toBe('version');
  });
});

describe('게임 진행', () => {
  it('시작하면 자리별로 자기 손패만 담긴 시점을 받음', () => {
    const x = started(4);
    expect(x.core.status).toBe('playing');
    const seats = bySeat(x);
    seats.forEach((c, seat) => {
      const u = c.last('update')!;
      expect(u.view.seat).toBe(seat);
      expect(u.view.self.hand).toHaveLength(seat === 0 ? 14 : 13);
      expect(u.roster.map((r) => r.userId)).toEqual(x.storage.meta!.seats);
      const text = JSON.stringify(u);
      expect(text).not.toContain('test-seed');
      expect(text).not.toContain('"wall"');
      expect(u.view.players[(seat + 1) % 4]).not.toHaveProperty('hand');
    });
    // 친은 자기 마감 시각을 받음 (기본 20초)
    expect(seats[0]!.last('update')!.myDeadline).toBe(x.clock.now() + 20000);
    expect(seats[1]!.last('update')!.myDeadline).toBeNull();
  });

  it('차례가 아닌 사람의 행동은 거부, 차례인 사람의 타패는 반영', () => {
    const x = started(4);
    const seats = bySeat(x);
    const dealerView = seats[0]!.last('update')!.view;
    send(x.core, seats[1]!, { type: 'action', reqId: 7, action: { type: 'discard', seat: 1, tile: dealerView.self.hand[0] } });
    expect(seats[1]!.last('error')).toMatchObject({ code: 'illegal_action', reqId: 7 });
    const tile = dealerView.self.drawn!;
    send(x.core, seats[0]!, { type: 'action', reqId: 1, action: { type: 'discard', seat: 0, tile } });
    const u = seats[2]!.last('update')!;
    expect(u.events.some((e) => e.type === 'discard' && e.tile === tile)).toBe(true);
  });

  it('자리 값을 속여도 접속자 자리로 처리', () => {
    const x = started(4);
    const seats = bySeat(x);
    const hand = seats[0]!.last('update')!.view.self.hand;
    // 자리 1 사람이 seat: 0 으로 위장해도 자리 1의 행동으로 취급 → 거부
    send(x.core, seats[1]!, { type: 'action', reqId: 2, action: { type: 'discard', seat: 0, tile: hand[0] } });
    expect(seats[1]!.last('error')!.code).toBe('illegal_action');
    expect(x.storage.actions).toHaveLength(0);
  });
});

describe('제한 시간', () => {
  it('20초 초과 시 자동 쯔모기리 + 그 국 동안 5초', () => {
    const x = started(4);
    const seats = bySeat(x);
    x.clock.advance(20000);
    expect(x.storage.actions[0]).toEqual({ type: 'timeout', seat: 0 });
    const u = seats[0]!.last('update')!;
    expect(u.view.players[0]!.timeLimitMs).toBe(5000);
    expect(u.events[0]).toEqual({ type: 'timeout', seat: 0 });
  });

  it('국 결과 화면은 모두 확인하면 바로, 아니면 15초 뒤 다음 국', () => {
    const x = started(3);
    // 타이머만으로 첫 국이 끝날 때까지 진행
    while (x.core.gameState!.phase !== 'roundEnd') x.clock.runNext();
    const seats = bySeat(x);
    expect(seats[0]!.last('update')!.nextRoundAt).toBe(x.clock.now() + ROUND_RESULT_MS);
    send(x.core, seats[0]!, { type: 'ready' });
    send(x.core, seats[1]!, { type: 'ready' });
    expect(x.core.gameState!.phase).toBe('roundEnd');
    send(x.core, seats[2]!, { type: 'ready' });
    expect(x.core.gameState!.phase).toBe('turn');
  });
});

describe('접속 끊김 / 재접속', () => {
  it('차례인 사람이 끊기면 바로 자동 쯔모기리, 재접속하면 최신 시점', () => {
    const x = started(4);
    const seats = bySeat(x);
    x.core.disconnect(seats[0]!);
    expect(x.storage.actions.slice(0, 2)).toEqual([
      { type: 'setConnected', seat: 0, connected: false },
      expect.objectContaining({ type: 'discard', seat: 0 }),
    ]);
    expect(x.core.gameState!.players[0]!.discards).toHaveLength(1); // (울기 창이 열렸을 수 있어 차례 대신 타패로 확인)
    const back = new FakeConn(seats[0]!.userId);
    x.core.connect(back, member(back.userId));
    expect(x.core.gameState!.players[0]!.connected).toBe(true);
    expect(back.last('update')!.view.seat).toBe(0);
  });

  it('게임 중 비참가자는 입장 불가', () => {
    const x = started(4);
    const stranger = new FakeConn('zz');
    x.core.connect(stranger, member('zz'));
    expect(stranger.last('error')!.code).toBe('room_started');
  });
});

describe('저장·복구', () => {
  it('시드 + 행동 기록만으로 같은 상태 복구', () => {
    const x = started(4);
    for (let i = 0; i < 30; i++) x.clock.runNext();
    const before = x.core.gameState!;
    const restored = new RoomCore(x.storage, new FakeClock(), makeHooks().hooks);
    const after = restored.gameState!;
    // 재시작 직후엔 아무도 접속해 있지 않아 끊김 처리(+자동 진행)가 더해지므로, 그 전까지 같은지 확인
    const replayed = x.storage.actions.length;
    expect(replayed).toBeGreaterThan(30);
    expect(after.players.map((p) => p.score)).toEqual(before.players.map((p) => p.score));
    expect(after.roundCounter).toBe(before.roundCounter);
    expect(after.players.every((p) => !p.connected)).toBe(true);
  });
});

describe('위장 지연', () => {
  it('지연 중에는 결과를 보내지 않고 행동도 받지 않음', () => {
    // random=0 → 항상 5% 안 → 창이 안 열린 타패마다 2초 지연.
    // 친 손패 중 버려도 아무도 울기·론을 못 하는 패를 찾아 그 패로 검증한다
    const hand = started(4, () => 0).core.gameState!.players[0]!.hand;
    const quiet = hand.find((tile) => {
      const y = started(4, () => 0);
      send(y.core, bySeat(y)[0]!, { type: 'action', reqId: 0, action: { type: 'discard', seat: 0, tile } });
      return y.core.gameState!.phase === 'turn';
    });
    expect(quiet).toBeDefined();

    const x = started(4, () => 0);
    const seats = bySeat(x);
    seats.forEach((c) => c.clear());
    send(x.core, seats[0]!, { type: 'action', reqId: 1, action: { type: 'discard', seat: 0, tile: quiet! } });
    expect(seats[1]!.messages.filter((m) => m.type === 'update')).toHaveLength(0);
    send(x.core, seats[1]!, { type: 'action', reqId: 2, action: { type: 'pass', seat: 1 } });
    expect(seats[1]!.last('error')!.code).toBe('not_ready');
    x.clock.advance(1999);
    expect(seats[1]!.messages.filter((m) => m.type === 'update')).toHaveLength(0);
    x.clock.advance(1);
    expect(seats[1]!.last('update')!.view.turn).toBe(1);
  });

  it('지연에 걸리지 않으면(난수 ≥ 5%) 바로 전송', () => {
    const x = started(4, () => 0.5);
    const seats = bySeat(x);
    seats.forEach((c) => c.clear());
    const tile = x.core.gameState!.players[0]!.drawn!;
    send(x.core, seats[0]!, { type: 'action', reqId: 1, action: { type: 'discard', seat: 0, tile } });
    expect(seats[1]!.messages.some((m) => m.type === 'update')).toBe(true);
  });
});

describe('반장전 전체', () => {
  it('아무도 행동하지 않아도 타이머로 끝까지 진행되고 전적이 집계됨', () => {
    const x = started(3);
    let guard = 0;
    while (x.core.status === 'playing') {
      expect(x.clock.runNext()).toBe(true);
      expect(++guard).toBeLessThan(20000);
    }
    expect(x.core.status).toBe('finished');
    expect(x.ended).toHaveLength(1);
    const rec = x.ended[0]!;
    expect(rec.standings.reduce((a, s) => a + s.score, 0)).toBe(105000);
    expect(rec.rounds.length).toBeGreaterThan(0);
    const stats = computeGameStats(rec);
    expect(stats.map((p) => p.rank).sort()).toEqual([1, 2, 3]);
    expect(stats.filter((p) => p.first)).toHaveLength(1);
    stats.forEach((p) => expect(p.rounds).toBe(rec.rounds.length));
    for (const c of x.conns) expect(c.last('gameOver')!.standings).toEqual(rec.standings);
  });
});

describe('전적 집계', () => {
  it('더블 론은 화료자 각각, 방총은 국 기준 1회', () => {
    const win = (seat: number, from: number | null, yaku: string[]) => ({
      seat, from, winTile: 0, hand: [], melds: [],
      score: { yaku: yaku.map((id) => ({ id, name: id, han: 1, yakuman: 0 })), limit: 'none' },
    });
    const stats = computeGameStats({
      gameId: 'g', roomId: 'r', mode: 4, startedAt: 0, endedAt: 1, seats: ['a', 'b', 'c', 'd'],
      standings: [{ seat: 1, score: 40000, rank: 1 }, { seat: 2, score: 30000, rank: 2 }, { seat: 3, score: 20000, rank: 3 }, { seat: 0, score: 10000, rank: 4 }],
      rounds: [
        { wins: [win(1, 0, ['riichi', 'pinfu']), win(2, 0, ['tanyao'])] },
        { wins: [win(1, null, ['riichi'])] },
        { wins: [] },
      ] as never,
    });
    const [a, b, c] = stats;
    expect(a).toMatchObject({ rounds: 3, wins: 0, dealIns: 1, rank: 4, first: false });
    expect(b).toMatchObject({ wins: 2, dealIns: 0, first: true, yaku: { riichi: 2, pinfu: 1 } });
    expect(c).toMatchObject({ wins: 1, yaku: { tanyao: 1 } });
  });
});

// 타입 확인용
export type _U = UpdateMessage;
