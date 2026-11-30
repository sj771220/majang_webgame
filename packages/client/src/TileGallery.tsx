import { Avatar } from './avatar/index.js';
import { ALL_FACES, BACK, TILE_THEMES, Tile, useTileSettings } from './tiles/index.js';

const THEME_LABEL = { regular: '일반', black: '블랙' } as const;

/** 패 이미지 확인용 화면: 테마 전환 + 커스텀 옵션 켜기/끄기 */
export function TileGallery() {
  const { settings, options, setTheme, setCustom } = useTileSettings();
  return (
    <div style={{ padding: 24, display: 'grid', gap: 24 }}>
      <section style={panel}>
        <h2 style={h2}>패 스타일</h2>
        <div style={{ display: 'flex', gap: 8 }}>
          {TILE_THEMES.map((t) => (
            <button key={t} onClick={() => setTheme(t)} style={{ ...btn, ...(settings.theme === t ? btnOn : {}) }}>
              {THEME_LABEL[t]}
            </button>
          ))}
        </div>
        <h2 style={h2}>패 커스텀</h2>
        {options.length === 0 ? (
          <p style={{ margin: 0, opacity: 0.8 }}>등록된 커스텀 옵션이 없습니다. (customOptions.ts에 추가)</p>
        ) : (
          options.map((o) => (
            <label key={o.id} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input type="checkbox" checked={settings.customEnabled.includes(o.id)} onChange={(e) => setCustom(o.id, e.target.checked)} />
              <span>{o.name}</span>
              {o.description && <span style={{ opacity: 0.7 }}>— {o.description}</span>}
            </label>
          ))
        )}
      </section>

      <section style={panel}>
        <h2 style={h2}>손패 크기 (60px)</h2>
        <div style={row}>
          {ALL_FACES.map((f) => <Tile key={f} art={f} width={60} />)}
          <Tile art={BACK} width={60} />
        </div>
      </section>

      <section style={panel}>
        <h2 style={h2}>버림패 크기 (36px) · 옆으로 눕힘</h2>
        <div style={row}>
          {ALL_FACES.slice(0, 9).map((f) => <Tile key={f} art={f} width={36} />)}
          <Tile art="Chun" width={36} rotate={90} title="리치 선언패" />
          <Tile art="Pin5-Dora" width={36} rotate={90} />
        </div>
      </section>

      <section style={panel}>
        <h2 style={h2}>프로필 사진 (사진 없음 / 불러오기 실패 → 기본 아이콘)</h2>
        <div style={{ ...row, gap: 12, alignItems: 'center' }}>
          <Avatar url={null} size={64} />
          <Avatar url={null} size={40} />
          <Avatar url="/api/avatars/missing.webp" size={40} alt="깨진 주소" />
        </div>
      </section>
    </div>
  );
}

const panel = { background: 'rgba(0,0,0,0.25)', borderRadius: 12, padding: 16, display: 'grid', gap: 12 } as const;
const h2 = { margin: 0, fontSize: 16 } as const;
const row = { display: 'flex', flexWrap: 'wrap', gap: 4, alignItems: 'flex-end' } as const;
const btn = { padding: '6px 16px', borderRadius: 8, border: '1px solid #fff6', background: 'transparent', color: 'inherit', cursor: 'pointer' } as const;
const btnOn = { background: '#fff', color: '#14532d' } as const;
