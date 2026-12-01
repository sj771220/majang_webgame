import { type ReactNode, createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { DEFAULT_USER_SETTINGS, DEFAULT_VOICE, VOICE_IDS, type UserSettings, type VoiceId } from '@riichi/protocol';

/**
 * 패 외의 내 설정: 발성 보이스, 소리(음량·발성·효과음).
 * 로그인하면 계정 설정이 기준(AccountSettingsSync), localStorage는 다음에 열 때 첫 화면용 캐시.
 */

export type SoundPrefs = UserSettings['sound'];
export interface Prefs {
  voice: VoiceId;
  sound: SoundPrefs;
  /** 타패 힌트 미니 창 (손패에 마우스를 올리면 대기·예상 역) */
  discardHints: boolean;
}

const STORAGE_KEY = 'riichi.prefs';
export const DEFAULT_PREFS: Prefs = { voice: DEFAULT_VOICE, sound: { ...DEFAULT_USER_SETTINGS.sound }, discardHints: DEFAULT_USER_SETTINGS.discardHints };

export function normalizePrefs(raw: unknown): Prefs {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<Prefs>;
  const s = (r.sound && typeof r.sound === 'object' ? r.sound : {}) as Partial<SoundPrefs>;
  const vol = Number.isInteger(s.volume) && s.volume! >= 0 && s.volume! <= 100 ? s.volume! : DEFAULT_PREFS.sound.volume;
  return {
    voice: VOICE_IDS.includes(r.voice as VoiceId) ? (r.voice as VoiceId) : DEFAULT_PREFS.voice,
    discardHints: typeof r.discardHints === 'boolean' ? r.discardHints : DEFAULT_PREFS.discardHints,
    sound: {
      volume: vol,
      voices: typeof s.voices === 'boolean' ? s.voices : DEFAULT_PREFS.sound.voices,
      effects: typeof s.effects === 'boolean' ? s.effects : DEFAULT_PREFS.sound.effects,
    },
  };
}

function load(): Prefs {
  try {
    return normalizePrefs(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null'));
  } catch {
    return DEFAULT_PREFS;
  }
}

interface PrefsValue {
  prefs: Prefs;
  setVoice: (v: VoiceId) => void;
  setSound: (patch: Partial<SoundPrefs>) => void;
  setDiscardHints: (on: boolean) => void;
  /** 계정 설정을 받아 통째로 적용 */
  replace: (p: Prefs) => void;
}

const Ctx = createContext<PrefsValue | null>(null);

export function PrefsProvider({ children }: { children: ReactNode }) {
  const [prefs, setPrefs] = useState<Prefs>(load);
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
    } catch {
      // 저장소가 막힌 환경: 이번 세션 동안만
    }
  }, [prefs]);
  const setVoice = useCallback((voice: VoiceId) => setPrefs((p) => ({ ...p, voice })), []);
  const setSound = useCallback((patch: Partial<SoundPrefs>) => setPrefs((p) => ({ ...p, sound: { ...p.sound, ...patch } })), []);
  const setDiscardHints = useCallback((discardHints: boolean) => setPrefs((p) => ({ ...p, discardHints })), []);
  const replace = useCallback((p: Prefs) => setPrefs(normalizePrefs(p)), []);
  const value = useMemo(() => ({ prefs, setVoice, setSound, setDiscardHints, replace }), [prefs, setVoice, setSound, setDiscardHints, replace]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function usePrefs(): PrefsValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('PrefsProvider 밖에서 사용됨');
  return v;
}
