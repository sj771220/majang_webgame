import { describe, expect, it } from 'vitest';
import { DEFAULT_USER_SETTINGS, PROTOCOL_VERSION, parseClientMessage, parseUserSettings, readStoredSettings, toEngineAction } from '../src/index.js';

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

describe('사용자 설정', () => {
  it('빈 객체는 기본값', () => {
    expect(parseUserSettings({})).toEqual(DEFAULT_USER_SETTINGS);
    expect(DEFAULT_USER_SETTINGS).toEqual({
      tileTheme: 'regular', customTiles: [],
      ronEffect: { text: null, sticker: null }, tsumoEffect: { text: null, sticker: null },
      voice: 'girl', discardHints: true, sound: { volume: 70, voices: true, effects: true },
    });
  });

  it('보이스·소리: 정해진 보이스만, 음량 0~100', () => {
    expect(parseUserSettings({ voice: 'milk', sound: { volume: 0, voices: false } })).toMatchObject({ voice: 'milk', sound: { volume: 0, voices: false, effects: true } });
    expect(parseUserSettings({ voice: 'robot' })).toBeNull();
    expect(parseUserSettings({ sound: { volume: 101 } })).toBeNull();
    expect(parseUserSettings({ sound: { volume: 50.5 } })).toBeNull();
  });

  it('올바른 값은 그대로, 중복 커스텀 ID는 하나로', () => {
    const s = parseUserSettings({ tileTheme: 'black', customTiles: ['a', 'a', 'b-1'], ronEffect: { text: 'kaboom', sticker: null } });
    expect(s).toEqual({
      tileTheme: 'black', customTiles: ['a', 'b-1'],
      ronEffect: { text: 'kaboom', sticker: null }, tsumoEffect: { text: null, sticker: null },
      voice: 'girl', discardHints: true, sound: { volume: 70, voices: true, effects: true },
    });
  });

  it('모르는 항목·잘못된 값·경로 형식 ID는 거부', () => {
    expect(parseUserSettings({ foo: 1 })).toBeNull();
    expect(parseUserSettings({ tileTheme: 'pink' })).toBeNull();
    expect(parseUserSettings({ customTiles: ['../x.svg'] })).toBeNull();
    expect(parseUserSettings({ ronEffect: { text: '<script>' } })).toBeNull();
    expect(parseUserSettings({ customTiles: Array.from({ length: 51 }, (_, i) => `o${i}`) })).toBeNull();
    expect(parseUserSettings(null)).toBeNull();
  });

  it('저장된 값이 깨졌거나 형식이 바뀌었으면 맞지 않는 항목만 기본값', () => {
    expect(readStoredSettings('not json')).toEqual(DEFAULT_USER_SETTINGS);
    expect(readStoredSettings(null)).toEqual(DEFAULT_USER_SETTINGS);
    expect(readStoredSettings(JSON.stringify({ tileTheme: 'black', customTiles: 5, old: true })))
      .toEqual({ ...DEFAULT_USER_SETTINGS, tileTheme: 'black' });
  });
});
