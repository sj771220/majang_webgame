import { avatarUrl, getSessionUser, handleChangePassword, handleLogin, handleLogout, handleMe, handleSignup } from './auth.js';
import { handleDeleteAvatar, handleGetAvatar, handleUploadAvatar } from './avatar.js';
import { getStats } from './db.js';
import type { Env } from './env.js';
import { error, json, originAllowed, readJson } from './http.js';
import { handleGetSettings, handlePutSettings } from './settings.js';
import { readStoredSettings } from '@riichi/protocol';

export { RoomDO } from './room/do.js';
export { CryptoDO } from './cryptoDo.js';

/**
 * Worker: HTTP API 라우팅, WebSocket 업그레이드를 RoomDO로 넘김 (docs/server-spec.md 2·4·5·7장).
 * 엔진·무거운 계산은 여기서 하지 않는다(무료 플랜 호출당 CPU 10ms).
 */
export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const path = url.pathname;
    const method = req.method;

    try {
      if (path === '/api/health') return json({ ok: true });

      // 프로필 사진 제공 (공개: 주소를 아는 누구나)
      const av = path.match(/^\/api\/avatars\/(.+)$/);
      if (av && method === 'GET') return await handleGetAvatar(av[1]!, env);

      // 상태를 바꾸는 요청은 Origin 확인 (CSRF 방지)
      if (method !== 'GET' && method !== 'HEAD' && !originAllowed(req, env)) {
        return error(403, 'bad_origin', '허용되지 않은 출처입니다.');
      }

      if (path === '/api/auth/login' && method === 'POST') return await handleLogin(req, env);
      if (path === '/api/auth/signup' && method === 'POST') return await handleSignup(req, env);
      if (path === '/api/auth/logout' && method === 'POST') return await handleLogout(req, env);
      if (path === '/api/me' && method === 'GET') return await handleMe(req, env);
      if (path === '/api/me/avatar' && method === 'POST') return await handleUploadAvatar(req, env);
      if (path === '/api/me/avatar' && method === 'DELETE') return await handleDeleteAvatar(req, env);
      if (path === '/api/me/settings' && method === 'GET') return await handleGetSettings(req, env);
      if (path === '/api/me/settings' && method === 'PUT') return await handlePutSettings(req, env);
      if (path === '/api/me/password' && method === 'POST') return await handleChangePassword(req, env);

      if (path === '/api/rooms' && method === 'POST') return await createRoom(req, env);

      let m = path.match(/^\/api\/invites\/([0-9a-f-]{36})$/);
      if (m && method === 'GET') return await lookupInvite(m[1]!, env);

      m = path.match(/^\/api\/rooms\/([0-9a-f-]{36})\/ws$/);
      if (m && method === 'GET') return await connectRoom(req, env, m[1]!);

      m = path.match(/^\/api\/users\/me\/stats$/);
      if (m && method === 'GET') {
        const user = await getSessionUser(req, env);
        if (!user) return error(401, 'unauthorized', '로그인이 필요합니다.');
        const mode = url.searchParams.get('mode') === '3' ? 3 : 4;
        return json(await getStats(env.DB, user.id, mode));
      }

      return error(404, 'not_found', '없는 경로입니다.');
    } catch (e) {
      console.error(e);
      return error(500, 'internal', '서버 오류가 발생했습니다.');
    }
  },
} satisfies ExportedHandler<Env>;

async function createRoom(req: Request, env: Env): Promise<Response> {
  const user = await getSessionUser(req, env);
  if (!user) return error(401, 'unauthorized', '로그인이 필요합니다.');
  const body = await readJson<{ mode?: unknown }>(req);
  if (body?.mode !== 3 && body?.mode !== 4) return error(400, 'bad_mode', 'mode는 3 또는 4입니다.');

  const roomId = crypto.randomUUID();
  const inviteToken = crypto.randomUUID();
  await env.DB.prepare("INSERT INTO rooms (id, invite_token, mode, host_user_id, status, created_at) VALUES (?, ?, ?, ?, 'lobby', ?)")
    .bind(roomId, inviteToken, body.mode, user.id, Date.now())
    .run();
  const stub = env.ROOM.get(env.ROOM.idFromName(roomId));
  await stub.fetch('https://room/init', { method: 'POST', body: JSON.stringify({ roomId, mode: body.mode, hostUserId: user.id }) });
  return json({ roomId, inviteToken, invitePath: `/r/${inviteToken}` }, 201);
}

async function lookupInvite(token: string, env: Env): Promise<Response> {
  const room = await env.DB.prepare('SELECT id, mode, status FROM rooms WHERE invite_token = ?').bind(token)
    .first<{ id: string; mode: number; status: string }>();
  return room ? json({ roomId: room.id, mode: room.mode, status: room.status }) : error(404, 'no_room', '초대 링크가 올바르지 않습니다.');
}

async function connectRoom(req: Request, env: Env, roomId: string): Promise<Response> {
  if (req.headers.get('upgrade') !== 'websocket') return error(426, 'upgrade_required', 'WebSocket 연결이 필요합니다.');
  // 교차 사이트 WebSocket 하이재킹 방지
  if (!originAllowed(req, env)) return error(403, 'bad_origin', '허용되지 않은 출처입니다.');
  const user = await getSessionUser(req, env);
  if (!user) return error(401, 'unauthorized', '로그인이 필요합니다.');
  // 없는 방·보관 기간이 지나 삭제된 방은 객체를 깨우지 않고 거부
  const [room, settingsRow] = await env.DB.batch([
    env.DB.prepare('SELECT 1 FROM rooms WHERE id = ?').bind(roomId),
    env.DB.prepare('SELECT settings_json FROM users WHERE id = ?').bind(user.id),
  ]);
  if (!room?.results.length) return error(404, 'no_room', '방이 없거나 삭제되었습니다.');
  // 발성 보이스는 계정 설정에서 (다른 사람 화면에서도 이 목소리로 재생)
  const voice = readStoredSettings((settingsRow?.results[0] as { settings_json?: string } | undefined)?.settings_json).voice;

  const headers = new Headers(req.headers);
  headers.set('x-user-id', user.id);
  headers.set('x-user-nickname', encodeURIComponent(user.nickname));
  headers.set('x-user-avatar', avatarUrl(user.avatarKey) ?? '');
  headers.set('x-user-voice', voice);
  const stub = env.ROOM.get(env.ROOM.idFromName(roomId));
  return stub.fetch(new Request('https://room/ws', { headers }));
}
