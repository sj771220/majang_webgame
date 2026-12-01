import { describe, expect, it } from 'vitest';
import { PROTOCOL_VERSION, type UpdateMessage } from '@riichi/protocol';
import { RESTORE_GRACE_MS, ROOM_RETENTION_MS, RoomCore, ROUND_RESULT_MS } from '../src/room/core.js';
import { stackWall } from '../../engine/test/helpers.js';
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

  it('방장이 들어오지 않은 채 자리가 다 차면 먼저 들어온 사람이 방장 (시작 불가 상태 방지)', () => {
    const storage = new MemoryStorage();
    const core = new RoomCore(storage, new FakeClock(), makeHooks().hooks);
    core.init('room-z', 3, 'creator');
    const conns = ['a', 'b', 'c'].map((u) => new FakeConn(u));
    conns.forEach((c) => core.connect(c, member(c.userId)));
    expect(conns[2]!.last('lobby')!.hostUserId).toBe('a');
    send(core, conns[0]!, { type: 'start' });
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
    expect(u.events[0]).toEqual({ type: 'timeout', seat: 0, inCall: false });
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
    const before = structuredClone(x.core.gameState!);
    const actionsBefore = x.storage.actions.length;
    const restored = new RoomCore(x.storage, new FakeClock(), makeHooks().hooks);
    const after = restored.gameState!;
    expect(actionsBefore).toBeGreaterThan(30);
    // 재시작 직후에는 끊김 처리·자동 진행을 하지 않으므로 상태가 완전히 같다
    expect(JSON.stringify(after)).toBe(JSON.stringify(before));
    expect(x.storage.actions.length).toBe(actionsBefore);
  });

  it('재시작 후 15초 유예: 그 안에 다시 들어온 사람은 그대로, 안 들어온 사람만 끊김 처리', () => {
    const x = started(4);
    for (let i = 0; i < 5; i++) x.clock.runNext();
    const clock = new FakeClock();
    const restored = new RoomCore(x.storage, clock, makeHooks().hooks);
    const seats = x.storage.meta!.seats!;
    const back = new FakeConn(seats[0]!);
    restored.connect(back, member(back.userId));
    expect(back.last('update')!.view.seat).toBe(0);
    clock.advance(RESTORE_GRACE_MS - 1);
    expect(restored.gameState!.players.every((p) => p.connected)).toBe(true); // 유예 중에는 아무도 끊김 처리 안 됨
    clock.advance(1);
    expect(restored.gameState!.players.map((p) => p.connected)).toEqual([true, false, false, false]);
  });
});

describe('위장 지연', () => {
  it('지연 중에는 진짜 창처럼 "타패까지만" 보이고, 다음 쯔모는 지연 후 / 행동 거부 / hello에도 미리보기만', () => {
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
    // 첫 업데이트: 타패만 반영, 모두 'waiting'(친이 행동 중처럼), 다음 쯔모 이벤트 없음
    for (const c of seats) {
      const ups = c.messages.filter((m) => m.type === 'update');
      expect(ups).toHaveLength(1);
      const u = ups[0] as UpdateMessage;
      expect(u.view.phase).toBe('waiting');
      expect(u.view.turn).toBe(0);
      expect(u.events.map((e) => e.type)).toEqual(['discard']);
      expect(u.myDeadline).toBeNull();
    }
    expect(seats[1]!.last('update')!.view.self.hand).toHaveLength(13); // 아직 쯔모 전
    // 지연 중 행동은 거부, hello에는 미리보기
    send(x.core, seats[1]!, { type: 'action', reqId: 2, action: { type: 'pass', seat: 1 } });
    expect(seats[1]!.last('error')!.code).toBe('not_ready');
    send(x.core, seats[1]!, { type: 'hello' });
    expect(seats[1]!.last('update')!.view.phase).toBe('waiting');
    expect(seats[1]!.last('update')!.view.self.hand).toHaveLength(13);
    x.clock.advance(1999);
    expect(seats[1]!.last('update')!.view.phase).toBe('waiting');
    x.clock.advance(1);
    // 지연 후: 다음 쯔모
    const after = seats[1]!.last('update')!;
    expect(after.view.turn).toBe(1);
    expect(after.view.self.hand).toHaveLength(14);
    expect(after.events.some((e) => e.type === 'draw')).toBe(true);
    expect(after.events.some((e) => e.type === 'discard')).toBe(false); // 타패는 이미 보냄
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

describe('선언 창 정보 보호', () => {
  // 친(자리 0)이 5s를 버리면 자리 1(론·치)과 자리 2(퐁) 두 명에게 선택지가 생기는 배치
  const wall = stackWall(4, {
    hands: ['1119m19p19s1234z5s', '234567m234p67s88s', '2233m4466p2s3s55s7z', '5577m3377p4477s7z'],
    draws: '6z',
  });

  function windowSetup() {
    const storage = new MemoryStorage();
    const clock = new FakeClock();
    const { hooks } = makeHooks(() => 0.99); // 위장 지연 없음
    hooks.testWall = () => wall;
    const core = new RoomCore(storage, clock, hooks);
    core.init('room-w', 4, 'u0');
    const conns = ['u0', 'u1', 'u2', 'u3'].map((u) => new FakeConn(u));
    conns.forEach((c) => core.connect(c, member(c.userId)));
    send(core, conns[0]!, { type: 'start' });
    const seats = storage.meta!.seats!.map((u) => conns.find((c) => c.userId === u)!);
    const tile5s = core.gameState!.players[0]!.hand.find((id) => Math.floor(id / 4) === 22)!;
    send(core, seats[0]!, { type: 'action', reqId: 1, action: { type: 'discard', seat: 0, tile: tile5s } });
    return { core, clock, seats, storage };
  }

  it('한 명이 패스해도 창에 남은 사람에게는 아무것도 가지 않고 마감 시각도 그대로', () => {
    const { core, clock, seats } = windowSetup();
    expect(core.gameState!.phase).toBe('call');
    const d1 = seats[1]!.last('update')!.myDeadline;
    const d2 = seats[2]!.last('update')!.myDeadline;
    expect(d1).not.toBeNull();
    expect(d2).not.toBeNull();
    clock.advance(5000);
    seats.forEach((c) => c.clear());
    send(core, seats[2]!, { type: 'action', reqId: 2, action: { type: 'pass', seat: 2 } });
    expect(seats[2]!.messages.filter((m) => m.type === 'update')).toHaveLength(1); // 패스한 본인만
    for (const i of [0, 1, 3]) expect(seats[i]!.messages).toHaveLength(0);
    // 남은 사람 마감은 늘지 않음: 원래 마감에 시간 초과
    clock.advance(d1! - clock.now() - 1);
    expect(core.gameState!.phase).toBe('call');
    clock.advance(1);
    expect(core.gameState!.phase).not.toBe('call');
  });

  it('선언 창 시간 초과는 본인에게만 알려지고 남의 제한 시간은 보이지 않음', () => {
    const { core, clock, seats } = windowSetup();
    send(core, seats[2]!, { type: 'action', reqId: 2, action: { type: 'pass', seat: 2 } });
    seats.forEach((c) => c.clear());
    clock.advance(20000); // 자리 1 시간 초과 → 창 닫힘
    const mine = seats[1]!.last('update')!;
    expect(mine.events.some((e) => e.type === 'timeout')).toBe(true);
    for (const i of [0, 2, 3]) {
      const u = seats[i]!.last('update')!;
      expect(u.events.some((e) => e.type === 'timeout')).toBe(false);
      expect(u.view.players[1]!.timeLimitMs).toBeNull();
    }
    expect(mine.view.players[1]!.timeLimitMs).toBe(5000);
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

describe('무작위 방 시험 (행동·끊김·재접속·타이머 혼합)', () => {
  // 판 수는 ROOM_FUZZ_GAMES 로 늘릴 수 있다 (기본 6판)
  const GAMES = Number(process.env.ROOM_FUZZ_GAMES ?? 6);

  it('끝까지 진행, 점수 보존, 전적 1회 기록, 행동 기록만으로 같은 결과 복원', () => {
    for (let g = 0; g < GAMES; g++) {
      const mode = (g % 2 === 0 ? 4 : 3) as 3 | 4;
      let seed = g * 7919 + 1;
      const rand = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296);
      const x = started(mode, rand);
      const online = new Map(x.conns.map((c) => [c.userId, c] as const));
      let steps = 0;
      while (x.core.status === 'playing') {
        expect(++steps).toBeLessThan(50000);
        const s = x.core.gameState!;
        const r = rand();
        const seats = x.storage.meta!.seats!;
        if (r < 0.03) {
          // 무작위로 한 명 끊기 / 다시 붙기
          const u = seats[Math.floor(rand() * seats.length)]!;
          const c = online.get(u);
          if (c) { x.core.disconnect(c); online.delete(u); }
          else { const nc = new FakeConn(u); online.set(u, nc); x.core.connect(nc, member(u)); }
        } else if (r < 0.75 && s.phase !== 'roundEnd') {
          // 행동할 수 있는 접속자 중 한 명이 가능한 행동 중 하나를 보냄 (가끔 일부러 잘못된 행동)
          const actors = seats.map((u, seat) => ({ u, seat })).filter(({ u }) => online.has(u));
          const a = actors[Math.floor(rand() * Math.max(1, actors.length))];
          if (a) {
            const view = online.get(a.u)!.last('update')?.view;
            const legal = view?.legal ?? [];
            const bogus = rand() < 0.05;
            const action = bogus ? { type: 'tsumo', seat: a.seat } : legal[Math.floor(rand() * legal.length)];
            if (action) send(x.core, online.get(a.u)!, { type: 'action', reqId: steps, action });
          }
        } else if (s.phase === 'roundEnd' && rand() < 0.5) {
          for (const c of online.values()) send(x.core, c, { type: 'ready' });
        } else {
          x.clock.runNext();
        }
      }
      expect(x.core.status).toBe('finished');
      expect(x.ended).toHaveLength(1);
      const rec = x.ended[0]!;
      expect(rec.standings.reduce((a, s) => a + s.score, 0)).toBe(mode === 4 ? 100000 : 105000);
      // 종료 후 들어온 메시지는 무시/거부되고 기록은 늘지 않음
      const before = x.storage.actions.length;
      for (const c of online.values()) send(x.core, c, { type: 'action', reqId: 1, action: { type: 'pass', seat: 0 } });
      x.clock.advance(60_000);
      expect(x.storage.actions.length).toBe(before);
      expect(x.ended).toHaveLength(1);
      // 저장된 시드 + 행동 기록만으로 복원하면 같은 최종 순위
      const restored = new RoomCore(x.storage, new FakeClock(), makeHooks().hooks);
      expect(restored.gameState!.standings).toEqual(rec.standings);
    }
  }, 120000);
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

describe('방 보관 기간', () => {
  it('대기실은 생성 7일 뒤, 진행 중은 없음, 끝난 방은 종료 7일 뒤', () => {
    const storage = new MemoryStorage();
    const clock = new FakeClock();
    const core = new RoomCore(storage, clock, makeHooks().hooks);
    expect(core.expiresAt()).toBeNull(); // 아직 없는 방
    const created = clock.now();
    core.init('room-e', 3, 'u0');
    expect(core.expiresAt()).toBe(created + ROOM_RETENTION_MS);
    expect(core.expiresAt(5000)).toBe(created + 5000);

    const conns = ['u0', 'u1', 'u2'].map((u) => new FakeConn(u));
    conns.forEach((c) => core.connect(c, member(c.userId)));
    clock.advance(60_000);
    send(core, conns[0]!, { type: 'start' });
    expect(core.expiresAt()).toBeNull();

    let guard = 0;
    while (core.status === 'playing') {
      clock.runNext();
      expect(++guard).toBeLessThan(20000);
    }
    expect(core.expiresAt()).toBe(storage.meta!.endedAt! + ROOM_RETENTION_MS);
    // 재시작(복구) 후에도 같은 값
    const again = new RoomCore(storage, clock, makeHooks().hooks);
    expect(again.expiresAt()).toBe(storage.meta!.endedAt! + ROOM_RETENTION_MS);
  });

  it('생성 시각이 없는 예전 대기실은 지금부터 계산', () => {
    const storage = new MemoryStorage();
    const clock = new FakeClock();
    storage.meta = { roomId: 'old', mode: 4, hostUserId: 'u0', status: 'lobby', members: [], seats: null, seed: null, gameId: null, startedAt: null, endedAt: null };
    const core = new RoomCore(storage, clock, makeHooks().hooks);
    expect(core.expiresAt(1000, 42)).toBe(1042);
  });

  it('삭제(shutdown)하면 모든 접속을 room_closed로 끊고 이후 요청은 없는 방으로 거부', () => {
    const x = setup(3);
    x.core.shutdown();
    for (const c of x.conns) {
      expect(c.last('error')!.code).toBe('room_closed');
      expect(c.closed).toEqual({ code: 4000, reason: 'room_closed' });
    }
    const late = new FakeConn('u9');
    x.core.connect(late, member('u9'));
    expect(late.last('error')!.code).toBe('not_member');
    expect(x.core.expiresAt()).toBeNull();
    x.core.disconnect(x.conns[0]!); // 끊김 이벤트가 뒤늦게 와도 오류 없음
  });
});

describe('발성 보이스', () => {
  it('접속 시 계정 보이스, 없으면 기본값. 게임 중 바꾸면 다른 사람에게도 바로 반영', () => {
    const storage = new MemoryStorage();
    const clock = new FakeClock();
    const core = new RoomCore(storage, clock, makeHooks().hooks);
    core.init('room-v', 3, 'u0');
    const conns = ['u0', 'u1', 'u2'].map((u) => new FakeConn(u));
    core.connect(conns[0]!, { ...member('u0'), voice: 'milk' });
    core.connect(conns[1]!, member('u1'));
    core.connect(conns[2]!, { ...member('u2'), voice: 'boy' });
    const lobby = conns[1]!.last('lobby')!;
    expect(Object.fromEntries(lobby.members.map((m) => [m.userId, m.voice]))).toEqual({ u0: 'milk', u1: 'girl', u2: 'boy' });

    send(core, conns[0]!, { type: 'start' });
    conns.forEach((c) => c.clear());
    send(core, conns[1]!, { type: 'voice', voice: 'sister' });
    for (const c of conns) expect(c.last('update')!.roster.find((r) => r.userId === 'u1')!.voice).toBe('sister');
    expect(storage.meta!.members.find((m) => m.userId === 'u1')!.voice).toBe('sister');

    // 재접속해도 유지 (접속 정보에 보이스가 없으면 저장된 값 그대로)
    core.disconnect(conns[1]!);
    const back = new FakeConn('u1');
    core.connect(back, member('u1'));
    expect(back.last('update')!.roster.find((r) => r.userId === 'u1')!.voice).toBe('sister');
  });

  it('정해진 보이스가 아니면 거부', () => {
    const x = setup(3);
    send(x.core, x.conns[0]!, { type: 'voice', voice: 'robot' });
    expect(x.conns[0]!.last('error')!.code).toBe('bad_message');
  });
});
