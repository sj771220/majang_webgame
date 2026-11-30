import { describe, expect, it } from 'vitest';
import { PROTOCOL_VERSION, parseClientMessage, toEngineAction } from '../src/index.js';

const msg = (o: object) => JSON.stringify({ v: PROTOCOL_VERSION, ...o });

describe('클라이언트 메시지 검사', () => {
  it('정상 메시지', () => {
    expect(parseClientMessage(msg({ type: 'hello' }))).toEqual({ v: 1, type: 'hello' });
    expect(parseClientMessage(msg({ type: 'action', reqId: 3, action: { type: 'discard', seat: 0, tile: 10, riichi: true } })))
      .toEqual({ v: 1, type: 'action', reqId: 3, action: { type: 'discard', seat: 0, tile: 10, riichi: true } });
    expect(parseClientMessage(msg({ type: 'action', reqId: 0, action: { type: 'chi', seat: 1, tiles: [4, 8] } }))).not.toBeNull();
  });

  it('잘못된 메시지는 null', () => {
    expect(parseClientMessage('not json')).toBeNull();
    expect(parseClientMessage(JSON.stringify({ v: 999, type: 'hello' }))).toBeNull(); // 버전 불일치
    expect(parseClientMessage(msg({ type: 'nextRound' }))).toBeNull(); // 시스템 행동은 클라이언트가 못 보냄
    expect(parseClientMessage(msg({ type: 'action', reqId: 1, action: { type: 'timeout', seat: 0 } }))).toBeNull();
    expect(parseClientMessage(msg({ type: 'action', reqId: 1, action: { type: 'discard', seat: 0, tile: 200 } }))).toBeNull();
    expect(parseClientMessage(msg({ type: 'action', reqId: 1, action: { type: 'discard', seat: 0, tile: 1, riichi: false } }))).toBeNull();
  });

  it('행동의 자리는 서버가 아는 자리로 강제', () => {
    expect(toEngineAction({ type: 'tsumo', seat: 3 }, 1)).toEqual({ type: 'tsumo', seat: 1 });
  });
});
