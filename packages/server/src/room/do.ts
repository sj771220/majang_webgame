import { DurableObject } from 'cloudflare:workers';
import type { Action } from '@riichi/engine';
import { type ServerMessage, voiceIdSchema } from '@riichi/protocol';
import { randomHex, secureRandom } from '../crypto.js';
import { recordGame } from '../db.js';
import type { Env } from '../env.js';
import { type Connection, type Member, type RoomMeta, type RoomStorage, ROOM_RETENTION_MS, RoomCore } from './core.js';
import type { GameRecord } from './stats.js';

const RECORD_RETRY_MS = 60_000;

/**
 * 방 1개 = Durable Object 1개 (docs/server-spec.md 2·6·8장).
 * 로직은 RoomCore에 있고, 여기서는 내장 SQLite 저장소·타이머·WebSocket을 연결한다.
 *
 * 알람 하나로 두 가지를 처리한다:
 *   - 전적 기록 재시도 (실패하면 1분 뒤)
 *   - 방 삭제: 끝난 방은 종료 7일 뒤, 시작하지 않은 대기실은 생성 7일 뒤 (스펙 5장).
 *     D1 rooms 행(초대 링크)을 지우고 객체 저장소를 비운다. 전적(games 등)은 남는다.
 *
 * 내장 SQLite:
 *   meta    (key TEXT PRIMARY KEY, value TEXT)
 *   actions (seq INTEGER PRIMARY KEY, action TEXT, at INTEGER)
 */
export class RoomDO extends DurableObject<Env> {
  private readonly core: RoomCore;
  /** 삭제된 뒤 같은 객체로 들어온 요청은 받지 않는다 */
  private deleted = false;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    const sql = ctx.storage.sql;
    sql.exec('CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
    sql.exec('CREATE TABLE IF NOT EXISTS actions (seq INTEGER PRIMARY KEY, action TEXT NOT NULL, at INTEGER NOT NULL)');

    const storage: RoomStorage = {
      loadMeta: () => {
        const row = sql.exec<{ value: string }>("SELECT value FROM meta WHERE key = 'room'").toArray()[0];
        return row ? (JSON.parse(row.value) as RoomMeta) : null;
      },
      saveMeta: (meta) => {
        sql.exec("INSERT INTO meta (key, value) VALUES ('room', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", JSON.stringify(meta));
      },
      appendAction: (seq, action, at) => {
        sql.exec('INSERT INTO actions (seq, action, at) VALUES (?, ?, ?)', seq, JSON.stringify(action), at);
      },
      loadActions: () =>
        sql.exec<{ action: string }>('SELECT action FROM actions ORDER BY seq').toArray().map((r) => JSON.parse(r.action) as Action),
    };

    this.core = new RoomCore(
      storage,
      {
        now: () => Date.now(),
        setTimer: (ms, cb) => {
          const id = setTimeout(cb, ms);
          return { cancel: () => clearTimeout(id) };
        },
      },
      {
        random: secureRandom,
        newSeed: () => randomHex(16), // 128비트
        newId: () => crypto.randomUUID(),
        onStatusChange: (meta) => {
          if (meta.status === 'playing') {
            ctx.waitUntil(env.DB.prepare("UPDATE rooms SET status = 'playing' WHERE id = ?").bind(meta.roomId).run());
          }
          // 끝나면 삭제 시각으로 알람 (기록 재시도 알람이 더 이르면 그쪽이 먼저 울리고 다시 잡는다)
          if (meta.status === 'finished') ctx.waitUntil(this.scheduleAlarm());
        },
        onGameEnd: (record) => {
          // 먼저 객체 저장소에 남겨 두고 기록 시도. 실패하면 알람으로 성공할 때까지 재시도 (recordGame은 여러 번 실행해도 안전)
          sql.exec("INSERT INTO meta (key, value) VALUES ('pending_record', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", JSON.stringify(record));
          ctx.waitUntil(this.flushPendingRecord());
        },
      },
    );
    // 이전에 기록하지 못한 결과가 남아 있으면 다시 시도
    if (this.pendingRecord()) ctx.waitUntil(this.flushPendingRecord());
    // 알람 기능 이전에 만든 방도 삭제 알람을 갖도록
    else if (this.core.initialized) ctx.waitUntil(this.ensureAlarm());
  }

  private get retentionMs(): number {
    const v = Number(this.env.ROOM_RETENTION_MS);
    return Number.isFinite(v) && v > 0 ? v : ROOM_RETENTION_MS;
  }

  /** 다음 알람: 기록 재시도가 남았으면 1분 뒤, 아니면 삭제 시각 (진행 중이면 없음) */
  private async scheduleAlarm(): Promise<void> {
    const expires = this.core.expiresAt(this.retentionMs);
    const next = this.pendingRecord() ? Date.now() + RECORD_RETRY_MS : expires;
    if (next === null) await this.ctx.storage.deleteAlarm();
    else await this.ctx.storage.setAlarm(next);
  }

  private async ensureAlarm(): Promise<void> {
    if ((await this.ctx.storage.getAlarm()) === null) await this.scheduleAlarm();
  }

  private async deleteRoom(): Promise<void> {
    const roomId = this.core.roomId;
    // 초대 링크부터 지운다. 실패하면 예외 → 알람이 자동으로 다시 실행된다
    if (roomId) await this.env.DB.prepare('DELETE FROM rooms WHERE id = ?').bind(roomId).run();
    this.deleted = true;
    this.core.shutdown();
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }

  private pendingRecord(): GameRecord | null {
    const row = this.ctx.storage.sql.exec<{ value: string }>("SELECT value FROM meta WHERE key = 'pending_record'").toArray()[0];
    return row ? (JSON.parse(row.value) as GameRecord) : null;
  }

  private async flushPendingRecord(): Promise<void> {
    const record = this.pendingRecord();
    if (!record) return;
    try {
      await recordGame(this.env.DB, record);
      this.ctx.storage.sql.exec("DELETE FROM meta WHERE key = 'pending_record'");
    } catch (e) {
      console.error('전적 기록 실패, 1분 뒤 재시도', e);
    }
    await this.scheduleAlarm();
  }

  /** 전적 기록 재시도 / 보관 기간이 지난 방 삭제 */
  override async alarm(): Promise<void> {
    if (this.deleted) return;
    await this.flushPendingRecord();
    // 전적을 다 기록한 뒤에만 지운다
    const expires = this.core.expiresAt(this.retentionMs);
    if (!this.pendingRecord() && expires !== null && expires <= Date.now()) await this.deleteRoom();
  }

  /** Worker → DO 내부 요청: /init (방 생성), /ws (WebSocket 연결, 인증된 사용자 정보는 헤더로) */
  override async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    if (this.deleted) return new Response('room deleted', { status: 410 });
    if (url.pathname === '/init' && req.method === 'POST') {
      const body = (await req.json()) as { roomId: string; mode: 3 | 4; hostUserId: string };
      this.core.init(body.roomId, body.mode, body.hostUserId);
      await this.scheduleAlarm();
      return new Response('ok');
    }
    if (url.pathname === '/ws') {
      if (req.headers.get('upgrade') !== 'websocket') return new Response('WebSocket 필요', { status: 426 });
      const user: Member = {
        userId: req.headers.get('x-user-id')!,
        nickname: decodeURIComponent(req.headers.get('x-user-nickname') ?? ''),
        avatarUrl: req.headers.get('x-user-avatar') || null,
      };
      const voice = voiceIdSchema.safeParse(req.headers.get('x-user-voice'));
      if (voice.success) user.voice = voice.data;
      const pair = new WebSocketPair();
      const [client, server] = [pair[0], pair[1]];
      server.accept();
      const conn: Connection = {
        userId: user.userId,
        send: (msg: ServerMessage) => {
          try { server.send(JSON.stringify(msg)); } catch { /* 이미 닫힘 */ }
        },
        close: (code, reason) => {
          try { server.close(code, reason); } catch { /* 이미 닫힘 */ }
        },
      };
      server.addEventListener('message', (e) => {
        if (typeof e.data === 'string') this.core.message(conn, e.data);
      });
      const onClose = () => this.core.disconnect(conn);
      server.addEventListener('close', onClose);
      server.addEventListener('error', onClose);
      this.core.connect(conn, user);
      return new Response(null, { status: 101, webSocket: client });
    }
    return new Response('not found', { status: 404 });
  }
}
