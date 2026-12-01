import { USER_SETTINGS_MAX_BYTES, parseUserSettings, readStoredSettings } from '@riichi/protocol';
import { getSessionUser } from './auth.js';
import type { Env } from './env.js';
import { error, json } from './http.js';

/**
 * 사용자 설정 (docs/server-spec.md 9·13장): 패 테마·패 커스텀 옵션·화료 연출을 D1 users.settings_json에 저장.
 * 기기를 바꿔도 유지되고, 본인 화면에만 적용된다(다른 사람에게 보내지 않음).
 * - GET  /api/me/settings → { settings }
 * - PUT  /api/me/settings (본문 = 설정 전체, 빠진 항목은 기본값) → { settings }
 */

export async function handleGetSettings(req: Request, env: Env): Promise<Response> {
  const user = await getSessionUser(req, env);
  if (!user) return error(401, 'unauthorized', '로그인이 필요합니다.');
  const row = await env.DB.prepare('SELECT settings_json FROM users WHERE id = ?').bind(user.id).first<{ settings_json: string }>();
  return json({ settings: readStoredSettings(row?.settings_json) });
}

export async function handlePutSettings(req: Request, env: Env): Promise<Response> {
  const user = await getSessionUser(req, env);
  if (!user) return error(401, 'unauthorized', '로그인이 필요합니다.');
  const text = await req.text();
  if (new TextEncoder().encode(text).length > USER_SETTINGS_MAX_BYTES) return error(413, 'too_large', '설정이 너무 큽니다.');
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return error(400, 'bad_settings', '설정 형식이 올바르지 않습니다.');
  }
  const settings = parseUserSettings(data);
  if (!settings) return error(400, 'bad_settings', '설정 형식이 올바르지 않습니다.');
  await env.DB.prepare('UPDATE users SET settings_json = ? WHERE id = ?').bind(JSON.stringify(settings), user.id).run();
  return json({ settings });
}
