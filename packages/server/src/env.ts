import type { CryptoDO } from './cryptoDo.js';

export interface Env {
  ROOM: DurableObjectNamespace;
  CRYPTO: DurableObjectNamespace<CryptoDO>;
  DB: D1Database;
  AVATARS: R2Bucket;
  /** 쉼표로 구분한 허용 Origin */
  ALLOWED_ORIGINS: string;
  /** (선택) 시도 제한 조정 — dev 환경에서 스모크 테스트용으로 넉넉하게. 없으면 기본값 */
  LOGIN_LIMIT_PER_IP?: string;
  SIGNUP_LIMIT_PER_IP?: string;
  /** (선택) 방 보관 기간(ms) — 로컬에서 방 삭제를 빨리 확인할 때만. 없으면 7일 */
  ROOM_RETENTION_MS?: string;
  /** "true"면 쿠키에 Secure */
  COOKIE_SECURE: string;
}
