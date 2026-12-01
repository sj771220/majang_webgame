import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { verifyPassword } from '../src/crypto.js';
// @ts-expect-error — 관리자용 .mjs 스크립트 (타입 없음)
import { buildResetSql, hashPassword, tempPassword } from '../scripts/reset-password.mjs';

const require = createRequire(import.meta.url);
const { DatabaseSync } = require('node:sqlite') as typeof import('node:sqlite');
const schema = readFileSync(fileURLToPath(new URL('../migrations/0001_init.sql', import.meta.url)), 'utf8');

describe('관리자 비밀번호 초기화 스크립트', () => {
  it('스크립트가 만든 해시를 서버가 그대로 검증', async () => {
    const pw = tempPassword();
    expect(pw).toMatch(/^[A-HJ-NP-Za-km-z2-9]{16}$/);
    const hash = await hashPassword(pw);
    expect(await verifyPassword(pw, hash)).toBe(true);
    expect(await verifyPassword(pw + 'x', hash)).toBe(false);
  });

  it('SQL: 대소문자 무관하게 그 계정만 바꾸고 세션·시도 기록 정리', async () => {
    const db = new DatabaseSync(':memory:');
    db.exec(schema);
    db.exec(`INSERT INTO users (id, login_id, pw_hash, nickname, created_at) VALUES ('a', 'Alice', 'old', 'A', 0), ('b', 'bob', 'old', 'B', 0);
             INSERT INTO sessions VALUES ('t1', 'a', 9), ('t2', 'a', 9), ('t3', 'b', 9);
             INSERT INTO login_failures VALUES ('id:alice', 0, 10), ('id:bob', 0, 3);`);
    const hash = await hashPassword('temp-pass-123');
    db.exec(buildResetSql('alice', hash));
    expect(db.prepare("SELECT pw_hash FROM users WHERE id = 'a'").get()).toEqual({ pw_hash: hash });
    expect(db.prepare("SELECT pw_hash FROM users WHERE id = 'b'").get()).toEqual({ pw_hash: 'old' });
    expect(db.prepare('SELECT token_hash FROM sessions').all()).toEqual([{ token_hash: 't3' }]);
    expect(db.prepare('SELECT key FROM login_failures').all()).toEqual([{ key: 'id:bob' }]);
  });

  it('형식이 틀린 ID는 SQL을 만들지 않음', () => {
    expect(() => buildResetSql("x' OR 1=1 --", 'pbkdf2$1$a$b')).toThrow();
  });
});
