import { describe, expect, it } from 'vitest';
import { DEFAULT_USER_SETTINGS, type UserSettings } from '@riichi/protocol';
import { type LocalSettings, SettingsSyncer, type SyncStatus, toLocalSettings, toUserSettings } from '../src/settings/accountSettings.js';
import { DEFAULT_PREFS } from '../src/settings/PrefsContext.js';

const L = (tile: TileSettings, prefs = DEFAULT_PREFS): LocalSettings => ({ tile, prefs: structuredClone(prefs) });
import type { TileSettings } from '../src/tiles/resolve.js';

const known = new Set(['a', 'b']);
const tick = () => new Promise((r) => setTimeout(r, 0));

function harness(serverStart: Partial<UserSettings> = {}, opts: { failGet?: boolean } = {}) {
  let server: UserSettings = { ...structuredClone(DEFAULT_USER_SETTINGS), ...serverStart };
  const puts: UserSettings[] = [];
  const applied: LocalSettings[] = [];
  const statuses: SyncStatus[] = [];
  let timer: (() => void) | null = null;
  let failPut = false;
  const syncer = new SettingsSyncer({
    get: async () => {
      if (opts.failGet) throw new Error('net');
      return structuredClone(server);
    },
    put: async (s) => {
      if (failPut) throw new Error('net');
      puts.push(structuredClone(s));
      server = structuredClone(s);
      return structuredClone(s);
    },
    apply: (t) => applied.push(t),
    knownIds: known,
    onStatus: (s) => statuses.push(s),
    setTimer: (_ms, cb) => {
      timer = cb;
      return () => { timer = null; };
    },
  });
  const fire = async () => {
    const t = timer;
    timer = null;
    t?.();
    await tick();
  };
  return { syncer, puts, applied, statuses, fire, hasTimer: () => timer !== null, setFailPut: (v: boolean) => { failPut = v; }, server: () => server };
}

describe('계정 설정 변환', () => {
  it('서버 → 화면: 모르는 커스텀 ID는 화면에서 뺌', () => {
    expect(toLocalSettings({ ...DEFAULT_USER_SETTINGS, tileTheme: 'black', customTiles: ['a', 'zz'], voice: 'milk' }, known))
      .toEqual({ tile: { theme: 'black', customEnabled: ['a'] }, prefs: { voice: 'milk', sound: DEFAULT_USER_SETTINGS.sound, discardHints: true } });
  });
  it('화면 → 서버: 모르는 커스텀 ID와 화료 연출은 보존', () => {
    const base: UserSettings = { ...DEFAULT_USER_SETTINGS, customTiles: ['a', 'zz'], ronEffect: { text: 'boom', sticker: null } };
    expect(toUserSettings(L({ theme: 'black', customEnabled: ['b'] }), base, known)).toEqual({ ...base, tileTheme: 'black', customTiles: ['b', 'zz'] });
  });
  it('보이스·소리도 계정에 저장', () => {
    const local = L({ theme: 'regular', customEnabled: [] }, { voice: 'boy', sound: { volume: 30, voices: false, effects: true }, discardHints: false });
    expect(toUserSettings(local, DEFAULT_USER_SETTINGS, known)).toMatchObject({ voice: 'boy', sound: { volume: 30, voices: false, effects: true } });
  });
});

describe('계정 설정 동기화', () => {
  it('로그인하면 계정 값을 화면에 적용하고, 그 값은 다시 보내지 않음', async () => {
    const h = harness({ tileTheme: 'black', customTiles: ['a'] });
    await h.syncer.start();
    expect(h.applied).toEqual([L({ theme: 'black', customEnabled: ['a'] })]);
    h.syncer.localChanged(h.applied[0]!); // 적용 직후 화면이 알려 오는 같은 값
    expect(h.hasTimer()).toBe(false);
    expect(h.statuses).toEqual(['loading', 'saved']);
  });

  it('불러오기 전의 화면 값(예전 브라우저 캐시)은 보내지 않음 — 계정 값이 기준', async () => {
    const h = harness({ tileTheme: 'black' });
    h.syncer.localChanged(L({ theme: 'regular', customEnabled: [] }));
    await h.syncer.start();
    expect(h.hasTimer()).toBe(false);
    expect(h.puts).toEqual([]);
  });

  it('바꾸면 잠시 모아서 한 번만 저장', async () => {
    const h = harness();
    await h.syncer.start();
    h.syncer.localChanged(L({ theme: 'black', customEnabled: [] }));
    h.syncer.localChanged(L({ theme: 'black', customEnabled: ['a'] }));
    expect(h.statuses.at(-1)).toBe('saving');
    await h.fire();
    expect(h.puts).toHaveLength(1);
    expect(h.puts[0]).toMatchObject({ tileTheme: 'black', customTiles: ['a'] });
    expect(h.statuses.at(-1)).toBe('saved');
  });

  it('원래 값으로 되돌리면 보내지 않음', async () => {
    const h = harness();
    await h.syncer.start();
    h.syncer.localChanged(L({ theme: 'regular', customEnabled: [] }));
    expect(h.hasTimer()).toBe(false);
  });

  it('저장 실패 시 오류 표시, 다음 변경 때 다시 저장', async () => {
    const h = harness();
    await h.syncer.start();
    h.setFailPut(true);
    h.syncer.localChanged(L({ theme: 'black', customEnabled: [] }));
    await h.fire();
    expect(h.statuses.at(-1)).toBe('error');
    h.setFailPut(false);
    h.syncer.localChanged(L({ theme: 'black', customEnabled: ['b'] }));
    await h.fire();
    expect(h.server()).toMatchObject({ tileTheme: 'black', customTiles: ['b'] });
    expect(h.statuses.at(-1)).toBe('saved');
  });

  it('불러오기에 실패하면 계정 값을 덮어쓰지 않음 (이 브라우저에만)', async () => {
    const h = harness({}, { failGet: true });
    await h.syncer.start();
    expect(h.statuses).toEqual(['loading', 'loadFailed']);
    h.syncer.localChanged(L({ theme: 'black', customEnabled: [] }));
    expect(h.hasTimer()).toBe(false);
    expect(h.puts).toEqual([]);
  });

  it('멈출 때(로그아웃·화면 종료) 모아 둔 변경은 바로 보냄', async () => {
    const h = harness();
    await h.syncer.start();
    h.syncer.localChanged(L({ theme: 'black', customEnabled: [] }));
    await h.syncer.stop();
    expect(h.puts).toHaveLength(1);
    h.syncer.localChanged(L({ theme: 'regular', customEnabled: [] }));
    expect(h.hasTimer()).toBe(false);
  });
});
