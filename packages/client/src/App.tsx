import { useCallback, useEffect, useState } from 'react';
import { api, type User } from './api.js';
import { DEV_TOOLS } from './devTools.js';
import { AccountSettingsSync } from './settings/AccountSettingsSync.js';
import { DevGameScreen } from './screens/DevGameScreen.js';
import { HomeScreen } from './screens/HomeScreen.js';
import { LobbyScreen } from './screens/LobbyScreen.js';
import { LoginScreen } from './screens/LoginScreen.js';
import { PasswordScreen } from './screens/PasswordScreen.js';
import { StatsScreen } from './screens/StatsScreen.js';
import { SignupScreen } from './screens/SignupScreen.js';
import { TileGallery } from './TileGallery.js';

/**
 * 화면 전환 (주소 기준, 라이브러리 없이 history API)
 * - /            : 로그인 → 처음 화면(프로필·방 만들기)
 * - /r/{token}   : 초대 링크. 로그인 → 대기실
 * - /dev/3, /dev/4 : 개발자 모드(나머지 참가자는 쯔모기리 봇). 로컬 개발·dev 배포에서만, 실서비스 빌드에서는 없음
 * - /me/stats, /me/password : 내 전적, 비밀번호 변경
 * - /gallery     : 패 이미지 확인 화면(개발용)
 * 입장할 때마다 ID/PW 로그인이 규칙이므로(CLAUDE.md), 새로 열면 항상 로그인 화면부터 시작한다.
 */

type Route = { name: 'home' } | { name: 'stats' } | { name: 'password' } | { name: 'invite'; token: string } | { name: 'gallery' } | { name: 'dev'; mode: 3 | 4 };

function parse(path: string): Route {
  const m = path.match(/^\/r\/([0-9a-f-]{36})\/?$/i);
  if (m) return { name: 'invite', token: m[1]!.toLowerCase() };
  if (path === '/gallery') return { name: 'gallery' };
  if (path === '/me/stats') return { name: 'stats' };
  if (path === '/me/password') return { name: 'password' };
  // 실서비스 빌드에서는 주소로 직접 들어와도 처음 화면으로
  if (DEV_TOOLS && (path === '/dev/3' || path === '/dev/4')) return { name: 'dev', mode: path === '/dev/3' ? 3 : 4 };
  return { name: 'home' };
}

export function App() {
  const [route, setRoute] = useState<Route>(() => parse(location.pathname));
  const [user, setUser] = useState<User | null>(null);
  const [signup, setSignup] = useState(false);
  const [invite, setInvite] = useState<{ mode: 3 | 4 } | null>(null);

  useEffect(() => {
    const onPop = () => setRoute(parse(location.pathname));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const go = useCallback((path: string) => {
    if (location.pathname + location.search !== path) history.pushState(null, '', path);
    setRoute(parse(path));
  }, []);

  // 초대 링크로 들어왔으면 로그인 화면에 어떤 방인지 표시 (공개 API)
  const inviteToken = route.name === 'invite' ? route.token : null;
  useEffect(() => {
    setInvite(null);
    if (!inviteToken) return;
    let alive = true;
    api.lookupInvite(inviteToken).then((r) => alive && setInvite({ mode: r.mode })).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [inviteToken]);

  // 로그인한 동안 패 설정 등을 계정 설정과 동기화 (기기를 바꿔도 유지)
  return <AccountSettingsSync userId={user?.id ?? null}>{renderRoute()}</AccountSettingsSync>;

  function renderRoute() {
    if (route.name === 'gallery') return <TileGallery />;

    if (!user) {
      return signup ? (
        <SignupScreen
          onBack={() => setSignup(false)}
          onDone={(u) => {
            setSignup(false);
            setUser(u);
          }}
        />
      ) : (
        <LoginScreen invite={invite} onLogin={setUser} onSignup={() => setSignup(true)} />
      );
    }

    if (route.name === 'dev') return <DevGameScreen key={route.mode} user={user} mode={route.mode} onExit={() => go('/')} />;

    if (route.name === 'stats') return <StatsScreen onBack={() => go('/')} />;
    if (route.name === 'password') return <PasswordScreen onBack={() => go('/')} />;

    if (route.name === 'invite') return <LobbyScreen key={route.token} user={user} inviteToken={route.token} onLeave={() => go('/')} />;

    return (
      <HomeScreen
        user={user}
        onUserChange={setUser}
        onEnterRoom={(token) => go(`/r/${token}`)}
        onDevGame={(mode) => go(`/dev/${mode}`)}
        onStats={() => go('/me/stats')}
        onPassword={() => go('/me/password')}
        onLogout={() => {
          setUser(null);
          go('/');
        }}
      />
    );
  }
}
