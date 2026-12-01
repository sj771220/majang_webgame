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
// 발성 보이스 (퐁·치·깡·리치·론·쯔모). 각자 고른 보이스가 다른 사람 화면에서도 그 사람 목소리로 들린다.
// 음원은 packages/client/public/sounds (저작권상 저장소에 넣지 않음 — README 참고)
// ---------------------------------------------------------------------------

export const VOICE_IDS = ['girl', 'boy', 'sister', 'milk', 'tstudio'] as const;
export type VoiceId = (typeof VOICE_IDS)[number];
export const DEFAULT_VOICE: VoiceId = 'girl';
export const voiceIdSchema = z.enum(VOICE_IDS);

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
  /** 내 발성 보이스 변경 (게임 중에도 바로 반영 — 다른 사람에게 이 보이스로 들림) */
  z.object({ ...base, type: z.literal('voice'), voice: voiceIdSchema }),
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
  /** 이 사람이 고른 발성 보이스 (다른 사람 화면에서도 이 목소리로 재생) */
  voice: VoiceId;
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

export type ErrorCode = 'bad_message' | 'version' | 'not_member' | 'not_host' | 'illegal_action' | 'not_ready' | 'room_full' | 'room_started' | 'room_closed';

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

// ---------------------------------------------------------------------------
// 사용자 설정 (HTTP GET/PUT /api/me/settings, D1 users.settings_json)
// 계정에 저장해 기기를 바꿔도 유지된다. 이미지·연출은 경로가 아니라 옵션 ID로만 고른다(본인 화면에만 적용).
// ---------------------------------------------------------------------------

/** 옵션 ID (패 커스텀·이펙트 텍스트·스티커). 목록은 클라이언트에 내장, 서버는 형식만 검사 */
const optionId = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/);

/** 화료 연출 선택 (null = 기본 연출) */
const winEffectSchema = z.strictObject({
  text: optionId.nullable().default(null),
  sticker: optionId.nullable().default(null),
});

export const userSettingsSchema = z.strictObject({
  /** 패 테마 (일반/블랙) */
  tileTheme: z.enum(['regular', 'black']).default('regular'),
  /** 켠 패 커스텀 옵션 ID (customOptions.ts) */
  customTiles: z.array(optionId).max(50).default([]),
  ronEffect: winEffectSchema.prefault({}),
  tsumoEffect: winEffectSchema.prefault({}),
  /** 내 발성 보이스 (다른 사람에게도 이 목소리로 들림) */
  voice: voiceIdSchema.default(DEFAULT_VOICE),
  /** 타패 힌트: 손패에 마우스를 올리면 그 패를 버렸을 때의 대기·예상 역 미니 창 (내 화면에만) */
  discardHints: z.boolean().default(true),
  /** 소리 (이 계정의 내 화면에만) */
  sound: z
    .strictObject({
      /** 전체 음량 0~100 */
      volume: z.number().int().min(0).max(100).default(70),
      /** 발성(퐁·론 등) 듣기 */
      voices: z.boolean().default(true),
      /** 효과음(타패·점봉 등) 듣기 */
      effects: z.boolean().default(true),
    })
    .prefault({}),
});

export type UserSettings = z.output<typeof userSettingsSchema>;
export const DEFAULT_USER_SETTINGS: UserSettings = userSettingsSchema.parse({});
/** 저장할 설정 JSON 최대 크기 */
export const USER_SETTINGS_MAX_BYTES = 4096;

/** 클라이언트가 보낸 설정 검사 (빠진 항목은 기본값, 모르는 항목·잘못된 값은 null) */
export function parseUserSettings(data: unknown): UserSettings | null {
  const r = userSettingsSchema.safeParse(data);
  return r.success ? { ...r.data, customTiles: [...new Set(r.data.customTiles)] } : null;
}

/** 저장된 설정 읽기 — 형식이 바뀌어 맞지 않는 항목만 기본값으로 */
export function readStoredSettings(raw: string | null | undefined): UserSettings {
  let data: unknown;
  try {
    data = JSON.parse(raw ?? '{}');
  } catch {
    return structuredClone(DEFAULT_USER_SETTINGS);
  }
  const whole = parseUserSettings(data);
  if (whole) return whole;
  const obj = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
  const out = structuredClone(DEFAULT_USER_SETTINGS) as Record<string, unknown>;
  for (const [key, schema] of Object.entries(userSettingsSchema.shape)) {
    const r = schema.safeParse(obj[key]);
    if (r.success) out[key] = r.data;
  }
  return out as UserSettings;
}

// ---------------------------------------------------------------------------
// 전적 (HTTP GET /api/users/me/stats?mode=3|4) — 3마/4마 따로 집계
// ---------------------------------------------------------------------------

export interface StatsResponse {
  mode: 3 | 4;
  games: number;
  /** 1위율 (게임이 없으면 null) */
  firstRate: number | null;
  /** 화료율 = 화료한 국 ÷ 참여한 국 */
  winRate: number | null;
  /** 방총율 = 방총한 국 ÷ 참여한 국 */
  dealInRate: number | null;
  /** 달성한 역 (많은 순) */
  yaku: { id: string; count: number }[];
  /** 최근 20판 (최근 것부터) */
  recent: { gameId: string; endedAt: number; rank: number; score: number }[];
}
