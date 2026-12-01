import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { TILE_THEMES, Tile, useTileSettings } from '../tiles/index.js';
import { Button, Paper } from '../ui/components.js';

const THEME_LABEL = { regular: '일반', black: '블랙' } as const;

/**
 * 환경설정 (대기실·게임 화면 공통).
 * - 지금 바꿀 수 있는 것: 패 스타일(일반/블랙), 패 커스텀 옵션 — 이 브라우저에 저장, 본인 화면에만 적용.
 * - 효과음·화료 연출은 자리만 만들어 둠(준비 중).
 * - 계정에 저장(users.settings_json)할지는 아직 미정(스펙 13장 4번) — 지금은 기존대로 브라우저 저장.
 */
export function SettingsDialog({ onClose }: { onClose: () => void }) {
  const { settings, options, setTheme, setCustom } = useTileSettings();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // 기울어진 종이 카드(transform) 안에서 열려도 화면 전체를 덮도록 body에 그린다
  return createPortal(
    <div className="overlay" role="dialog" aria-modal="true" aria-label="환경설정" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <Paper>
        <h2 className="title" style={{ fontSize: 36 }}>
          <span className="hl">환경설정</span>
        </h2>
        <p className="subtitle" style={{ fontSize: 16 }}>
          설정은 이 브라우저에 저장되며 본인 화면에만 적용됩니다.
        </p>

        <div className="settings-row" style={{ marginTop: 10 }}>
          <strong>패 스타일</strong>
          <div className="toggle-group">
            {TILE_THEMES.map((t) => (
              <Button key={t} small color={settings.theme === t ? 'red' : 'paper'} aria-pressed={settings.theme === t} onClick={() => setTheme(t)}>
                {THEME_LABEL[t]}
              </Button>
            ))}
            <span style={{ display: 'inline-flex', gap: 2, marginLeft: 6 }} aria-hidden>
              <Tile art="Man1" width={26} />
              <Tile art="Pin5-Dora" width={26} />
              <Tile art="Chun" width={26} />
            </span>
          </div>
        </div>

        <div className="settings-row">
          <strong>패 커스텀</strong>
          {options.length === 0 ? (
            <span className="muted" style={{ fontSize: 17 }}>
              등록된 커스텀 이미지가 없습니다.
            </span>
          ) : (
            options.map((o) => (
              <label key={o.id} className="check">
                <input type="checkbox" checked={settings.customEnabled.includes(o.id)} onChange={(e) => setCustom(o.id, e.target.checked)} />
                <span>{o.name}</span>
              </label>
            ))
          )}
        </div>

        <div className="settings-row">
          <strong>효과음</strong>
          <span className="muted" style={{ fontSize: 17 }}>
            준비 중입니다.
          </span>
        </div>

        <div className="settings-row" style={{ borderBottom: 'none' }}>
          <strong>화료 연출</strong>
          <span className="muted" style={{ fontSize: 17 }}>
            준비 중입니다.
          </span>
        </div>

        <Button block onClick={onClose} style={{ marginTop: 10 }}>
          닫기
        </Button>
      </Paper>
    </div>,
    document.body,
  );
}
