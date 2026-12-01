import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { TILE_THEMES, Tile, useTileSettings } from '../tiles/index.js';
import { useSettingsSyncStatus } from './AccountSettingsSync.js';
import type { SyncStatus } from './accountSettings.js';
import { VOICE_IDS } from '@riichi/protocol';
import { usePrefs } from './PrefsContext.js';
import { VOICE_LABELS, sfxUrl, voiceUrl } from '../sound/manifest.js';
import { soundPlayer } from '../sound/player.js';
import { Button, Paper } from '../ui/components.js';

const THEME_LABEL = { regular: '일반', black: '블랙' } as const;

const SYNC_TEXT: Record<SyncStatus, string> = {
  loading: '계정 설정을 불러오는 중입니다.',
  saving: '계정에 저장하는 중입니다.',
  saved: '설정은 계정에 저장되며 본인 화면에만 적용됩니다.',
  error: '계정에 저장하지 못했습니다. 다음에 바꿀 때 다시 저장합니다.',
  loadFailed: '계정 설정을 불러오지 못해 이 브라우저에만 저장됩니다.',
};

/**
 * 환경설정 (대기실·게임 화면 공통).
 * - 지금 바꿀 수 있는 것: 패 스타일(일반/블랙), 패 커스텀 옵션 — 계정에 저장(기기를 바꿔도 유지), 본인 화면에만 적용.
 * - 발성 보이스(내가 울거나 화료할 때 모두에게 이 목소리로 들림), 음량·발성·효과음 켜기/끄기 — 계정에 저장.
 * - 화료 연출은 자리만 만들어 둠(준비 중).
 */
export function SettingsDialog({ onClose }: { onClose: () => void }) {
  const { settings, options, setTheme, setCustom } = useTileSettings();
  const sync = useSettingsSyncStatus();
  const { prefs, setVoice, setSound, setDiscardHints } = usePrefs();
  const vol = prefs.sound.volume / 100;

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
        <p className="subtitle" style={{ fontSize: 16 }} role="status">
          {sync ? SYNC_TEXT[sync] : '설정은 이 브라우저에 저장되며 본인 화면에만 적용됩니다.'}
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
          <strong>타패 힌트</strong>
          <label className="check">
            <input type="checkbox" checked={prefs.discardHints} onChange={(e) => setDiscardHints(e.target.checked)} />
            <span>손패에 마우스를 올리면 그 패를 버렸을 때의 대기패·예상 역을 보여 줍니다</span>
          </label>
        </div>

        <div className="settings-row">
          <strong>발성 보이스</strong>
          <span className="muted" style={{ fontSize: 16 }}>
            내가 퐁·치·깡·리치·론·쯔모를 할 때 다른 참가자에게도 이 목소리로 들립니다. 누르면 미리 들어 봅니다.
          </span>
          <div className="toggle-group">
            {VOICE_IDS.map((v) => (
              <Button
                key={v}
                small
                color={prefs.voice === v ? 'red' : 'paper'}
                aria-pressed={prefs.voice === v}
                onClick={() => {
                  setVoice(v);
                  void soundPlayer.play(voiceUrl(v, 'ron'), Math.max(vol, 0.3));
                }}
              >
                {VOICE_LABELS[v]}
              </Button>
            ))}
          </div>
        </div>

        <div className="settings-row">
          <strong>소리</strong>
          <label style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span>음량</span>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={prefs.sound.volume}
              aria-label="음량"
              onChange={(e) => setSound({ volume: Number(e.target.value) })}
              onPointerUp={() => void soundPlayer.play(sfxUrl('discard'), (prefs.sound.volume / 100) * 0.8)}
              style={{ flex: 1 }}
            />
            <span style={{ width: 40, textAlign: 'right' }}>{prefs.sound.volume}</span>
          </label>
          <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap' }}>
            <label className="check">
              <input type="checkbox" checked={prefs.sound.voices} onChange={(e) => setSound({ voices: e.target.checked })} />
              <span>발성 듣기</span>
            </label>
            <label className="check">
              <input type="checkbox" checked={prefs.sound.effects} onChange={(e) => setSound({ effects: e.target.checked })} />
              <span>효과음 듣기 (타패·점봉 등)</span>
            </label>
          </div>
        </div>

        <div className="settings-row" style={{ borderBottom: 'none' }}>
          <strong>화료 연출</strong>
          <span className="muted" style={{ fontSize: 17 }}>
            준비 중입니다.
          </span>
        </div>

        <p className="muted" style={{ fontSize: 14, margin: '8px 0 0' }}>
          소리 출처: 마작 보이스 세트(天川みるく) · 효과음·내레이터 보이스 T-STUDIO(tnosite.com)
        </p>

        <Button block onClick={onClose} style={{ marginTop: 10 }}>
          닫기
        </Button>
      </Paper>
    </div>,
    document.body,
  );
}
