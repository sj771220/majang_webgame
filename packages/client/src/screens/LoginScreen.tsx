import { useState, type FormEvent } from 'react';
import { ApiError, api, type User } from '../api.js';
import { Button, Field, Note, Paper, TableScatter } from '../ui/components.js';
import { Mascot, Scribble, type MascotMood } from '../ui/doodles.js';

/**
 * 로그인 (CLAUDE.md 4단계 로그인 화면)
 * - ID·PW 입력 + 회원가입 버튼. 실패하면 가입 화면으로 넘기지 않고 안내 문구만 표시.
 * - 초대 링크로 들어와도 항상 이 화면부터.
 */
export function LoginScreen({ invite, onLogin, onSignup }: { invite: { mode: 3 | 4 } | null; onLogin: (u: User) => void; onSignup: () => void }) {
  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pwFocus, setPwFocus] = useState(false);
  const [mood, setMood] = useState<{ m: MascotMood; n: number }>({ m: 'idle', n: 0 });

  const shownMood: MascotMood = mood.m === 'idle' && pwFocus ? 'peek' : mood.m;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!loginId || !password) {
      setError('아이디와 비밀번호를 입력해 주세요.');
      setMood((x) => ({ m: 'no', n: x.n + 1 }));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const user = await api.login(loginId, password);
      setMood((x) => ({ m: 'yay', n: x.n + 1 }));
      onLogin(user);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '로그인하지 못했습니다.');
      setMood((x) => ({ m: 'no', n: x.n + 1 }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="screen">
      <TableScatter />
      <Paper>
        <div style={{ display: 'flex', justifyContent: 'center', marginTop: -96, marginBottom: 4 }}>
          {/* key를 바꿔 같은 표정이 연속돼도 애니메이션을 다시 재생 */}
          <Mascot key={`${shownMood}-${mood.n}`} mood={shownMood} size={120} />
        </div>
        <h1 className="title">
          <span className="hl">리치 마작</span>
        </h1>
        <div style={{ display: 'flex', justifyContent: 'center' }}>
          <Scribble width={150} />
        </div>
        {invite && <p className="subtitle">{invite.mode}인 마작 방에 초대되었습니다.</p>}

        <form onSubmit={submit} style={{ display: 'grid', gap: 14, marginTop: 18 }} noValidate>
          <Field
            label="아이디"
            name="loginId"
            autoComplete="username"
            autoCapitalize="off"
            spellCheck={false}
            value={loginId}
            onChange={(e) => setLoginId(e.target.value)}
            onFocus={() => setMood((x) => ({ m: 'idle', n: x.n }))}
          />
          <Field
            label="비밀번호"
            name="password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            onFocus={() => {
              setPwFocus(true);
              setMood((x) => ({ m: 'idle', n: x.n }));
            }}
            onBlur={() => setPwFocus(false)}
          />
          {error && <Note error>{error}</Note>}
          <Button type="submit" color="red" block disabled={busy} style={{ marginTop: 6 }}>
            {busy ? '확인 중...' : '로그인'}
          </Button>
          <Button color="paper" block onClick={onSignup} disabled={busy}>
            회원가입
          </Button>
        </form>
      </Paper>
    </main>
  );
}
