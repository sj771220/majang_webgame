import { type ReactNode, createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api.js';
import { useTileSettings } from '../tiles/index.js';
import { type LocalSettings, SettingsSyncer, type SyncStatus } from './accountSettings.js';
import { usePrefs } from './PrefsContext.js';

/**
 * 로그인한 동안 화면 설정(패·보이스·소리)을 계정 설정(/api/me/settings)과 동기화한다.
 * userId가 바뀌면(다른 계정 로그인) 새로 불러오고, 로그아웃하면(userId=null) 남은 변경을 보내고 멈춘다.
 */

const StatusCtx = createContext<SyncStatus | null>(null);

/** 계정 설정 동기화 상태 (로그인 전·동기화 밖이면 null = 이 브라우저에만 저장) */
export const useSettingsSyncStatus = (): SyncStatus | null => useContext(StatusCtx);

export function AccountSettingsSync({ userId, children }: { userId: string | null; children: ReactNode }) {
  const { settings: tile, options, replace: replaceTile } = useTileSettings();
  const { prefs, replace: replacePrefs } = usePrefs();
  const [status, setStatus] = useState<SyncStatus | null>(null);
  const syncer = useRef<SettingsSyncer | null>(null);

  useEffect(() => {
    if (!userId) {
      setStatus(null);
      return;
    }
    const s = new SettingsSyncer({
      get: api.getSettings,
      put: api.putSettings,
      apply: (local) => {
        replaceTile(local.tile);
        replacePrefs(local.prefs);
      },
      knownIds: new Set(options.map((o) => o.id)),
      onStatus: setStatus,
      setTimer: (ms, cb) => {
        const id = setTimeout(cb, ms);
        return () => clearTimeout(id);
      },
    });
    syncer.current = s;
    void s.start();
    return () => {
      syncer.current = null;
      void s.stop();
    };
  }, [userId, options, replaceTile, replacePrefs]);

  const local = useMemo<LocalSettings>(() => ({ tile, prefs }), [tile, prefs]);
  useEffect(() => {
    syncer.current?.localChanged(local);
  }, [local]);

  return <StatusCtx.Provider value={status}>{children}</StatusCtx.Provider>;
}
