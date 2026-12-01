import { useEffect, useRef } from 'react';
import { DEFAULT_VOICE, type VoiceId } from '@riichi/protocol';
import type { TableData } from '../room/localGame.js';
import { usePrefs } from '../settings/PrefsContext.js';
import { cuesForEvents } from './cues.js';
import { VOICE_LINES, allSfxUrls, sfxUrl, voiceUrl } from './manifest.js';
import { soundPlayer } from './player.js';

/** 게임 테이블의 새 이벤트마다 소리 (발성은 그 사람이 고른 보이스, 음량·켜기/끄기는 내 설정) */
export function useTableSounds(data: TableData): void {
  const { prefs } = usePrefs();
  // 효과는 업데이트(seq)마다 한 번만 실행하되 최신 설정·자리 정보를 쓰도록 ref로 들고 있는다
  const latest = useRef({ data, prefs });
  latest.current = { data, prefs };
  const voiceKey = data.roster.map((r) => r.voice).join(',');
  // 늦게 나는 소리(점봉 등)는 다음 업데이트가 와도 끊지 않고, 화면을 떠날 때만 취소
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  // 쓸 소리 미리 받기 (자리별 보이스가 바뀌면 그 보이스도)
  useEffect(() => {
    soundPlayer.preload(allSfxUrls());
    const voices = new Set<VoiceId>(latest.current.data.roster.map((r) => r.voice ?? DEFAULT_VOICE));
    soundPlayer.preload([...voices].flatMap((v) => VOICE_LINES.map((l) => voiceUrl(v, l))));
  }, [voiceKey]);

  useEffect(() => {
    const { data: d, prefs: p } = latest.current;
    if (d.events.length === 0) return;
    const voiceOf = (seat: number): VoiceId => d.roster.find((r) => r.seat === seat)?.voice ?? DEFAULT_VOICE;
    const vol = p.sound.volume / 100;
    for (const c of cuesForEvents(d.events, voiceOf)) {
      if (c.kind === 'voice' ? !p.sound.voices : !p.sound.effects) continue;
      const url = c.kind === 'voice' ? voiceUrl(c.voice, c.line) : sfxUrl(c.name);
      // 효과음은 발성보다 조금 작게
      const gain = c.kind === 'voice' ? vol : vol * 0.8;
      if (c.delayMs > 0) {
        const t = setTimeout(() => {
          timers.current.delete(t);
          void soundPlayer.play(url, gain);
        }, c.delayMs);
        timers.current.add(t);
      } else void soundPlayer.play(url, gain);
    }
  }, [data.seq]);
}
