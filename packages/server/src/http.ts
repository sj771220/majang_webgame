import type { Env } from './env.js';

export function json(data: unknown, status = 200, headers: HeadersInit = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...headers },
  });
}

export const error = (status: number, code: string, message: string): Response => json({ error: code, message }, status);

/**
 * 상태를 바꾸는 요청·WebSocket 업그레이드는 허용된 Origin에서만 (CSRF·교차 사이트 WebSocket 방지).
 * 배포 환경은 Worker가 화면도 함께 제공하므로 같은 출처면 허용, 그 외에는 ALLOWED_ORIGINS 목록(개발용·추가 도메인).
 */
export function originAllowed(req: Request, env: Env): boolean {
  const origin = req.headers.get('origin');
  if (!origin) return false;
  if (origin === new URL(req.url).origin) return true;
  return env.ALLOWED_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean).includes(origin);
}

export async function readJson<T>(req: Request): Promise<T | null> {
  try {
    return (await req.json()) as T;
  } catch {
    return null;
  }
}

export function getCookie(req: Request, name: string): string | null {
  const header = req.headers.get('cookie');
  if (!header) return null;
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return null;
}

export const clientIp = (req: Request): string => req.headers.get('cf-connecting-ip') ?? 'local';
