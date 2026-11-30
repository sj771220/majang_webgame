import { DurableObject } from 'cloudflare:workers';
import type { Action } from '@riichi/engine';
import type { ServerMessage } from '@riichi/protocol';
import { randomHex, secureRandom } from '../crypto.js';
import { recordGame } from '../db.js';
import type { Env } from '../env.js';
import { type Connection, type Member, type RoomMeta, type RoomStorage, RoomCore } from './core.js';
import type { GameRecord } from './stats.js';

const RECORD_RETRY_MS = 60_000;

/**
 * 방 1개 = Durable Object 1개 (docs/server-spec.md 2·6·8장).
 * 로직은 RoomCore에 있고, 여기서는 내장 SQLite 저장소·타이머·WebSocket을 연결한다.
 *
 * 내장 SQLite:
 *   meta    (key TEXT PRIMARY KEY, value TEXT)
 *   actions (seq INTEGER PRIMARY KEY, action TEXT, at INTEGER)
 */
export class RoomDO extends DurableObject<Env> {
  private readonly core: RoomCore;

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
      await this.ctx.storage.setAlarm(Date.now() + RECORD_RETRY_MS);
    }
  }

  /** 전적 기록 재시도 알람 */
  override async alarm(): Promise<void> {
    await this.flushPendingRecord();
  }

  /** Worker → DO 내부 요청: /init (방 생성), /ws (WebSocket 연결, 인증된 사용자 정보는 헤더로) */
  override async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === '/init' && req.method === 'POST') {
      const body = (await req.json()) as { roomId: string; mode: 3 | 4; hostUserId: string };
      this.core.init(body.roomId, body.mode, body.hostUserId);
      return new Response('ok');
    }
    if (url.pathname === '/ws') {
      if (req.headers.get('upgrade') !== 'websocket') return new Response('WebSocket 필요', { status: 426 });
      const user: Member = {
        userId: req.headers.get('x-user-id')!,
        nickname: decodeURIComponent(req.headers.get('x-user-nickname') ?? ''),
        avatarUrl: req.headers.get('x-user-avatar') || null,
      };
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
