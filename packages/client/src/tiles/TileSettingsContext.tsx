import { type ReactNode, createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { CUSTOM_TILE_OPTIONS } from './customOptions.js';
import { type CustomTileOption, type TileSettings, type TileTheme, DEFAULT_TILE_SETTINGS, TILE_THEMES } from './resolve.js';

/**
 * 패 표시 설정 (테마, 켜진 커스텀 옵션).
 * 로그인하면 계정 설정(서버)이 기준이 되고(settings/AccountSettingsSync), localStorage는 다음에 열 때 첫 화면용 캐시.
 */

const STORAGE_KEY = 'riichi.tileSettings';

function load(options: readonly CustomTileOption[]): TileSettings {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as Partial<TileSettings> | null;
    if (!raw) return DEFAULT_TILE_SETTINGS;
    const theme = TILE_THEMES.includes(raw.theme as TileTheme) ? (raw.theme as TileTheme) : DEFAULT_TILE_SETTINGS.theme;
    const known = new Set(options.map((o) => o.id));
    const customEnabled = (raw.customEnabled ?? []).filter((id) => known.has(id)); // 사라진 옵션은 무시
    return { theme, customEnabled };
  } catch {
    return DEFAULT_TILE_SETTINGS;
  }
}

interface TileSettingsValue {
  settings: TileSettings;
  options: readonly CustomTileOption[];
  setTheme: (theme: TileTheme) => void;
  setCustom: (id: string, enabled: boolean) => void;
  /** 계정 설정을 받아 통째로 적용 (모르는 커스텀 옵션은 무시) */
  replace: (settings: TileSettings) => void;
}

const Ctx = createContext<TileSettingsValue | null>(null);

export function TileSettingsProvider({ children, options = CUSTOM_TILE_OPTIONS }: { children: ReactNode; options?: readonly CustomTileOption[] }) {
  const [settings, setSettings] = useState<TileSettings>(() => load(options));
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // 저장소가 막힌 환경(사생활 보호 모드 등): 이번 세션 동안만 유지
    }
  }, [settings]);

  const setTheme = useCallback((theme: TileTheme) => setSettings((s) => ({ ...s, theme })), []);
  const setCustom = useCallback(
    (id: string, enabled: boolean) =>
      setSettings((s) => ({
        ...s,
        customEnabled: enabled ? [...new Set([...s.customEnabled, id])] : s.customEnabled.filter((x) => x !== id),
      })),
    [],
  );
  const replace = useCallback(
    (next: TileSettings) => {
      const known = new Set(options.map((o) => o.id));
      const theme = TILE_THEMES.includes(next.theme) ? next.theme : DEFAULT_TILE_SETTINGS.theme;
      setSettings({ theme, customEnabled: next.customEnabled.filter((id) => known.has(id)) });
    },
    [options],
  );
  const value = useMemo(() => ({ settings, options, setTheme, setCustom, replace }), [settings, options, setTheme, setCustom, replace]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useTileSettings(): TileSettingsValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('TileSettingsProvider 밖에서 사용됨');
  return v;
}
