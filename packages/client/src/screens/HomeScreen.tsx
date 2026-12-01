import { useRef, useState } from 'react';
import { ApiError, api, type User } from '../api.js';
import { DEV_TOOLS } from '../devTools.js';
import { Avatar, deleteAvatar, uploadAvatar } from '../avatar/index.js';
import { Button, Note, Paper, TableScatter } from '../ui/components.js';
import { Scribble, TileDoodle } from '../ui/doodles.js';
import { SettingsDialog } from '../settings/SettingsDialog.js';

/** 로그인 후 첫 화면: 내 프로필 + 방 만들기 */
export function HomeScreen({
  user,
  onUserChange,
  onEnterRoom,
  onDevGame,
  onStats,
  onPassword,
  onLogout,
}: {
  user: User;
  onUserChange: (u: User) => void;
  onEnterRoom: (inviteToken: string) => void;
  onDevGame: (mode: 3 | 4) => void;
  onStats: () => void;
  onPassword: () => void;
  onLogout: () => void;
}) {
  const [busy, setBusy] = useState<null | 'room' | 'photo' | 'logout'>(null);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  async function create(mode: 3 | 4) {
    setBusy('room');
    setError(null);
    try {
      const r = await api.createRoom(mode);
      onEnterRoom(r.inviteToken);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : '방을 만들지 못했습니다.');
      setBusy(null);
    }
  }

  async function onPickPhoto(file: File | undefined) {
    if (!file) return;
    setBusy('photo');
    setError(null);
    try {
      onUserChange({ ...user, avatarUrl: await uploadAvatar(file) });
    } catch (e) {
      setError(e instanceof Error ? e.message : '사진을 올리지 못했습니다.');
    } finally {
      setBusy(null);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function removePhoto() {
    setBusy('photo');
    setError(null);
    try {
      await deleteAvatar();
      onUserChange({ ...user, avatarUrl: null });
    } catch (e) {
      setError(e instanceof Error ? e.message : '사진을 지우지 못했습니다.');
    } finally {
      setBusy(null);
    }
  }

  async function logout() {
    setBusy('logout');
    await api.logout().catch(() => undefined);
    onLogout();
  }

  return (
    <main className="screen">
      <TableScatter />
      <Paper>
        {/* 프로필 */}
        <div style={{ display: 'flex', gap: 18, alignItems: 'center' }}>
          <div style={{ position: 'relative', flex: 'none' }}>
            <div style={{ border: '3px solid var(--ink)', borderRadius: '50%', boxShadow: '4px 5px 0 var(--ink)', lineHeight: 0, background: '#fff' }}>
              <Avatar url={user.avatarUrl} size={92} />
            </div>
          </div>
          <div style={{ minWidth: 0 }}>
            <div className="muted" style={{ fontSize: 17 }}>
              {user.loginId}
            </div>
            <div style={{ fontSize: 32, lineHeight: 1.05, overflowWrap: 'anywhere' }}>{user.nickname}</div>
            <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
              <Button small color="paper" disabled={busy !== null} onClick={() => fileRef.current?.click()}>
                {busy === 'photo' ? '처리 중...' : '사진 변경'}
              </Button>
              {user.avatarUrl && (
                <Button small color="paper" disabled={busy !== null} onClick={removePhoto}>
                  사진 삭제
                </Button>
              )}
              <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => onPickPhoto(e.target.files?.[0])} />
            </div>
          </div>
        </div>

        <div style={{ margin: '22px 0 6px', display: 'flex', alignItems: 'center', gap: 10 }}>
          <h2 className="section-title" style={{ margin: 0 }}>
            방 만들기
          </h2>
          <Scribble width={90} color="var(--pop-blue)" />
        </div>
        <p className="muted" style={{ margin: '0 0 14px', fontSize: 18 }}>
          방을 만들면 초대 링크가 생깁니다. 반장전 1회를 진행합니다.
        </p>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
          <Button color="mint" disabled={busy !== null} onClick={() => create(3)} style={{ flexDirection: 'column', padding: '14px 10px 16px' }}>
            <TileDoodle pins={3} size={46} />
            3인 마작
          </Button>
          <Button color="pink" disabled={busy !== null} onClick={() => create(4)} style={{ flexDirection: 'column', padding: '14px 10px 16px' }}>
            <TileDoodle pins={2} size={46} />
            4인 마작
          </Button>
          {/* 개발자 모드: 바로 시작, 나머지 참가자는 쯔모기리 봇 (서버·전적 기록 없음). 실서비스 빌드에서는 숨김 */}
          {DEV_TOOLS && (
            <>
              <Button small color="paper" disabled={busy !== null} onClick={() => onDevGame(3)}>
                3인 개발자 모드
              </Button>
              <Button small color="paper" disabled={busy !== null} onClick={() => onDevGame(4)}>
                4인 개발자 모드
              </Button>
            </>
          )}
        </div>

        {error && (
          <div style={{ marginTop: 14 }}>
            <Note error>{error}</Note>
          </div>
        )}

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 18 }}>
          <Button color="blue" small disabled={busy !== null} onClick={onStats}>
            내 전적
          </Button>
          <Button color="paper" small disabled={busy !== null} onClick={onPassword}>
            비밀번호 변경
          </Button>
          <Button color="paper" small disabled={busy !== null} onClick={() => setSettingsOpen(true)}>
            환경설정
          </Button>
          <span style={{ flex: 1 }} />
          <Button color="ghost" small disabled={busy !== null} onClick={logout}>
            로그아웃
          </Button>
        </div>
      </Paper>
      {settingsOpen && <SettingsDialog onClose={() => setSettingsOpen(false)} />}
    </main>
  );
}
