import type { UserSettings } from '@riichi/protocol';
import type { TileSettings, TileTheme } from '../tiles/resolve.js';
import type { Prefs } from './PrefsContext.js';

/**
 * 계정 설정(서버 /api/me/settings) ↔ 화면 설정 동기화 (docs/server-spec.md 9장).
 * - 로그인하면 계정 설정을 받아 화면에 적용(서버 값이 기준). localStorage는 다음 첫 화면을 위한 캐시로만 남는다.
 * - 화면에서 바꾸면 잠시 모아서(0.6초) 계정에 저장. 서버에서 받은 값을 적용한 것은 다시 보내지 않는다.
 * - 이 빌드가 모르는 커스텀 옵션 ID(다른 버전에서 켠 것)는 지우지 않고 그대로 보존한다.
 * - 화료 연출(ronEffect/tsumoEffect)은 아직 화면이 없으므로 서버 값을 그대로 유지한다.
 * - 화면 쪽 설정 = 패(TileSettings) + 보이스·소리(Prefs).
 */

export interface LocalSettings {
  tile: TileSettings;
  prefs: Prefs;
}

export type SyncStatus = 'loading' | 'saved' | 'saving' | 'error' | 'loadFailed';

export function toLocalSettings(s: UserSettings, knownIds: ReadonlySet<string>): LocalSettings {
  return {
    tile: { theme: s.tileTheme as TileTheme, customEnabled: s.customTiles.filter((id) => knownIds.has(id)) },
    prefs: { voice: s.voice, sound: { ...s.sound }, discardHints: s.discardHints },
  };
}

export function toUserSettings(local: LocalSettings, base: UserSettings, knownIds: ReadonlySet<string>): UserSettings {
  const unknownKept = base.customTiles.filter((id) => !knownIds.has(id));
  return {
    ...base,
    tileTheme: local.tile.theme,
    customTiles: [...new Set([...local.tile.customEnabled, ...unknownKept])],
    voice: local.prefs.voice,
    sound: { ...local.prefs.sound },
    discardHints: local.prefs.discardHints,
  };
}

const same = (a: UserSettings, b: UserSettings) => JSON.stringify(a) === JSON.stringify(b);

export interface SyncDeps {
  get(): Promise<UserSettings>;
  put(s: UserSettings): Promise<UserSettings>;
  /** 계정 설정을 화면에 적용 */
  apply(local: LocalSettings): void;
  knownIds: ReadonlySet<string>;
  onStatus(s: SyncStatus): void;
  setTimer(ms: number, cb: () => void): () => void;
  delayMs?: number;
}

export class SettingsSyncer {
  /** 서버가 확인해 준 마지막 값 */
  private server: UserSettings | null = null;
  /** 보내야 할 값 (없으면 null) */
  private pending: UserSettings | null = null;
  private cancelTimer: (() => void) | null = null;
  private inFlight = false;
  private stopped = false;

  constructor(private readonly deps: SyncDeps) {}

  async start(): Promise<void> {
    this.deps.onStatus('loading');
    try {
      const s = await this.deps.get();
      if (this.stopped) return;
      this.server = s;
      this.deps.apply(toLocalSettings(s, this.deps.knownIds));
      this.deps.onStatus('saved');
    } catch {
      // 불러오지 못하면 계정 값을 덮어쓰지 않도록 저장도 하지 않는다(이 브라우저에만 유지)
      if (!this.stopped) this.deps.onStatus('loadFailed');
    }
  }

  /** 화면 설정이 바뀔 때마다 호출 (서버 값을 적용한 직후의 호출은 차이가 없어 무시됨) */
  localChanged(local: LocalSettings): void {
    if (this.stopped || !this.server) return;
    const base = this.pending ?? this.server;
    const next = toUserSettings(local, base, this.deps.knownIds);
    if (same(next, base)) return;
    this.pending = next;
    this.deps.onStatus('saving');
    this.cancelTimer?.();
    this.cancelTimer = this.deps.setTimer(this.deps.delayMs ?? 600, () => void this.flush());
  }

  /** 모아 둔 변경을 지금 보낸다 */
  async flush(): Promise<void> {
    this.cancelTimer?.();
    this.cancelTimer = null;
    if (!this.pending || this.inFlight) return;
    const sending = this.pending;
    this.inFlight = true;
    try {
      const saved = await this.deps.put(sending);
      this.server = saved;
      if (this.pending === sending) this.pending = null;
      if (!this.stopped) this.deps.onStatus(this.pending ? 'saving' : 'saved');
    } catch {
      if (!this.stopped) this.deps.onStatus('error'); // 다음 변경 때 다시 보낸다
    } finally {
      this.inFlight = false;
    }
    // 보내는 동안 또 바뀌었으면 이어서
    if (this.pending && this.pending !== sending) await this.flush();
  }

  /** 로그아웃·화면 종료: 남은 변경은 보내고 멈춘다 */
  async stop(): Promise<void> {
    const flushing = this.flush();
    this.stopped = true;
    await flushing.catch(() => undefined);
  }
}
