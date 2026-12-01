import { useState, type FormEvent } from 'react';
import { ApiError, api, validLoginId, validNickname, validPassword, type User } from '../api.js';
import { Button, Field, Note, Paper, TableScatter } from '../ui/components.js';
import { Sparkle, Star } from '../ui/doodles.js';

/** 회원가입: ID·PW·PW 확인·닉네임 (CLAUDE.md 4단계). 가입하면 바로 로그인된다. */
export function SignupScreen({ onDone, onBack }: { onDone: (u: User) => void; onBack: () => void }) {
  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('');
  const [password2, setPassword2] = useState('');
  const [nickname, setNickname] = useState('');
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [idTaken, setIdTaken] = useState<string | null>(null);

  const errs = {
    loginId: !validLoginId(loginId) ? '영문·숫자·밑줄(_) 3~20자로 입력해 주세요.' : idTaken === loginId ? '이미 사용 중인 아이디입니다.' : null,
    password: !validPassword(password) ? '8자 이상 입력해 주세요.' : null,
    password2: password2 !== password ? '비밀번호가 일치하지 않습니다.' : null,
    nickname: !validNickname(nickname) ? '1~12자로 입력해 주세요.' : null,
  };
  const show = (k: keyof typeof errs) => (touched[k] ? errs[k] : null);
  const touch = (k: string) => setTouched((t) => ({ ...t, [k]: true }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setTouched({ loginId: true, password: true, password2: true, nickname: true });
    if (Object.values(errs).some(Boolean)) return;
    setBusy(true);
    setError(null);
    try {
      onDone(await api.signup(loginId, password, nickname.trim()));
    } catch (err) {
      if (err instanceof ApiError && err.code === 'login_id_taken') setIdTaken(loginId);
      else setError(err instanceof ApiError ? err.message : '가입하지 못했습니다.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="screen">
      <TableScatter />
      <Paper tilt="right">
        <Star size={42} className="wobble" style={{ position: 'absolute', top: 18, right: 26 }} />
        <Sparkle size={26} style={{ position: 'absolute', top: 54, right: 70 }} />
        <h1 className="title" style={{ fontSize: 40 }}>
          <span className="hl">회원가입</span>
        </h1>

        <form onSubmit={submit} style={{ display: 'grid', gap: 12, marginTop: 20 }} noValidate>
          <Field
            label="아이디"
            name="loginId"
            autoComplete="username"
            autoCapitalize="off"
            spellCheck={false}
            maxLength={20}
            value={loginId}
            onChange={(e) => setLoginId(e.target.value)}
            onBlur={() => touch('loginId')}
            hint="영문·숫자·밑줄(_) 3~20자"
            error={show('loginId')}
          />
          <Field
            label="비밀번호"
            name="password"
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            onBlur={() => touch('password')}
            hint="8자 이상"
            error={show('password')}
          />
          <Field
            label="비밀번호 확인"
            name="password2"
            type="password"
            autoComplete="new-password"
            value={password2}
            onChange={(e) => setPassword2(e.target.value)}
            onBlur={() => touch('password2')}
            error={show('password2')}
          />
          <Field
            label="닉네임"
            name="nickname"
            autoComplete="nickname"
            maxLength={12}
            value={nickname}
            onChange={(e) => setNickname(e.target.value)}
            onBlur={() => touch('nickname')}
            hint="1~12자, 게임에서 표시되는 이름"
            error={show('nickname')}
          />
          {error && <Note error>{error}</Note>}
          <Button type="submit" color="mint" block disabled={busy} style={{ marginTop: 6 }}>
            {busy ? '가입 중...' : '가입하기'}
          </Button>
          <Button color="ghost" block onClick={onBack} disabled={busy}>
            로그인 화면으로
          </Button>
        </form>
      </Paper>
    </main>
  );
}
