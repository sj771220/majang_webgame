import type { VoiceId } from '@riichi/protocol';

/**
 * 소리 파일 목록. 파일은 packages/client/public/sounds (저작권상 저장소에 넣지 않음 — 그 폴더의 README.md 참고).
 * 파일이 없으면 조용히 건너뛴다(소리만 안 남).
 */

export type VoiceLine = 'chi' | 'pon' | 'kan' | 'riichi' | 'ron' | 'tsumo';
export type SfxName = 'discard' | 'stick' | 'stickOut' | 'shuffle' | 'dice' | 'tiles';

export const VOICE_LABELS: Record<VoiceId, string> = {
  girl: '소녀',
  boy: '소년',
  sister: '언니',
  milk: '밀크',
  tstudio: '내레이터',
};

/** 보이스별 파일 확장자 (마작 보이스 세트는 wav, T-STUDIO는 mp3) */
const VOICE_EXT: Record<VoiceId, 'wav' | 'mp3'> = { girl: 'wav', boy: 'wav', sister: 'wav', milk: 'wav', tstudio: 'mp3' };

/** 효과음별 변형 파일 (여러 개면 무작위로 골라 반복감을 줄인다) */
const SFX_FILES: Record<SfxName, string[]> = {
  discard: ['discard1', 'discard2', 'discard3', 'discard4'],
  stick: ['stick1', 'stick2', 'stick3'],
  stickOut: ['stickout1', 'stickout2', 'stickout3', 'stickout4'],
  shuffle: ['shuffle'],
  dice: ['dice'],
  tiles: ['tiles'],
};

const base = (): string => import.meta.env?.BASE_URL || '/';

export const voiceUrl = (voice: VoiceId, line: VoiceLine): string => `${base()}sounds/voice/${voice}/${line}.${VOICE_EXT[voice]}`;

export function sfxUrl(name: SfxName, rand: () => number = Math.random): string {
  const files = SFX_FILES[name];
  return `${base()}sounds/sfx/${files[Math.floor(rand() * files.length)]!}.mp3`;
}

export const allSfxUrls = (): string[] => Object.values(SFX_FILES).flat().map((f) => `${base()}sounds/sfx/${f}.mp3`);

export const VOICE_LINES: readonly VoiceLine[] = ['chi', 'pon', 'kan', 'riichi', 'ron', 'tsumo'];
