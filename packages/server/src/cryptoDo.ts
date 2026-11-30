import { DurableObject } from 'cloudflare:workers';
import { hashPassword, verifyPassword } from './crypto.js';
import type { Env } from './env.js';

/**
 * 비밀번호 해시 전용 Durable Object (docs/server-spec.md 4장).
 * PBKDF2 10만 회는 약 15ms(측정)로 무료 플랜 Worker의 호출당 CPU 10ms를 넘으므로,
 * CPU 한도가 30초인 Durable Object에서 계산한다. ID별로 객체를 나눠(idFromName) 한곳에 몰리지 않게 한다.
 * 상태는 저장하지 않는다.
 */
export class CryptoDO extends DurableObject<Env> {
  hash(password: string): Promise<string> {
    return hashPassword(password);
  }

  verify(password: string, stored: string): Promise<boolean> {
    return verifyPassword(password, stored);
  }
}

export interface PasswordHasher {
  hash(password: string): Promise<string>;
  verify(password: string, stored: string): Promise<boolean>;
}

/** 로그인 ID 기준으로 해시 객체 선택 */
export function hasherFor(env: Env, loginId: string): PasswordHasher {
  const stub = env.CRYPTO.get(env.CRYPTO.idFromName(`pw:${loginId.toLowerCase()}`));
  return {
    hash: (password) => stub.hash(password),
    verify: (password, stored) => stub.verify(password, stored),
  };
}
