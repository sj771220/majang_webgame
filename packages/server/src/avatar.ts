import { getSessionUser } from './auth.js';
import { toB64Url, randomBytes } from './crypto.js';
import type { Env } from './env.js';
import { error, json } from './http.js';
import { type ImageType, sniffImage } from './image.js';

/**
 * 프로필 사진 (docs/server-spec.md 10장)
 * - 브라우저가 가운데 기준 정사각형으로 잘라 256×256 WebP로 줄여서 올린다.
 * - 서버는 파일 앞부분 바이트로 실제 형식(PNG·JPEG·WebP)을 확인하고 200KB 이하만 받는다. SVG는 받지 않는다.
 * - R2 키: avatars/{userId}/{난수}.{확장자}. 바꿀 때마다 새 키라 오래 캐시해도 된다. 예전 사진은 삭제.
 * - 공개 범위: 주소를 아는 누구나 (주소에 추측할 수 없는 난수 포함).
 */

export const AVATAR_MAX_BYTES = 200 * 1024;
const R2_PREFIX = 'avatars/';

const EXT: Record<ImageType, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };

/** 본문을 최대 max 바이트까지만 읽는다. 넘으면 즉시 중단하고 null (Content-Length 없는 분할 전송 대비) */
async function readLimited(req: Request, max: number): Promise<Uint8Array | null> {
  if (!req.body) return new Uint8Array();
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > max) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.length;
  }
  return out;
}

/** 제공 주소의 키 형식: {userId}/{난수}.{확장자} */
const KEY_RE = /^[0-9a-f-]{36}\/[A-Za-z0-9_-]{16,64}\.(png|jpg|webp)$/;

export async function handleUploadAvatar(req: Request, env: Env): Promise<Response> {
  const user = await getSessionUser(req, env);
  if (!user) return error(401, 'unauthorized', '로그인이 필요합니다.');

  const declared = Number(req.headers.get('content-length') ?? '0');
  if (declared > AVATAR_MAX_BYTES) return error(413, 'too_large', '사진은 200KB 이하만 올릴 수 있습니다.');
  const body = await readLimited(req, AVATAR_MAX_BYTES);
  if (body === null) return error(413, 'too_large', '사진은 200KB 이하만 올릴 수 있습니다.');
  if (body.length === 0) return error(400, 'empty', '사진 파일이 없습니다.');
  const type = sniffImage(body);
  if (!type) return error(415, 'bad_type', 'PNG·JPEG·WebP 사진만 올릴 수 있습니다.');

  const key = `${user.id}/${toB64Url(randomBytes(18))}.${EXT[type]}`;
  await env.AVATARS.put(R2_PREFIX + key, body, { httpMetadata: { contentType: type } });
  await env.DB.prepare('UPDATE users SET avatar_key = ? WHERE id = ?').bind(key, user.id).run();
  if (user.avatarKey) await env.AVATARS.delete(R2_PREFIX + user.avatarKey);
  return json({ avatarUrl: `/api/avatars/${key}` });
}

export async function handleDeleteAvatar(req: Request, env: Env): Promise<Response> {
  const user = await getSessionUser(req, env);
  if (!user) return error(401, 'unauthorized', '로그인이 필요합니다.');
  if (user.avatarKey) {
    await env.DB.prepare('UPDATE users SET avatar_key = NULL WHERE id = ?').bind(user.id).run();
    await env.AVATARS.delete(R2_PREFIX + user.avatarKey);
  }
  return json({ avatarUrl: null });
}

export async function handleGetAvatar(key: string, env: Env): Promise<Response> {
  if (!KEY_RE.test(key)) return error(404, 'not_found', '사진이 없습니다.');
  const obj = await env.AVATARS.get(R2_PREFIX + key);
  if (!obj) return error(404, 'not_found', '사진이 없습니다.');
  const type = obj.httpMetadata?.contentType;
  return new Response(obj.body, {
    headers: {
      // 저장할 때 서버가 판정한 형식만 사용
      'content-type': type === 'image/png' || type === 'image/jpeg' || type === 'image/webp' ? type : 'application/octet-stream',
      'x-content-type-options': 'nosniff',
      // 키가 바뀔 때마다 새 주소라 오래 캐시해도 된다
      'cache-control': 'public, max-age=31536000, immutable',
      'content-security-policy': "default-src 'none'",
    },
  });
}
