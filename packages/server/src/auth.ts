import { randomBytes, sha256Hex, toB64Url } from './crypto.js';
import { hasherFor } from './cryptoDo.js';
import type { Env } from './env.js';
import { clientIp, error, getCookie, json, readJson } from './http.js';

/**
 * 계정·세션 (docs/server-spec.md 4장)
 * - 입장할 때마다 ID/PW 로그인. 가입은 로그인 화면의 '회원가입' 버튼 → 가입 화면(ID·PW·PW 확인·닉네임)에서 따로 한다.
 * - 로그인 실패는 없는 ID·틀린 비밀번호 구분 없이 invalid_credentials 한 가지.
 * - 세션 토큰 32바이트 난수, D1에는 SHA-256 해시만 저장. 쿠키 HttpOnly·SameSite=Lax, 24시간.
 * - 로그인 시도 제한: 5분에 ID별 10회, IP별 30회(같은 공유기로 여럿이 접속하는 경우를 고려해 IP는 넉넉히).
 *   횟수를 먼저 올리고 확인하므로 동시에 여러 요청을 보내 우회할 수 없다. 로그인에 성공하면 그 ID의 횟수는 초기화.
 * - 가입 제한: IP별 1시간에 10회.
 * - 비밀번호 변경: 현재 비밀번호 확인(로그인과 같은 ID별 시도 제한), 바꾸면 다른 기기의 세션은 모두 끊긴다.
 *   비밀번호 찾기는 없고, 잊으면 관리자가 임시 비밀번호로 초기화한다(scripts/reset-password.mjs, docs/deploy.md).
 */

export const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
export const LOGIN_WINDOW_MS = 5 * 60 * 1000;
export const LOGIN_LIMIT_PER_ID = 10;
export const LOGIN_LIMIT_PER_IP = 30;
export const SIGNUP_WINDOW_MS = 60 * 60 * 1000;
export const SIGNUP_LIMIT_PER_IP = 10;

/** 배포 환경(https)은 __Host- 접두사(다른 하위 도메인이 덮어쓸 수 없음), 로컬(http)은 일반 이름 */
export const sessionCookieName = (env: Env): string => (env.COOKIE_SECURE === 'true' ? '__Host-sid' : 'sid');
/** 없는 ID 로그인 시 시간 맞추기용 (어떤 비밀번호와도 일치하지 않는 고정 해시) */
const DUMMY_HASH = 'pbkdf2$100000$Uzkd3LDcT947mvAMj5iadA==$ZgM3gVqzbL4o9XpuAVyWi2ZVeDC6P9nQDdhk/DIdMFM=';

export interface SessionUser {
  id: string;
  loginId: string;
  nickname: string;
  avatarKey: string | null;
}

// ---------------------------------------------------------------------------
// 입력 검사
// ---------------------------------------------------------------------------

export const validLoginId = (s: unknown): s is string => typeof s === 'string' && /^[A-Za-z0-9_]{3,20}$/.test(s);
export const validPassword = (s: unknown): s is string => typeof s === 'string' && s.length >= 8 && s.length <= 128;
export const validNickname = (s: unknown): s is string =>
  typeof s === 'string' && s.trim().length >= 1 && [...s.trim()].length <= 12 && !/[\u0000-\u001f<>]/.test(s);

// ---------------------------------------------------------------------------
// 세션
// ---------------------------------------------------------------------------

function sessionCookie(env: Env, token: string, maxAgeSec: number): string {
  const secure = env.COOKIE_SECURE === 'true' ? '; Secure' : '';
  return `${sessionCookieName(env)}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAgeSec}${secure}`;
}

async function createSession(env: Env, userId: string): Promise<string> {
  const token = toB64Url(randomBytes(32));
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND expires_at < ?').bind(userId, now),
    env.DB.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').bind(await sha256Hex(token), userId, now + SESSION_TTL_MS),
  ]);
  return token;
}

export async function getSessionUser(req: Request, env: Env): Promise<SessionUser | null> {
  const token = getCookie(req, sessionCookieName(env));
  if (!token) return null;
  const row = await env.DB.prepare(
    `SELECT u.id, u.login_id, u.nickname, u.avatar_key FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.expires_at > ?`,
  ).bind(await sha256Hex(token), Date.now()).first<{ id: string; login_id: string; nickname: string; avatar_key: string | null }>();
  return row ? { id: row.id, loginId: row.login_id, nickname: row.nickname, avatarKey: row.avatar_key } : null;
}

const publicUser = (u: SessionUser) => ({ id: u.id, loginId: u.loginId, nickname: u.nickname, avatarUrl: avatarUrl(u.avatarKey) });
export const avatarUrl = (key: string | null): string | null => (key ? `/api/avatars/${key}` : null);

// ---------------------------------------------------------------------------
// 시도 횟수 제한 (login_failures 테이블: key별 창 시작 시각·횟수)
// ---------------------------------------------------------------------------

interface AttemptLimit {
  key: string;
  max: number;
  windowMs: number;
}

/** 시도 횟수를 먼저 1 올리고(원자적) 모든 한도 안이면 true. 동시 요청으로도 우회할 수 없다 */
async function consumeAttempts(env: Env, limits: AttemptLimit[]): Promise<boolean> {
  const now = Date.now();
  const results = await env.DB.batch(
    limits.map((l) =>
      env.DB.prepare(
        `INSERT INTO login_failures (key, window_start, count) VALUES (?1, ?2, 1)
         ON CONFLICT(key) DO UPDATE SET
           count = CASE WHEN ?2 - window_start >= ?3 THEN 1 ELSE count + 1 END,
           window_start = CASE WHEN ?2 - window_start >= ?3 THEN ?2 ELSE window_start END
         RETURNING count`,
      ).bind(l.key, now, l.windowMs),
    ),
  );
  return results.every((r, i) => ((r.results[0] as { count: number } | undefined)?.count ?? 0) <= limits[i]!.max);
}

/** 가끔(약 2%) 만료된 세션·시도 기록 정리 */
async function maybeCleanup(env: Env): Promise<void> {
  if (Math.random() > 0.02) return;
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now),
    env.DB.prepare('DELETE FROM login_failures WHERE window_start < ?').bind(now - SIGNUP_WINDOW_MS),
  ]);
}

// ---------------------------------------------------------------------------
// 핸들러
// ---------------------------------------------------------------------------

interface Credentials {
  loginId?: unknown;
  password?: unknown;
  nickname?: unknown;
}

export async function handleLogin(req: Request, env: Env): Promise<Response> {
  const body = await readJson<Credentials>(req);
  if (!body || !validLoginId(body.loginId) || typeof body.password !== 'string') {
    return error(400, 'bad_request', 'ID 또는 비밀번호 형식이 올바르지 않습니다.');
  }
  const idKey = `id:${body.loginId.toLowerCase()}`;
  const allowed = await consumeAttempts(env, [
    { key: idKey, max: LOGIN_LIMIT_PER_ID, windowMs: LOGIN_WINDOW_MS },
    { key: `ip:${clientIp(req)}`, max: Number(env.LOGIN_LIMIT_PER_IP ?? LOGIN_LIMIT_PER_IP), windowMs: LOGIN_WINDOW_MS },
  ]);
  if (!allowed) return error(429, 'too_many_attempts', '로그인 시도가 너무 많습니다. 잠시 후 다시 시도하세요.');
  await maybeCleanup(env);

  const user = await env.DB.prepare('SELECT id, login_id, pw_hash, nickname, avatar_key FROM users WHERE login_id = ? COLLATE NOCASE')
    .bind(body.loginId)
    .first<{ id: string; login_id: string; pw_hash: string; nickname: string; avatar_key: string | null }>();
  // 가입은 로그인 화면의 '회원가입' 버튼으로 따로 한다. 없는 ID와 틀린 비밀번호는 같은 응답으로 구분하지 않으며,
  // 응답 시간으로도 드러나지 않게 없는 ID일 때도 같은 무게의 해시 계산을 한 번 한다.
  const ok = await hasherFor(env, body.loginId).verify(body.password, user?.pw_hash ?? DUMMY_HASH);
  if (!user || !ok) return error(401, 'invalid_credentials', 'ID 또는 비밀번호가 올바르지 않습니다.');
  // 성공하면 그 ID의 시도 횟수 초기화 (IP 횟수는 유지)
  await env.DB.prepare('DELETE FROM login_failures WHERE key = ?').bind(idKey).run();
  const token = await createSession(env, user.id);
  const su: SessionUser = { id: user.id, loginId: user.login_id, nickname: user.nickname, avatarKey: user.avatar_key };
  return json({ user: publicUser(su) }, 200, { 'set-cookie': sessionCookie(env, token, SESSION_TTL_MS / 1000) });
}

export async function handleSignup(req: Request, env: Env): Promise<Response> {
  const body = await readJson<Credentials>(req);
  if (!body || !validLoginId(body.loginId)) return error(400, 'bad_login_id', 'ID는 영문·숫자·밑줄 3~20자입니다.');
  if (!validPassword(body.password)) return error(400, 'bad_password', '비밀번호는 8~128자입니다.');
  if (!validNickname(body.nickname)) return error(400, 'bad_nickname', '닉네임은 1~12자입니다.');

  const allowed = await consumeAttempts(env, [{ key: `signup:${clientIp(req)}`, max: Number(env.SIGNUP_LIMIT_PER_IP ?? SIGNUP_LIMIT_PER_IP), windowMs: SIGNUP_WINDOW_MS }]);
  if (!allowed) return error(429, 'too_many_attempts', '가입 시도가 너무 많습니다. 잠시 후 다시 시도하세요.');

  const taken = () => error(409, 'login_id_taken', '이미 사용 중인 ID입니다.');
  const exists = await env.DB.prepare('SELECT 1 FROM users WHERE login_id = ? COLLATE NOCASE').bind(body.loginId).first();
  if (exists) return taken();

  const id = crypto.randomUUID();
  const nickname = body.nickname.trim();
  try {
    await env.DB.prepare('INSERT INTO users (id, login_id, pw_hash, nickname, created_at) VALUES (?, ?, ?, ?, ?)')
      .bind(id, body.loginId, await hasherFor(env, body.loginId).hash(body.password), nickname, Date.now())
      .run();
  } catch (e) {
    // 같은 ID로 동시에 가입하면 위 확인을 둘 다 통과할 수 있다 → UNIQUE 위반은 409로
    if (e instanceof Error && /UNIQUE/i.test(e.message)) return taken();
    throw e;
  }
  const token = await createSession(env, id);
  const su: SessionUser = { id, loginId: body.loginId, nickname, avatarKey: null };
  return json({ user: publicUser(su) }, 201, { 'set-cookie': sessionCookie(env, token, SESSION_TTL_MS / 1000) });
}

export async function handleLogout(req: Request, env: Env): Promise<Response> {
  const token = getCookie(req, sessionCookieName(env));
  if (token) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256Hex(token)).run();
  return json({ ok: true }, 200, { 'set-cookie': sessionCookie(env, '', 0) });
}

export async function handleMe(req: Request, env: Env): Promise<Response> {
  const user = await getSessionUser(req, env);
  return user ? json({ user: publicUser(user) }) : error(401, 'unauthorized', '로그인이 필요합니다.');
}

interface PasswordChange {
  currentPassword?: unknown;
  newPassword?: unknown;
}

export async function handleChangePassword(req: Request, env: Env): Promise<Response> {
  const user = await getSessionUser(req, env);
  if (!user) return error(401, 'unauthorized', '로그인이 필요합니다.');
  const body = await readJson<PasswordChange>(req);
  if (!body || typeof body.currentPassword !== 'string') return error(400, 'bad_request', '현재 비밀번호를 입력하세요.');
  if (!validPassword(body.newPassword)) return error(400, 'bad_password', '비밀번호는 8~128자입니다.');

  // 세션을 가로챈 사람이 현재 비밀번호를 무차별 대입하지 못하게 로그인과 같은 ID별 횟수를 쓴다
  const idKey = `id:${user.loginId.toLowerCase()}`;
  const allowed = await consumeAttempts(env, [{ key: idKey, max: LOGIN_LIMIT_PER_ID, windowMs: LOGIN_WINDOW_MS }]);
  if (!allowed) return error(429, 'too_many_attempts', '시도가 너무 많습니다. 잠시 후 다시 시도하세요.');

  const hasher = hasherFor(env, user.loginId);
  const row = await env.DB.prepare('SELECT pw_hash FROM users WHERE id = ?').bind(user.id).first<{ pw_hash: string }>();
  if (!row || !(await hasher.verify(body.currentPassword, row.pw_hash))) {
    return error(403, 'wrong_password', '현재 비밀번호가 올바르지 않습니다.');
  }
  const newHash = await hasher.hash(body.newPassword);
  await env.DB.batch([
    env.DB.prepare('UPDATE users SET pw_hash = ? WHERE id = ?').bind(newHash, user.id),
    // 다른 기기·탈취된 세션까지 모두 끊고, 지금 기기에는 새 세션을 준다
    env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(user.id),
    env.DB.prepare('DELETE FROM login_failures WHERE key = ?').bind(idKey),
  ]);
  const token = await createSession(env, user.id);
  return json({ ok: true }, 200, { 'set-cookie': sessionCookie(env, token, SESSION_TTL_MS / 1000) });
}
