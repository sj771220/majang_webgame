import { useEffect, useState } from 'react';
import type { User } from '../api.js';
import { LocalGame, type TableData } from '../room/localGame.js';
import { GameTable } from '../table/GameTable.js';
import { usePrefs } from '../settings/PrefsContext.js';

/**
 * 개발자 모드: 누르면 바로 게임 시작. 나만 직접 치고, 나머지 2~3명은 쯔모기리 봇.
 * 서버를 거치지 않으므로 전적에 기록되지 않는다.
 * 주소에 ?seed=시드&seat=자리(0부터)를 붙이면 같은 패로 다시 시작한다(화면 위에 표시된 값을 복사해 버그 재현).
 */
function devParams(mode: 3 | 4): { seed?: string; mySeat?: number } {
  const q = new URLSearchParams(location.search);
  const seed = q.get('seed')?.slice(0, 64) || undefined;
  const seat = Number(q.get('seat'));
  return { ...(seed ? { seed } : {}), ...(Number.isInteger(seat) && seat >= 0 && seat < mode && q.has('seat') ? { mySeat: seat } : {}) };
}
export function DevGameScreen({ user, mode, onExit }: { user: User; mode: 3 | 4; onExit: () => void }) {
  const { prefs } = usePrefs();
  const [game] = useState(() => new LocalGame({ mode, me: { userId: user.id, nickname: user.nickname, avatarUrl: user.avatarUrl, voice: prefs.voice }, ...devParams(mode) }));
  // 환경설정에서 보이스를 바꾸면 내 자리 보이스도 바로 바꿈
  useEffect(() => game.setMyVoice(prefs.voice), [game, prefs.voice]);
  const [data, setData] = useState<TableData | null>(null);

  useEffect(() => {
    const off = game.subscribe(setData);
    game.start();
    return () => {
      off();
      game.stop();
    };
  }, [game]);

  if (!data) return null;
  const standings = data.view.standings;
  return (
    <GameTable
      data={data}
      devMode
      devInfo={`seed=${game.seed}&seat=${game.seat}`}
      gameOver={data.view.phase === 'gameEnd' && standings ? { standings } : null}
      onAction={(a) => game.act(a)}
      onReady={() => game.ready()}
      onExit={onExit}
    />
  );
}
