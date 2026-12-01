import { useEffect, useRef, useState, type ReactNode } from 'react';
import { PROTOCOL_VERSION, type RoomMember } from '@riichi/protocol';
import { ApiError, api, type User } from '../api.js';
import { Avatar } from '../avatar/index.js';
import { useRoom } from '../room/useRoom.js';
import { SettingsDialog } from '../settings/SettingsDialog.js';
import { GameTable } from '../table/GameTable.js';
import { Button, Note, Paper, TableScatter } from '../ui/components.js';
import { Crown, Scribble, Sparkle, TileDoodle } from '../ui/doodles.js';
import { usePrefs } from '../settings/PrefsContext.js';

const SEAT_WIND = ['동', '남', '서', '북'] as const;
const SLOT_COLORS = ['var(--pop-yellow)', 'var(--pop-mint)', 'var(--pop-pink)', 'var(--pop-blue)'];

/** 초대 링크(/r/{token})로 들어온 방의 대기실 */
export function LobbyScreen({ user, inviteToken, onLeave }: { user: User; inviteToken: string; onLeave: () => void }) {
  const [roomId, setRoomId] = useState<string | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    api
      .lookupInvite(inviteToken)
      .then((r) => alive && setRoomId(r.roomId))
      .catch((e) => alive && setLookupError(e instanceof ApiError ? e.message : '방 정보를 불러오지 못했습니다.'));
    return () => {
      alive = false;
    };
  }, [inviteToken]);

  const room = useRoom(roomId);
  // 내 보이스를 서버에 알림 (접속할 때마다·환경설정에서 바꿀 때마다 — 다른 사람 화면에서도 이 목소리로 재생)
  const { prefs } = usePrefs();
  useEffect(() => {
    if (room.conn === 'open') room.send({ v: PROTOCOL_VERSION, type: 'voice', voice: prefs.voice });
  }, [room.conn, prefs.voice, room.send]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const reqId = useRef(0);

  if (lookupError || room.error?.fatal) {
    return (
      <Shell>
        <h1 className="title" style={{ fontSize: 36 }}>
          입장할 수 없습니다
        </h1>
        <div style={{ margin: '18px 0' }}>
          <Note error>{lookupError ?? room.error?.message}</Note>
        </div>
        <Button block onClick={onLeave}>
          처음 화면으로
        </Button>
      </Shell>
    );
  }

  const lobby = room.lobby;
  if (!lobby) {
    return (
      <Shell>
        <p className="subtitle" style={{ fontSize: 24 }}>
          방에 들어가는 중...
        </p>
      </Shell>
    );
  }

  const isHost = lobby.hostUserId === user.id;
  const full = lobby.members.length === lobby.mode;
  const inviteUrl = `${location.origin}/r/${inviteToken}`;
  const slots: (RoomMember | null)[] = Array.from({ length: lobby.mode }, (_, i) => lobby.members[i] ?? null);

  if (lobby.status !== 'lobby' && room.update) {
    return (
      <GameTable
        data={room.update}
        gameOver={room.gameOver}
        onAction={(action) => room.send({ v: PROTOCOL_VERSION, type: 'action', reqId: ++reqId.current, action })}
        onReady={() => room.send({ v: PROTOCOL_VERSION, type: 'ready' })}
        onExit={onLeave}
      />
    );
  }

  if (lobby.status !== 'lobby') {
    // 게임 화면은 디자인 확정 후 연결 (CLAUDE.md 4단계). 지금은 자리 배정만 보여 준다.
    const bySeat = [...lobby.members].sort((a, b) => (a.seat ?? 9) - (b.seat ?? 9));
    return (
      <Shell wide>
        <h1 className="title" style={{ fontSize: 38 }}>
          <span className="hl">{lobby.status === 'finished' ? '게임 종료' : '게임 진행 중'}</span>
        </h1>
        <p className="subtitle">게임 화면은 준비 중입니다.</p>
        <div className={`seat-grid${lobby.mode === 4 ? ' four' : ''}`} style={{ marginTop: 20 }}>
          {bySeat.map((m) => (
            <MemberCard key={m.userId} m={m} host={false} me={m.userId === user.id} label={m.seat !== null ? `${SEAT_WIND[m.seat]}가` : undefined} color={SLOT_COLORS[m.seat ?? 0]!} />
          ))}
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 18 }}>
          <Button color="ghost" small onClick={onLeave}>
            나가기
          </Button>
        </div>
      </Shell>
    );
  }

  return (
    <Shell wide>
      <div style={{ position: 'absolute', top: 14, right: 18 }}>
        <Button small color="paper" onClick={() => setSettingsOpen(true)}>
          환경설정
        </Button>
      </div>
      {settingsOpen && <SettingsDialog onClose={() => setSettingsOpen(false)} />}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, marginTop: 26 }}>
        <TileDoodle pins={lobby.mode === 3 ? 3 : 2} size={44} className="wobble" />
        <h1 className="title" style={{ fontSize: 40 }}>
          <span className="hl">{lobby.mode}인 마작 대기실</span>
        </h1>
      </div>
      <div style={{ display: 'flex', justifyContent: 'center' }}>
        <Scribble width={200} color="var(--pop-mint)" />
      </div>

      <InviteBox url={inviteUrl} />

      <div className={`seat-grid${lobby.mode === 4 ? ' four' : ''}`} style={{ marginTop: 22 }}>
        {slots.map((m, i) =>
          m ? (
            <MemberCard key={m.userId} m={m} host={m.userId === lobby.hostUserId} me={m.userId === user.id} color={SLOT_COLORS[i]!} />
          ) : (
            <EmptySlot key={`empty-${i}`} />
          ),
        )}
      </div>

      <div style={{ marginTop: 20, display: 'grid', gap: 12 }}>
        {room.conn === 'reconnecting' && <Note>서버에 다시 연결하는 중입니다.</Note>}
        {room.error && !room.error.fatal && <Note error>{room.error.message}</Note>}
        {isHost ? (
          <>
            <Button color="red" block disabled={!full || room.conn !== 'open'} onClick={room.start}>
              게임 시작
            </Button>
            {!full && (
              <p className="muted" style={{ margin: 0, textAlign: 'center', fontSize: 18 }}>
                {lobby.mode}명이 모이면 시작할 수 있습니다. ({lobby.members.length}/{lobby.mode})
              </p>
            )}
          </>
        ) : (
          <Note>방장이 게임을 시작하기를 기다리는 중입니다. ({lobby.members.length}/{lobby.mode})</Note>
        )}
      </div>

      <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 14 }}>
        <Button color="ghost" small onClick={onLeave}>
          나가기
        </Button>
      </div>
    </Shell>
  );
}

function Shell({ children, wide }: { children: ReactNode; wide?: boolean | undefined }) {
  return (
    <main className="screen">
      <TableScatter />
      <Paper wide={wide}>{children}</Paper>
    </main>
  );
}

function InviteBox({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      // 클립보드 권한이 없으면 입력칸을 선택해 직접 복사하게 둔다
      (document.getElementById('invite-url') as HTMLInputElement | null)?.select();
      return;
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }
  return (
    <div style={{ marginTop: 16, display: 'grid', gap: 6 }}>
      <label htmlFor="invite-url" style={{ fontSize: 19 }}>
        초대 링크
      </label>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
        <div className="field" style={{ flex: 1, minWidth: 0 }}>
          <input id="invite-url" readOnly value={url} onFocus={(e) => e.currentTarget.select()} style={{ fontSize: 17 }} />
        </div>
        <Button small color="blue" onClick={copy} style={{ flex: 'none' }}>
          {copied ? '복사됨' : '링크 복사'}
        </Button>
      </div>
    </div>
  );
}

function MemberCard({ m, host, me, color, label }: { m: RoomMember; host: boolean; me: boolean; color: string; label?: string | undefined }) {
  return (
    <div
      className="pop-in"
      style={{
        position: 'relative',
        display: 'grid',
        justifyItems: 'center',
        gap: 6,
        padding: '18px 8px 14px',
        background: color,
        border: '3px solid var(--ink)',
        borderRadius: 'var(--wobbly)',
        boxShadow: '0 5px 0 var(--ink)',
        opacity: m.connected ? 1 : 0.55,
      }}
    >
      {host && <Crown size={38} className="wobble" style={{ position: 'absolute', top: -22, left: '50%', marginLeft: -19 }} />}
      {me && <Sparkle size={24} style={{ position: 'absolute', top: 6, right: 8 }} />}
      <div style={{ border: '3px solid var(--ink)', borderRadius: '50%', lineHeight: 0, background: '#fff' }}>
        <Avatar url={m.avatarUrl} size={68} alt={`${m.nickname} 프로필 사진`} />
      </div>
      <div style={{ fontSize: 22, lineHeight: 1.1, textAlign: 'center', overflowWrap: 'anywhere' }}>{m.nickname}</div>
      <div style={{ fontSize: 16 }}>
        {[label, host ? '방장' : null, me ? '나' : null, m.connected ? null : '연결 끊김'].filter(Boolean).join(' · ') || ' '}
      </div>
    </div>
  );
}

function EmptySlot() {
  return (
    <div
      style={{
        display: 'grid',
        justifyItems: 'center',
        alignContent: 'center',
        gap: 8,
        minHeight: 170,
        padding: 10,
        border: '3px dashed rgba(43,29,18,0.45)',
        borderRadius: 'var(--wobbly-2)',
        color: 'var(--ink-soft)',
      }}
    >
      <TileDoodle pins={1} size={46} className="float" style={{ opacity: 0.55 }} />
      <div style={{ fontSize: 19 }}>빈 자리</div>
    </div>
  );
}
