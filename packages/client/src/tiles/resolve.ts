import { BACK, type FaceName, type TileArt } from './catalog.js';

/**
 * 패 이미지 결정. 화면 코드는 반드시 이 함수를 거쳐 패 이미지를 얻는다.
 *
 *   우선순위: 켜진 커스텀 옵션(목록 뒤쪽 우선) > 기본 테마(일반/블랙)
 *
 * 결과는 겹쳐 그릴 레이어 목록이다 (아래 → 위).
 *   - 기본: [패 바탕(Front), 문양]
 *   - 커스텀 'face': [패 바탕(Front), 커스텀 문양]
 *   - 커스텀 'full': [커스텀 패 전체]
 *   - 뒷면: [Back]
 */

export type TileTheme = 'regular' | 'black';
export const TILE_THEMES: readonly TileTheme[] = ['regular', 'black'];

export interface CustomTileOption {
  id: string;
  name: string;
  description?: string;
  /** 'face' = 패 바탕 위 문양만 교체, 'full' = 패 전체 교체 */
  mode: 'face' | 'full';
  /** 바꿀 패 → public/tiles/custom/ 기준 상대 경로. 뒷면(Back)도 'full'로 교체 가능 */
  tiles: Partial<Record<TileArt, string>>;
  /** 적용할 테마 (생략 시 모든 테마) */
  themes?: readonly TileTheme[];
}

export interface TileSettings {
  theme: TileTheme;
  /** 켜진 커스텀 옵션 ID */
  customEnabled: readonly string[];
}

export const DEFAULT_TILE_SETTINGS: TileSettings = { theme: 'regular', customEnabled: [] };

export interface TileLayers {
  layers: string[];
  /** 적용된 커스텀 옵션 ID (없으면 null) */
  customId: string | null;
}

const base = (): string => (import.meta.env?.BASE_URL ?? '/').replace(/\/?$/, '/');
export const themeUrl = (theme: TileTheme, art: TileArt | 'Front'): string => `${base()}tiles/fluffy/${theme}/${art}.svg`;
export const customUrl = (path: string): string => `${base()}tiles/custom/${path.replace(/^\/+/, '')}`;

export function resolveTileImage(
  art: TileArt,
  settings: TileSettings,
  options: readonly CustomTileOption[],
): TileLayers {
  const { theme } = settings;
  for (let i = options.length - 1; i >= 0; i--) {
    const opt = options[i]!;
    if (!settings.customEnabled.includes(opt.id)) continue;
    if (opt.themes && !opt.themes.includes(theme)) continue;
    const path = opt.tiles[art];
    if (!path) continue;
    const url = customUrl(path);
    if (opt.mode === 'full' || art === BACK) return { layers: [url], customId: opt.id };
    return { layers: [themeUrl(theme, 'Front'), url], customId: opt.id };
  }
  if (art === BACK) return { layers: [themeUrl(theme, BACK)], customId: null };
  return { layers: [themeUrl(theme, 'Front'), themeUrl(theme, art as FaceName)], customId: null };
}
