import { type ReactNode, createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { CUSTOM_TILE_OPTIONS } from './customOptions.js';
import { type CustomTileOption, type TileSettings, type TileTheme, DEFAULT_TILE_SETTINGS, TILE_THEMES } from './resolve.js';

/**
 * 패 표시 설정 (테마, 켜진 커스텀 옵션).
 * 지금은 브라우저(localStorage)에 저장하고, 서버 단계에서 계정 설정으로 옮긴다.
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
  const value = useMemo(() => ({ settings, options, setTheme, setCustom }), [settings, options, setTheme, setCustom]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useTileSettings(): TileSettingsValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('TileSettingsProvider 밖에서 사용됨');
  return v;
}
