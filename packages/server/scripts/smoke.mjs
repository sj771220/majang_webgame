// 서버 스모크 테스트: 실제 HTTP·WebSocket으로 가입 → 방 생성 → 4명 입장 → 시작 → 타패 → 끊김/재접속 확인.
// 사용: (packages/server에서) wrangler dev 실행 후 `node scripts/smoke.mjs [기본주소]`
// 기본 주소 http://127.0.0.1:8787, Origin은 wrangler.toml ALLOWED_ORIGINS 중 하나여야 한다.

const BASE = process.argv[2] ?? 'http://127.0.0.1:8787';
const ORIGIN = process.env.SMOKE_ORIGIN ?? 'http://localhost:8787';
const V = 1;
const run = Math.random().toString(36).slice(2, 8);
let failures = 0;

const check = (cond, label) => {
  console.log(`${cond ? '✓' : '✗'} ${label}`);
  if (!cond) failures++;
};

async function api(path, { method = 'GET', body, cookie, origin = ORIGIN } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (cookie) headers.cookie = cookie;
  if (origin) headers.origin = origin;
  const res = await fetch(BASE + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const setCookie = res.headers.get('set-cookie');
  return { status: res.status, data: await res.json().catch(() => null), cookie: setCookie?.split(';')[0] ?? null };
}

function openWs(roomId, cookie, origin = ORIGIN) {
  const url = BASE.replace(/^http/, 'ws') + `/api/rooms/${roomId}/ws`;
  const ws = new WebSocket(url, { headers: { cookie, origin } });
  const box = { ws, messages: [], waiters: [] };
  ws.addEventListener('message', (e) => {
    const msg = JSON.parse(e.data);
    box.messages.push(msg);
    box.waiters = box.waiters.filter((w) => (w.pred(msg) ? (w.resolve(msg), false) : true));
  });
  box.next = (pred, ms = 5000) =>
    new Promise((resolve, reject) => {
      const found = box.messages.find(pred);
      if (found) return resolve(found);
      const t = setTimeout(() => reject(new Error('메시지 대기 시간 초과')), ms);
      box.waiters.push({ pred, resolve: (m) => (clearTimeout(t), resolve(m)) });
    });
  box.opened = new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  box.send = (o) => ws.send(JSON.stringify({ v: V, ...o }));
  return box;
}

async function main() {
  console.log(`대상: ${BASE} (Origin ${ORIGIN})`);
  check((await api('/api/health')).data?.ok === true, '헬스 체크');

  // --- 계정 ---
  const users = [];
  for (let i = 0; i < 4; i++) {
    const loginId = `smoke_${run}_${i}`;
    if (i === 0) users.firstFail = await api('/api/auth/login', { method: 'POST', body: { loginId, password: 'password123' } });
    const signup = await api('/api/auth/signup', { method: 'POST', body: { loginId, password: 'password123', nickname: `스모크${i}` } });
    if (i === 0) check(signup.status === 201 && /^(__Host-)?sid=/.test(signup.cookie ?? ''), `가입 + 세션 쿠키 (${signup.cookie?.split('=')[0]})`);
    users.push({ loginId, cookie: signup.cookie });
  }
  const wrong = await api('/api/auth/login', { method: 'POST', body: { loginId: users[0].loginId, password: 'wrong-password' } });
  check(wrong.status === 401, '틀린 비밀번호 거부');
  check(users.firstFail.status === 401 && users.firstFail.data?.error === 'invalid_credentials' && JSON.stringify(users.firstFail.data) === JSON.stringify(wrong.data),
    '없는 ID와 틀린 비밀번호는 같은 응답 (가입은 회원가입 버튼으로)');
  const login = await api('/api/auth/login', { method: 'POST', body: { loginId: users[0].loginId.toUpperCase(), password: 'password123' } });
  check(login.status === 200 && login.cookie, '로그인 (ID 대소문자 무시)');
  users[0].cookie = login.cookie;
  check((await api('/api/me', { cookie: users[0].cookie })).data?.user?.nickname === '스모크0', '내 정보');
  check((await api('/api/auth/signup', { method: 'POST', body: { loginId: users[1].loginId, password: 'password123', nickname: 'x' } })).status === 409, '중복 ID 거부');
  check((await api('/api/rooms', { method: 'POST', body: { mode: 4 }, cookie: users[0].cookie, origin: null })).status === 403, 'Origin 없는 요청 거부');

  // --- 프로필 사진 ---
  const PNG_1x1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
  const upload = async (body, cookie = users[0].cookie, type = 'image/png') => {
    const res = await fetch(BASE + '/api/me/avatar', { method: 'POST', headers: { cookie, origin: ORIGIN, 'content-type': type }, body });
    return { status: res.status, data: await res.json().catch(() => null) };
  };
  check((await upload(PNG_1x1, '')).status === 401, '사진 업로드는 로그인 필요');
  check((await upload(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), undefined, 'image/svg+xml')).status === 415, 'SVG 업로드 거부');
  check((await upload(Buffer.from('GIF89a........'), undefined, 'image/png')).status === 415, '형식 위장(PNG라고 속인 GIF) 거부');
  check((await upload(Buffer.concat([PNG_1x1, Buffer.alloc(210 * 1024)]))).status === 413, '200KB 초과 거부');
  const up1 = await upload(PNG_1x1);
  check(up1.status === 200 && up1.data?.avatarUrl?.startsWith('/api/avatars/'), '사진 업로드');
  const img = await fetch(BASE + up1.data.avatarUrl);
  const imgBytes = Buffer.from(await img.arrayBuffer());
  check(img.status === 200 && img.headers.get('content-type') === 'image/png' && img.headers.get('x-content-type-options') === 'nosniff' && imgBytes.equals(PNG_1x1),
    '사진 제공 (로그인 없이, 형식 고정·nosniff)');
  check((await api('/api/me', { cookie: users[0].cookie })).data?.user?.avatarUrl === up1.data.avatarUrl, '내 정보에 사진 주소');
  const up2 = await upload(PNG_1x1);
  check(up2.data?.avatarUrl !== up1.data.avatarUrl && (await fetch(BASE + up1.data.avatarUrl)).status === 404, '사진 교체 시 새 주소, 예전 사진 삭제');
  const del = await fetch(BASE + '/api/me/avatar', { method: 'DELETE', headers: { cookie: users[1].cookie, origin: ORIGIN } });
  check(del.status === 200 && (await api('/api/me', { cookie: users[1].cookie })).data?.user?.avatarUrl === null, '사진 없는 계정 삭제 요청도 정상');
  const badKeys = ['not-a-key.webp', '%2e%2e%2f%2e%2e%2fsecret', 'x/../../y.png'];
  const badStatuses = await Promise.all(badKeys.map(async (k) => (await fetch(BASE + '/api/avatars/' + k)).status));
  check(badStatuses.every((s) => s === 404), '잘못된 사진 키 거부');

  // --- 설정 ---
  const s0 = await api('/api/me/settings', { cookie: users[0].cookie });
  check(s0.status === 200 && s0.data?.settings?.tileTheme === 'regular' && s0.data.settings.customTiles.length === 0, '설정 조회 (처음엔 기본값)');
  const newSettings = {
    tileTheme: 'black', customTiles: ['smoke-opt'], ronEffect: { text: 'ron1', sticker: null }, tsumoEffect: { text: null, sticker: 'st1' },
    voice: 'milk', discardHints: false, sound: { volume: 40, voices: true, effects: false },
  };
  const sPut = await api('/api/me/settings', { method: 'PUT', body: newSettings, cookie: users[0].cookie });
  const sGet = await api('/api/me/settings', { cookie: users[0].cookie });
  // 보낸 항목만 비교 (설정 항목이 늘어나도 깨지지 않게)
  const savedOk = Object.entries(newSettings).every(([k, v]) => JSON.stringify(sGet.data?.settings?.[k]) === JSON.stringify(v));
  check(sPut.status === 200 && savedOk, '설정 저장 후 다시 조회하면 그대로');
  const sBad = await Promise.all([
    api('/api/me/settings', { method: 'PUT', body: { tileTheme: 'pink' }, cookie: users[0].cookie }),
    api('/api/me/settings', { method: 'PUT', body: { evil: '<script>' }, cookie: users[0].cookie }),
    api('/api/me/settings', { method: 'PUT', body: newSettings }),
    api('/api/me/settings', { method: 'PUT', body: newSettings, cookie: users[0].cookie, origin: 'https://evil.example' }),
  ]);
  check(sBad.map((r) => r.status).join() === '400,400,401,403', `잘못된 설정·비로그인·다른 출처 거부 (${sBad.map((r) => r.status).join()})`);
  check((await api('/api/me/settings', { cookie: users[1].cookie })).data?.settings?.tileTheme === 'regular', '설정은 계정별 (다른 계정에 영향 없음)');

  // --- 비밀번호 변경 (users[3]: 이후 방 입장에는 새 쿠키 사용) ---
  const other = await api('/api/auth/login', { method: 'POST', body: { loginId: users[3].loginId, password: 'password123' } });
  const pwWrong = await api('/api/me/password', { method: 'POST', body: { currentPassword: 'nope-nope', newPassword: 'newpassword1' }, cookie: users[3].cookie });
  check(pwWrong.status === 403, '비밀번호 변경: 현재 비밀번호가 틀리면 거부');
  const pwOk = await api('/api/me/password', { method: 'POST', body: { currentPassword: 'password123', newPassword: 'newpassword1' }, cookie: users[3].cookie });
  check(pwOk.status === 200 && pwOk.cookie, '비밀번호 변경 + 새 세션');
  check((await api('/api/me', { cookie: other.cookie })).status === 401 && (await api('/api/me', { cookie: users[3].cookie })).status === 401,
    '비밀번호 변경 시 다른 기기·예전 세션 모두 끊김');
  users[3].cookie = pwOk.cookie;
  check((await api('/api/me', { cookie: users[3].cookie })).status === 200, '변경한 기기는 새 세션으로 계속 로그인');
  const oldPw = await api('/api/auth/login', { method: 'POST', body: { loginId: users[3].loginId, password: 'password123' } });
  const newPw = await api('/api/auth/login', { method: 'POST', body: { loginId: users[3].loginId, password: 'newpassword1' } });
  check(oldPw.status === 401 && newPw.status === 200, '예전 비밀번호로는 로그인 불가, 새 비밀번호로 로그인');

  // --- 방 ---
  const room = await api('/api/rooms', { method: 'POST', body: { mode: 4 }, cookie: users[0].cookie });
  check(room.status === 201 && room.data?.inviteToken, '방 생성 + 초대 토큰');
  const invite = await api(`/api/invites/${room.data.inviteToken}`);
  check(invite.data?.roomId === room.data.roomId && invite.data?.status === 'lobby', '초대 링크 조회');
  const roomId = room.data.roomId;

  const evil = openWs(roomId, users[0].cookie, 'https://evil.example');
  const evilOpened = await evil.opened.then(() => true, () => false);
  check(!evilOpened, '다른 출처 WebSocket 거부');

  const socks = users.map((u) => openWs(roomId, u.cookie));
  await Promise.all(socks.map((s) => s.opened));
  const lobby = await socks[0].next((m) => m.type === 'lobby' && m.members.length === 4);
  check(lobby.members.length === 4 && lobby.hostUserId === lobby.you, '4명 대기실 입장, 방장 확인');
  const host = lobby.members.find((m) => m.userId === lobby.you);
  check(host.avatarUrl === up2.data.avatarUrl && lobby.members.filter((m) => m.avatarUrl === null).length === 3, '대기실 참가자 목록에 각자 사진 주소 (없으면 null)');

  socks[1].send({ type: 'start' });
  check((await socks[1].next((m) => m.type === 'error')).code === 'not_host', '방장이 아니면 시작 불가');
  socks[0].send({ type: 'start' });
  const updates = await Promise.all(socks.map((s) => s.next((m) => m.type === 'update')));
  check(updates.every((u) => u.view.self.hand.length >= 13), '전원 게임 시점 수신');
  check(updates.every((u) => !JSON.stringify(u).includes('"wall"')), '산패 정보 미전송');
  const dealerIdx = updates.findIndex((u) => u.view.seat === u.view.dealer);
  const dealer = socks[dealerIdx];
  const dv = updates[dealerIdx];
  check(dv.myDeadline && dv.myDeadline > Date.now() + 15000, `친 제한 시간 약 20초 (${Math.round((dv.myDeadline - Date.now()) / 1000)}초 남음)`);

  // --- 타패 ---
  const otherIdx = (dealerIdx + 1) % 4;
  const before = socks[otherIdx].messages.length;
  dealer.send({ type: 'action', reqId: 1, action: { type: 'discard', seat: 0, tile: dv.view.self.drawn } });
  const seen = await socks[otherIdx].next((m, i) => m.type === 'update' && m.events.some((e) => e.type === 'discard'), 7000);
  check(seen && socks[otherIdx].messages.length > before, '친 타패가 다른 사람에게 전달 (위장 지연 포함 최대 2초)');

  // --- 끊김 / 재접속 ---
  const victim = socks[otherIdx];
  victim.ws.close();
  await new Promise((r) => setTimeout(r, 500));
  const re = openWs(roomId, users[otherIdx].cookie);
  await re.opened;
  const back = await re.next((m) => m.type === 'update');
  check(back.view.seat === updates[otherIdx].view.seat, '재접속하면 같은 자리로 복귀');

  const stats = await api('/api/users/me/stats?mode=4', { cookie: users[0].cookie });
  check(stats.status === 200 && stats.data.games === 0, '전적 조회 (아직 0판)');

  [...socks, re].forEach((s) => { try { s.ws.close(); } catch {} });

  // --- 방 보관 기간 (로컬 전용: `wrangler dev --var ROOM_RETENTION_MS:5000` + SMOKE_RETENTION_MS=5000) ---
  const retention = Number(process.env.SMOKE_RETENTION_MS ?? 0);
  if (retention > 0) {
    const temp = await api('/api/rooms', { method: 'POST', body: { mode: 3 }, cookie: users[0].cookie });
    const waiting = openWs(temp.data.roomId, users[0].cookie);
    await waiting.opened;
    await waiting.next((m) => m.type === 'lobby');
    const closed = new Promise((resolve) => waiting.ws.addEventListener('close', (e) => resolve(e.code), { once: true }));
    await new Promise((r) => setTimeout(r, retention + 4000));
    const err = waiting.messages.find((m) => m.type === 'error');
    check(err?.code === 'room_closed' && (await closed) === 4000, '보관 기간이 지난 대기실: 접속 중인 사람에게 room_closed 후 끊김');
    check((await api(`/api/invites/${temp.data.inviteToken}`)).status === 404, '보관 기간이 지난 방의 초대 링크는 404');
    const late = openWs(temp.data.roomId, users[0].cookie);
    const lateOpened = await late.opened.then(() => true, () => false);
    check(!lateOpened, '삭제된 방에는 다시 접속할 수 없음');
    try { late.ws.close(); } catch {}
  }
  console.log(failures ? `\n실패 ${failures}건` : '\n모두 통과');
  process.exit(failures ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
