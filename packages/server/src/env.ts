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
  /** "true"면 쿠키에 Secure */
  COOKIE_SECURE: string;
}
