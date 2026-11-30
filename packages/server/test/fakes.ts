import type { Action } from '@riichi/engine';
import type { ServerMessage } from '@riichi/protocol';
import type { Connection, Member, RoomClock, RoomHooks, RoomMeta, RoomStorage, TimerHandle } from '../src/room/core.js';
import type { GameRecord } from '../src/room/stats.js';

export class MemoryStorage implements RoomStorage {
  meta: RoomMeta | null = null;
  actions: Action[] = [];
  loadMeta() { return this.meta ? structuredClone(this.meta) : null; }
  saveMeta(m: RoomMeta) { this.meta = structuredClone(m); }
  appendAction(seq: number, action: Action) {
    if (seq !== this.actions.length) throw new Error(`행동 순번 불일치 ${seq} != ${this.actions.length}`);
    this.actions.push(structuredClone(action));
  }
  loadActions() { return structuredClone(this.actions); }
}

interface FakeTimer { at: number; cb: () => void; cancelled: boolean; id: number }

export class FakeClock implements RoomClock {
  t = 1_000_000;
  private timers: FakeTimer[] = [];
  private nextId = 0;
  now() { return this.t; }
  setTimer(ms: number, cb: () => void): TimerHandle {
    const timer = { at: this.t + ms, cb, cancelled: false, id: this.nextId++ };
    this.timers.push(timer);
    return { cancel: () => { timer.cancelled = true; } };
  }
  /** 다음 타이머 시각 (없으면 null) */
  nextAt(): number | null {
    const live = this.timers.filter((x) => !x.cancelled);
    return live.length ? Math.min(...live.map((x) => x.at)) : null;
  }
  advance(ms: number) {
    const target = this.t + ms;
    for (;;) {
      const due = this.timers.filter((x) => !x.cancelled && x.at <= target).sort((a, b) => a.at - b.at || a.id - b.id)[0];
      if (!due) break;
      due.cancelled = true;
      this.t = due.at;
      due.cb();
    }
    this.t = target;
    this.timers = this.timers.filter((x) => !x.cancelled);
  }
  /** 다음 타이머까지 진행. 타이머가 없으면 false */
  runNext(): boolean {
    const at = this.nextAt();
    if (at === null) return false;
    this.advance(at - this.t);
    return true;
  }
}

export class FakeConn implements Connection {
  messages: ServerMessage[] = [];
  closed: { code?: number; reason?: string } | null = null;
  constructor(readonly userId: string) {}
  send(msg: ServerMessage) { this.messages.push(structuredClone(msg)); }
  close(code?: number, reason?: string) { this.closed = { ...(code !== undefined ? { code } : {}), ...(reason !== undefined ? { reason } : {}) }; }
  last<T extends ServerMessage['type']>(type: T): Extract<ServerMessage, { type: T }> | undefined {
    return [...this.messages].reverse().find((m) => m.type === type) as Extract<ServerMessage, { type: T }> | undefined;
  }
  clear() { this.messages = []; }
}

export function makeHooks(random: () => number = () => 0.5) {
  const ended: GameRecord[] = [];
  let n = 0;
  const hooks: RoomHooks = {
    random,
    newSeed: () => 'test-seed',
    newId: () => `id-${n++}`,
    onGameEnd: (r) => ended.push(r),
  };
  return { hooks, ended };
}

export const member = (userId: string): Member => ({ userId, nickname: `닉${userId}`, avatarUrl: null });
