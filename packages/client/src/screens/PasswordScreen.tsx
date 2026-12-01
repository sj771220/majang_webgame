import { useState, type FormEvent } from 'react';
import { ApiError, api, validPassword } from '../api.js';
import { Button, Field, Note, Paper, TableScatter } from '../ui/components.js';

/**
 * 비밀번호 변경 (POST /api/me/password).
 * 관리자가 초기화해 준 임시 비밀번호를 받은 사람도 여기서 바꾼다. 바꾸면 다른 기기의 로그인은 모두 해제된다.
 */
export function PasswordScreen({ onBack }: { onBack: () => void }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [next2, setNext2] = useState('');
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [wrongCurrent, setWrongCurrent] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const errs = {
    current: !current ? '현재 비밀번호를 입력해 주세요.' : wrongCurrent === current ? '현재 비밀번호가 올바르지 않습니다.' : null,
    next: !validPassword(next) ? '8자 이상 입력해 주세요.' : next === current ? '현재 비밀번호와 다른 비밀번호를 입력해 주세요.' : null,
    next2: next2 !== next ? '비밀번호가 일치하지 않습니다.' : null,
  };
  const show = (k: keyof typeof errs) => (touched[k] ? errs[k] : null);
  const touch = (k: string) => setTouched((t) => ({ ...t, [k]: true }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setTouched({ current: true, next: true, next2: true });
    if (Object.values(errs).some(Boolean)) return;
    setBusy(true);
    setError(null);
    try {
      await api.changePassword(current, next);
      setDone(true);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'wrong_password') setWrongCurrent(current);
      else setError(err instanceof ApiError ? err.message : '비밀번호를 변경하지 못했습니다.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="screen">
      <TableScatter />
      <Paper tilt="right">
        <h1 className="title" style={{ fontSize: 40 }}>
          <span className="hl">비밀번호 변경</span>
        </h1>

        {done ? (
          <div style={{ display: 'grid', gap: 14, marginTop: 20 }}>
            <Note>비밀번호를 변경했습니다. 다른 기기의 로그인은 모두 해제되었습니다.</Note>
            <Button block onClick={onBack}>
              처음 화면으로
            </Button>
          </div>
        ) : (
          <form onSubmit={submit} style={{ display: 'grid', gap: 12, marginTop: 20 }} noValidate>
            <Field
              label="현재 비밀번호"
              name="current-password"
              type="password"
              autoComplete="current-password"
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
              onBlur={() => touch('current')}
              hint="임시 비밀번호를 받았다면 그 비밀번호"
              error={show('current')}
            />
            <Field
              label="새 비밀번호"
              name="new-password"
              type="password"
              autoComplete="new-password"
              value={next}
              onChange={(e) => setNext(e.target.value)}
              onBlur={() => touch('next')}
              hint="8자 이상"
              error={show('next')}
            />
            <Field
              label="새 비밀번호 확인"
              name="new-password2"
              type="password"
              autoComplete="new-password"
              value={next2}
              onChange={(e) => setNext2(e.target.value)}
              onBlur={() => touch('next2')}
              error={show('next2')}
            />
            {error && <Note error>{error}</Note>}
            <Button type="submit" color="red" block disabled={busy}>
              {busy ? '변경 중...' : '변경하기'}
            </Button>
            <Button color="paper" block disabled={busy} onClick={onBack}>
              돌아가기
            </Button>
          </form>
        )}
      </Paper>
    </main>
  );
}
