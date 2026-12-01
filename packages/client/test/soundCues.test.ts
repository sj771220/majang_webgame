import { describe, expect, it } from 'vitest';
import type { GameEvent } from '@riichi/engine';
import type { VoiceId } from '@riichi/protocol';
import { cuesForEvents } from '../src/sound/cues.js';
import { sfxUrl, voiceUrl } from '../src/sound/manifest.js';

const voices: VoiceId[] = ['girl', 'milk', 'boy', 'tstudio'];
const voiceOf = (seat: number) => voices[seat]!;
const meld = (type: 'chi' | 'pon' | 'minkan' | 'ankan' | 'kakan') => ({ type, tiles: [], from: 0 }) as never;
const result = (wins: { seat: number; from: number | null }[], deltas = [0, 0, 0, 0]) => ({ wins, deltas }) as never;

describe('게임 이벤트 → 소리', () => {
  it('발성은 행동한 사람의 보이스로', () => {
    const cues = cuesForEvents(
      [
        { type: 'call', seat: 1, meld: meld('pon') },
        { type: 'call', seat: 2, meld: meld('chi') },
        { type: 'kan', seat: 3, meld: meld('ankan') },
        { type: 'call', seat: 0, meld: meld('minkan') },
      ] as GameEvent[],
      voiceOf,
    );
    expect(cues).toEqual([
      { kind: 'voice', voice: 'milk', line: 'pon', delayMs: 0 },
      { kind: 'voice', voice: 'boy', line: 'chi', delayMs: 0 },
      { kind: 'voice', voice: 'tstudio', line: 'kan', delayMs: 0 },
      { kind: 'voice', voice: 'girl', line: 'kan', delayMs: 0 },
    ]);
  });

  it('타패는 효과음, 리치 선언패는 리치 발성 + 타패음, 리치 성립은 리치봉 소리', () => {
    const cues = cuesForEvents(
      [
        { type: 'discard', seat: 0, tile: 1, tsumogiri: true, riichi: false },
        { type: 'discard', seat: 1, tile: 2, tsumogiri: false, riichi: true },
        { type: 'riichiEstablished', seat: 1, double: false },
      ] as GameEvent[],
      voiceOf,
    );
    expect(cues.map((c) => (c.kind === 'voice' ? `${c.voice}:${c.line}` : c.name))).toEqual(['discard', 'milk:riichi', 'discard', 'stick']);
  });

  it('화료: 쯔모/론 발성(더블 론은 시간차) 뒤 점봉, 유국은 점수 이동이 있을 때만 점봉', () => {
    const win = cuesForEvents([{ type: 'win', result: result([{ seat: 1, from: 0 }, { seat: 2, from: 0 }]) }] as GameEvent[], voiceOf);
    expect(win).toEqual([
      { kind: 'voice', voice: 'milk', line: 'ron', delayMs: 0 },
      { kind: 'voice', voice: 'boy', line: 'ron', delayMs: 450 },
      { kind: 'sfx', name: 'stickOut', delayMs: 1650 },
    ]);
    expect(cuesForEvents([{ type: 'win', result: result([{ seat: 3, from: null }]) }] as GameEvent[], voiceOf)[0]).toMatchObject({ voice: 'tstudio', line: 'tsumo' });
    expect(cuesForEvents([{ type: 'ryuukyoku', result: result([], [0, 0, 0, 0]) }] as GameEvent[], voiceOf)).toEqual([]);
    expect(cuesForEvents([{ type: 'ryuukyoku', result: result([], [3000, -1000, -1000, -1000]) }] as GameEvent[], voiceOf)).toHaveLength(1);
  });

  it('국 시작은 패 섞는 소리, 북은 패 소리, 쯔모(뽑기)·연결 등은 소리 없음', () => {
    const cues = cuesForEvents(
      [
        { type: 'roundStart', roundWind: 0, dealer: 0, honba: 0, kyoutaku: 0, doraIndicator: 0 },
        { type: 'draw', seat: 0, rinshan: false },
        { type: 'nuki', seat: 0, tile: 120 },
        { type: 'connection', seat: 1, connected: false },
      ] as GameEvent[],
      voiceOf,
    );
    expect(cues.map((c) => (c.kind === 'sfx' ? c.name : c.line))).toEqual(['shuffle', 'tiles']);
  });

  it('파일 경로: 세트 보이스는 wav, T-STUDIO는 mp3, 효과음은 변형 중 하나', () => {
    expect(voiceUrl('milk', 'pon')).toBe('/sounds/voice/milk/pon.wav');
    expect(voiceUrl('tstudio', 'riichi')).toBe('/sounds/voice/tstudio/riichi.mp3');
    expect(sfxUrl('discard', () => 0)).toBe('/sounds/sfx/discard1.mp3');
    expect(sfxUrl('discard', () => 0.99)).toBe('/sounds/sfx/discard4.mp3');
  });
});

// 소리 파일은 저작권상 저장소에 없으므로, 받아 둔 PC에서만 목록과 실제 파일이 맞는지 확인한다
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { VOICE_IDS } from '@riichi/protocol';
import { VOICE_LINES, allSfxUrls } from '../src/sound/manifest.js';

const publicDir = fileURLToPath(new URL('../public', import.meta.url));
describe.skipIf(!existsSync(`${publicDir}/sounds/sfx`))('소리 파일 (받아 둔 PC에서만)', () => {
  it('모든 보이스·효과음 파일이 있음', () => {
    const urls = [...VOICE_IDS.flatMap((v) => VOICE_LINES.map((l) => voiceUrl(v, l))), ...allSfxUrls()];
    const missing = urls.filter((u) => !existsSync(publicDir + u));
    expect(missing).toEqual([]);
  });
});
