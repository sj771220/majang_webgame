import type { StatsResponse, UserSettings } from '@riichi/protocol';

/**
 * 서버 HTTP API 호출 (docs/server-spec.md 15장 API 목록).
 * 개발 중에는 Vite가 /api를 로컬 서버(8787)로 넘기고, 배포 환경은 Worker 하나가 같은 주소로 제공하므로 항상 같은 출처.
 */

export interface User {
  id: string;
  loginId: string;
  nickname: string;
  avatarUrl: string | null;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    const init: RequestInit = { method, credentials: 'same-origin' };
    if (body !== undefined) {
      init.headers = { 'content-type': 'application/json' };
      init.body = JSON.stringify(body);
    }
    res = await fetch(path, init);
  } catch {
    throw new ApiError(0, 'network', '서버에 연결할 수 없습니다.');
  }
  const data = (await res.json().catch(() => ({}))) as { error?: string; code?: string; message?: string };
  if (!res.ok) throw new ApiError(res.status, data.code ?? data.error ?? 'error', data.message ?? '요청을 처리하지 못했습니다.');
  return data as T;
}

export const api = {
  login: (loginId: string, password: string) => call<{ user: User }>('POST', '/api/auth/login', { loginId, password }).then((r) => r.user),
  signup: (loginId: string, password: string, nickname: string) =>
    call<{ user: User }>('POST', '/api/auth/signup', { loginId, password, nickname }).then((r) => r.user),
  logout: () => call<{ ok: true }>('POST', '/api/auth/logout'),
  createRoom: (mode: 3 | 4) => call<{ roomId: string; inviteToken: string; invitePath: string }>('POST', '/api/rooms', { mode }),
  getSettings: () => call<{ settings: UserSettings }>('GET', '/api/me/settings').then((r) => r.settings),
  putSettings: (settings: UserSettings) => call<{ settings: UserSettings }>('PUT', '/api/me/settings', settings).then((r) => r.settings),
  changePassword: (currentPassword: string, newPassword: string) => call<{ ok: true }>('POST', '/api/me/password', { currentPassword, newPassword }),
  getStats: (mode: 3 | 4) => call<StatsResponse>('GET', `/api/users/me/stats?mode=${mode}`),
  lookupInvite: (token: string) => call<{ roomId: string; mode: 3 | 4; status: 'lobby' | 'playing' | 'finished' }>('GET', `/api/invites/${token}`),
};

// 서버와 같은 입력 규칙 (packages/server/src/auth.ts)
export const LOGIN_ID_RULE = /^[A-Za-z0-9_]{3,20}$/;
export const validLoginId = (s: string) => LOGIN_ID_RULE.test(s);
export const validPassword = (s: string) => s.length >= 8 && s.length <= 128;
export const validNickname = (s: string) => s.trim().length >= 1 && [...s.trim()].length <= 12 && !/[\u0000-\u001f<>]/.test(s);
