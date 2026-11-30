import type { CryptoDO } from './cryptoDo.js';

export interface Env {
  ROOM: DurableObjectNamespace;
  CRYPTO: DurableObjectNamespace<CryptoDO>;
  DB: D1Database;
  AVATARS: R2Bucket;
  /** 쉼표로 구분한 허용 Origin */
  ALLOWED_ORIGINS: string;
  /** "true"면 쿠키에 Secure */
  COOKIE_SECURE: string;
}
