// 관리자용 비밀번호 초기화 (비밀번호 찾기 기능은 없음 — docs/server-spec.md 4장, 사용법 docs/deploy.md)
//
// 사용 (packages/server에서):
//   node scripts/reset-password.mjs <로그인ID> --env local|dev|production [--yes]
//
// - 임시 비밀번호(16자 난수)를 만들어 서버와 같은 형식(PBKDF2-SHA256 10만 회)으로 해시하고 D1에 넣는다.
// - 그 계정의 세션을 모두 끊고, 로그인 시도 제한 횟수도 초기화한다.
// - 임시 비밀번호는 이 화면에만 한 번 표시된다. 본인에게 전달하고, 로그인 후 설정에서 비밀번호를 바꾸게 한다.
// - production은 실수 방지를 위해 --yes가 있어야 실행한다.
// - 원격(dev/production)은 `wrangler login`이 되어 있어야 한다.

import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const PBKDF2_ITERATIONS = 100_000;
const LOGIN_ID_RE = /^[A-Za-z0-9_]{3,20}$/;

const toB64 = (bytes) => Buffer.from(bytes).toString('base64');

/** src/crypto.ts hashPassword와 같은 형식: pbkdf2$반복$솔트(base64)$해시(base64) */
export async function hashPassword(password, iterations = PBKDF2_ITERATIONS) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256);
  return `pbkdf2$${iterations}$${toB64(salt)}$${toB64(new Uint8Array(bits))}`;
}

/** 헷갈리는 글자(0/O, 1/l/I)를 뺀 16자 임시 비밀번호 */
export function tempPassword(length = 16) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const out = [];
  // 나머지 편향이 없도록 alphabet 길이의 배수 범위만 사용
  const limit = 256 - (256 % alphabet.length);
  while (out.length < length) {
    for (const b of crypto.getRandomValues(new Uint8Array(length * 2))) {
      if (b < limit && out.length < length) out.push(alphabet[b % alphabet.length]);
    }
  }
  return out.join('');
}

/** 초기화 SQL. 로그인 ID는 형식 검사를 통과한 값만(영문·숫자·밑줄) 들어오므로 따옴표 문제가 없다 */
export function buildResetSql(loginId, pwHash) {
  if (!LOGIN_ID_RE.test(loginId)) throw new Error('로그인 ID 형식이 올바르지 않습니다.');
  if (!/^pbkdf2\$\d+\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+$/.test(pwHash)) throw new Error('해시 형식 오류');
  return [
    `UPDATE users SET pw_hash = '${pwHash}' WHERE login_id = '${loginId}' COLLATE NOCASE;`,
    `DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE login_id = '${loginId}' COLLATE NOCASE);`,
    `DELETE FROM login_failures WHERE key = 'id:${loginId.toLowerCase()}';`,
  ].join(' ');
}

// ---------------------------------------------------------------------------

const serverDir = join(dirname(fileURLToPath(import.meta.url)), '..');

/** wrangler d1 execute를 셸 없이 실행하고 JSON 결과를 돌려준다 */
function d1(env, sql) {
  const require = createRequire(join(serverDir, 'package.json'));
  const wrangler = join(dirname(require.resolve('wrangler/package.json')), 'bin', 'wrangler.js');
  const args = [wrangler, 'd1', 'execute', 'DB', '--json', '--command', sql];
  if (env === 'local') args.push('--local');
  else args.push('--remote', '--env', env);
  const r = spawnSync(process.execPath, args, { cwd: serverDir, encoding: 'utf8' });
  if (r.status !== 0) {
    throw new Error(`wrangler 실행 실패 (종료 코드 ${r.status})\n${r.stderr || r.stdout}`);
  }
  // 앞쪽에 안내 문구가 섞여 나올 수 있어 JSON 배열 부분만 읽는다
  const start = r.stdout.indexOf('[');
  return JSON.parse(r.stdout.slice(start));
}

async function main() {
  const argv = process.argv.slice(2);
  const loginId = argv.find((a) => !a.startsWith('--'));
  const envIdx = argv.indexOf('--env');
  const env = envIdx >= 0 ? argv[envIdx + 1] : undefined;
  if (!loginId || !['local', 'dev', 'production'].includes(env ?? '')) {
    console.error('사용: node scripts/reset-password.mjs <로그인ID> --env local|dev|production [--yes]');
    process.exit(2);
  }
  if (!LOGIN_ID_RE.test(loginId)) {
    console.error('로그인 ID는 영문·숫자·밑줄 3~20자입니다.');
    process.exit(2);
  }
  if (env === 'production' && !argv.includes('--yes')) {
    console.error('실서비스(production) 계정을 초기화하려면 --yes를 붙여 다시 실행하세요.');
    process.exit(2);
  }

  const found = d1(env, `SELECT login_id, nickname FROM users WHERE login_id = '${loginId}' COLLATE NOCASE;`)[0]?.results ?? [];
  if (found.length === 0) {
    console.error(`[${env}] 계정 '${loginId}'이(가) 없습니다.`);
    process.exit(1);
  }

  const password = tempPassword();
  d1(env, buildResetSql(loginId, await hashPassword(password)));
  console.log(`[${env}] '${found[0].login_id}' (닉네임 ${found[0].nickname}) 비밀번호를 초기화했습니다. 기존 세션은 모두 끊었습니다.`);
  console.log(`임시 비밀번호: ${password}`);
  console.log('본인에게 전달하고, 로그인 후 설정에서 비밀번호를 바꾸도록 안내하세요. (이 비밀번호는 다시 표시되지 않습니다)');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
