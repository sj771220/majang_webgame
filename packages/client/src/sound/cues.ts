import type { GameEvent, Seat } from '@riichi/engine';
import type { VoiceId } from '@riichi/protocol';
import type { SfxName, VoiceLine } from './manifest.js';

/**
 * 게임 이벤트 → 낼 소리 (화면 없이 테스트).
 * - 발성은 그 행동을 한 사람이 고른 보이스로(voiceOf). 내 설정이 아니라 그 사람 설정이라 모두에게 같은 목소리로 들린다.
 * - 북 뽑기는 발성 음원이 없어 패 소리만.
 */

export type Cue =
  | { kind: 'voice'; voice: VoiceId; line: VoiceLine; delayMs: number }
  | { kind: 'sfx'; name: SfxName; delayMs: number };

const MELD_LINE = { chi: 'chi', pon: 'pon', minkan: 'kan', ankan: 'kan', kakan: 'kan' } as const;

export function cuesForEvents(events: readonly GameEvent[], voiceOf: (seat: Seat) => VoiceId): Cue[] {
  const out: Cue[] = [];
  for (const e of events) {
    switch (e.type) {
      case 'roundStart':
        out.push({ kind: 'sfx', name: 'shuffle', delayMs: 0 });
        break;
      case 'discard':
        if (e.riichi) out.push({ kind: 'voice', voice: voiceOf(e.seat), line: 'riichi', delayMs: 0 });
        out.push({ kind: 'sfx', name: 'discard', delayMs: 0 });
        break;
      case 'riichiEstablished':
        // 리치봉 내기
        out.push({ kind: 'sfx', name: 'stick', delayMs: 250 });
        break;
      case 'call':
      case 'kan':
        out.push({ kind: 'voice', voice: voiceOf(e.seat), line: MELD_LINE[e.meld.type], delayMs: 0 });
        break;
      case 'nuki':
        out.push({ kind: 'sfx', name: 'tiles', delayMs: 0 });
        break;
      case 'win':
        // 더블 론은 겹치지 않게 조금씩 늦추고, 이어서 점봉 주고받기
        e.result.wins.forEach((w, i) =>
          out.push({ kind: 'voice', voice: voiceOf(w.seat), line: w.from === null ? 'tsumo' : 'ron', delayMs: i * 450 }),
        );
        out.push({ kind: 'sfx', name: 'stickOut', delayMs: 1200 + (e.result.wins.length - 1) * 450 });
        break;
      case 'ryuukyoku':
        if (e.result.deltas.some((d) => d !== 0)) out.push({ kind: 'sfx', name: 'stickOut', delayMs: 600 });
        break;
      default:
        break;
    }
  }
  return out;
}
