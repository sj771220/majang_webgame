import { useCallback, useEffect, useRef, useState } from 'react';
import { PROTOCOL_VERSION, type ClientMessage, type ErrorMessage, type GameOverMessage, type LobbyMessage, type ServerMessage, type UpdateMessage } from '@riichi/protocol';

/**
 * 방 WebSocket 연결 (docs/server-spec.md 7장).
 * - 접속하면 hello → 서버가 대기실(lobby)·게임 화면(update)을 보낸다.
 * - 대기실에서 연결을 끊으면 참가 취소, 게임 중에는 재접속하면 같은 자리로 돌아간다.
 * - 서버가 4000번으로 닫으면(가득 참·이미 시작 등) 다시 붙지 않는다. 그 외 끊김은 잠시 뒤 다시 연결.
 */

export type ConnState = 'connecting' | 'open' | 'reconnecting' | 'closed';

export interface RoomState {
  conn: ConnState;
  lobby: LobbyMessage | null;
  update: UpdateMessage | null;
  gameOver: GameOverMessage | null;
  /** 마지막 오류 (fatal이면 연결 종료) */
  error: { code: string; message: string; fatal: boolean } | null;
}

const RETRY_MS = [500, 1000, 2000, 4000, 8000];
const MAX_RETRIES = 8;

export function useRoom(roomId: string | null) {
  const [state, setState] = useState<RoomState>({ conn: 'connecting', lobby: null, update: null, gameOver: null, error: null });
  const wsRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    if (!roomId) return;
    let stopped = false;
    let retries = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const open = () => {
      const proto = location.protocol === 'https:' ? 'wss' : 'ws';
      const ws = new WebSocket(`${proto}://${location.host}/api/rooms/${roomId}/ws`);
      wsRef.current = ws;
      let lastError: ErrorMessage | null = null;

      ws.onopen = () => {
        retries = 0;
        setState((s) => ({ ...s, conn: 'open', error: null }));
        ws.send(JSON.stringify({ v: PROTOCOL_VERSION, type: 'hello' } satisfies ClientMessage));
      };
      ws.onmessage = (e) => {
        let msg: ServerMessage;
        try {
          msg = JSON.parse(String(e.data)) as ServerMessage;
        } catch {
          return;
        }
        if (msg.type === 'lobby') setState((s) => ({ ...s, lobby: msg }));
        else if (msg.type === 'update') setState((s) => ({ ...s, update: msg }));
        else if (msg.type === 'gameOver') setState((s) => ({ ...s, gameOver: msg }));
        else if (msg.type === 'error') {
          lastError = msg;
          setState((s) => ({ ...s, error: { code: msg.code, message: msg.message, fatal: false } }));
        }
      };
      ws.onclose = (e) => {
        if (wsRef.current === ws) wsRef.current = null;
        if (stopped) return;
        if (e.code === 4000) {
          const err = lastError as ErrorMessage | null;
          setState((s) => ({ ...s, conn: 'closed', error: { code: err?.code ?? e.reason, message: err?.message ?? '방에 들어갈 수 없습니다.', fatal: true } }));
          return;
        }
        if (retries >= MAX_RETRIES) {
          setState((s) => ({ ...s, conn: 'closed', error: { code: 'network', message: '서버와 연결이 끊어졌습니다.', fatal: true } }));
          return;
        }
        setState((s) => ({ ...s, conn: 'reconnecting' }));
        timer = setTimeout(open, RETRY_MS[Math.min(retries, RETRY_MS.length - 1)]);
        retries++;
      };
    };

    setState({ conn: 'connecting', lobby: null, update: null, gameOver: null, error: null });
    open();
    return () => {
      stopped = true;
      clearTimeout(timer);
      wsRef.current?.close(1000, 'leave');
      wsRef.current = null;
    };
  }, [roomId]);

  const send = useCallback((msg: ClientMessage) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
  }, []);

  const start = useCallback(() => send({ v: PROTOCOL_VERSION, type: 'start' }), [send]);

  return { ...state, start, send };
}
