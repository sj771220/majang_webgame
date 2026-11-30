import { z } from 'zod';
import type { FinalStanding, GameEvent, GameView, PlayerAction, Seat } from '@riichi/engine';

/**
 * 클라이언트 ↔ 서버 실시간 메시지 (docs/server-spec.md 7장).
 * - 모든 메시지는 JSON이고 공통 필드 v(프로토콜 버전)를 가진다.
 * - 클라이언트가 보내는 메시지(C→S)는 서버가 zod로 검사한다.
 * - 서버가 보내는 메시지(S→C)는 타입만 정의한다.
 */

export const PROTOCOL_VERSION = 1;

// ---------------------------------------------------------------------------
// 플레이어 행동 (엔진 PlayerAction과 같은 모양). seat은 서버가 접속자 자리로 덮어쓴다.
// ---------------------------------------------------------------------------

const tileId = z.number().int().min(0).max(135);
const tileKind = z.number().int().min(0).max(33);
const seat = z.number().int().min(0).max(3);

export const playerActionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('discard'), seat, tile: tileId, riichi: z.literal(true).optional() }),
  z.object({ type: z.literal('tsumo'), seat }),
  z.object({ type: z.literal('ankan'), seat, kind: tileKind }),
  z.object({ type: z.literal('kakan'), seat, kind: tileKind }),
  z.object({ type: z.literal('nuki'), seat }),
  z.object({ type: z.literal('kyuushu'), seat }),
  z.object({ type: z.literal('ron'), seat }),
  z.object({ type: z.literal('chi'), seat, tiles: z.tuple([tileId, tileId]) }),
  z.object({ type: z.literal('pon'), seat, tiles: z.tuple([tileId, tileId]) }),
  z.object({ type: z.literal('daiminkan'), seat }),
  z.object({ type: z.literal('pass'), seat }),
]);

// ---------------------------------------------------------------------------
// C → S
// ---------------------------------------------------------------------------

const base = { v: z.literal(PROTOCOL_VERSION) };

export const clientMessageSchema = z.discriminatedUnion('type', [
  /** 접속 직후. 서버는 대기실 상태 또는 최신 시점으로 응답 */
  z.object({ ...base, type: z.literal('hello') }),
  /** 행동 1개. reqId는 클라이언트가 붙이는 요청 번호(거부 응답 매칭용) */
  z.object({ ...base, type: z.literal('action'), reqId: z.number().int().nonnegative(), action: playerActionSchema }),
  /** 국 결과 확인 (모두 확인하거나 제한 시간이 지나면 다음 국) */
  z.object({ ...base, type: z.literal('ready') }),
  /** 방장만, 대기실에서 게임 시작 */
  z.object({ ...base, type: z.literal('start') }),
]);

export type ClientMessage = z.infer<typeof clientMessageSchema>;

/** 받은 문자열을 검사해 메시지로. 잘못된 형식이면 null */
export function parseClientMessage(raw: string): ClientMessage | null {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  const r = clientMessageSchema.safeParse(data);
  return r.success ? r.data : null;
}

// ---------------------------------------------------------------------------
// S → C
// ---------------------------------------------------------------------------

export interface RoomMember {
  userId: string;
  nickname: string;
  avatarUrl: string | null;
  connected: boolean;
  /** 게임 시작 후 배정된 자리 (대기실에서는 null) */
  seat: Seat | null;
}

export type RoomStatus = 'lobby' | 'playing' | 'finished';

export interface LobbyMessage {
  v: typeof PROTOCOL_VERSION;
  type: 'lobby';
  roomId: string;
  mode: 3 | 4;
  status: RoomStatus;
  hostUserId: string;
  members: RoomMember[];
  /** 이 메시지를 받는 사람의 userId */
  you: string;
}

export interface UpdateMessage {
  v: typeof PROTOCOL_VERSION;
  type: 'update';
  /** 서버 순번. 건너뛰면 다시 접속해 최신 시점을 받는다 */
  seq: number;
  events: GameEvent[];
  view: GameView;
  /** 자리 → 사용자 (화면 표시용) */
  roster: RoomMember[];
  /** 내가 행동해야 하면 마감 시각(epoch ms) */
  myDeadline: number | null;
  /** 차례인 사람이 타패 중이면 그 마감 시각 (선언 창 마감은 본인에게만) */
  turnDeadline: number | null;
  /** 국 결과 화면에서 다음 국으로 넘어가는 시각 */
  nextRoundAt: number | null;
}

export type ErrorCode = 'bad_message' | 'version' | 'not_member' | 'not_host' | 'illegal_action' | 'not_ready' | 'room_full' | 'room_started';

export interface ErrorMessage {
  v: typeof PROTOCOL_VERSION;
  type: 'error';
  code: ErrorCode;
  message: string;
  reqId?: number;
}

export interface GameOverMessage {
  v: typeof PROTOCOL_VERSION;
  type: 'gameOver';
  standings: FinalStanding[];
  roster: RoomMember[];
}

export type ServerMessage = LobbyMessage | UpdateMessage | ErrorMessage | GameOverMessage;

/** 클라이언트가 보낸 행동을 엔진 행동으로 (자리는 서버가 아는 접속자 자리로 강제) */
export function toEngineAction(a: z.infer<typeof playerActionSchema>, actualSeat: Seat): PlayerAction {
  return { ...a, seat: actualSeat } as PlayerAction;
}
