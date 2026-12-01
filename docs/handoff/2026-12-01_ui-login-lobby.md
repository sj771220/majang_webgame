# 인계서 — 2026-12-01 디자인 분위기 확정 + 로그인·회원가입·대기실 화면 (Mac 작업분)

> 게임 타이틀은 **집구석 마작**(아래 "추가" 참고).

작성: Mac(다른 PC)의 Claude Code 세션. 이전 인계서: `2026-11-30_server-impl.md`(서버 1차 구현·dev 배포).
브랜치: **`feature/ui-login-lobby`** (master에는 아직 합치지 않음).

## 이어받기 전에

```bash
git fetch
git switch feature/ui-login-lobby
pnpm install          # 글꼴 패키지 @fontsource/gaegu 추가됨
pnpm test             # 162개 통과 (서버 작업 159 + 이번 3). Test Files 줄의 실패 수도 확인
pnpm typecheck
```

화면 확인(로컬):

```bash
pnpm --filter @riichi/server db:migrate:local   # 처음 한 번
pnpm dev:server                                 # 터미널 1 — http://127.0.0.1:8787
pnpm dev                                        # 터미널 2 — http://localhost:5173
```

## 디자인 분위기 (제작자가 고른 태그)

| 갈래 | 고른 태그 | 화면에 적용한 방식 |
|---|---|---|
| 분위기 | `playful` `goofy` `cheeky` `mahjong parlor` | 테이블에 흩어진 주사위·점봉·패 낙서 (마스코트는 제작자가 따로 전달 예정 — 아래 "추가" 참고) |
| 색 | `vivid pop` + `warm wood` | 바탕은 나무결 테이블, 포인트는 빨강·노랑·민트·파랑·분홍 원색 |
| 형태 | `doodle` + `chunky/rounded` | 삐뚤한 손그림 테두리의 종이 카드 + 테이프, 굵은 테두리·아래 그림자로 눌리는 두툼한 버튼 |
| 글자 | `handwritten` | Gaegu 700(OFL, `@fontsource/gaegu`로 프로젝트에 포함, 외부 CDN 없음) |
| 움직임 | 보류 | 지금은 기본만: 둥실·흔들·튀어나옴, 버튼 눌림. `prefers-reduced-motion`이면 전부 끔 |
| 문구 | 사무적으로 통일 | 존댓말 안내형. 장난스러운 문구는 나중에 따로 |
| 커스텀 노출 | 보류 | — |

CLAUDE.md 4단계에 같은 내용을 적어 두었다. 이후 화면(게임 테이블 등)도 이 기준을 따른다.

## 만든 화면과 흐름

- **로그인** (`/`, `/r/{초대토큰}` 모두 처음엔 이 화면 — 입장할 때마다 ID/PW 규칙)
  - 초대 링크로 들어오면 "N인 마작 방에 초대되었습니다." 표시(공개 API `/api/invites/{token}`).
  - 실패 문구는 서버 응답 그대로("ID 또는 비밀번호가 올바르지 않습니다."), 가입 화면으로 자동 전환하지 않음.
- **회원가입**: 아이디·비밀번호·비밀번호 확인·닉네임. 칸을 벗어날 때 검사(서버와 같은 규칙), 이미 있는 아이디(409)는 아이디 칸 아래에 표시. 가입하면 바로 로그인 상태.
- **처음 화면**(로그인 후, 초대 링크가 아닐 때): 프로필(사진 변경·삭제 — 기존 `avatar/upload.ts` 사용), 3인/4인 방 만들기, 로그아웃.
- **대기실** (`/r/{초대토큰}`): 초대 링크·복사 버튼, 자리 카드(사진·닉네임·방장 왕관·나 표시·연결 끊김 흐리게), 빈 자리 점선. 방장만 "게임 시작"(인원이 차야 켜짐), 나머지는 기다리는 안내. 4인은 좁은 화면(560px 이하)에서 2열.
- **게임 시작 후**: 게임 테이블 디자인 전이라 "게임 진행 중 / 게임 화면은 준비 중입니다." + 자리(동·남·서·북가)만 표시.
- `/gallery`: 기존 패 갤러리(개발 확인용)는 이 주소로 옮김.

## 파일

- `packages/client/src/ui/theme.css` — 색·나무 바탕·종이 카드·입력칸·버튼·움직임 (CSS 변수로 관리).
- `packages/client/src/ui/components.tsx` — `Button`(yellow·red·mint·blue·pink·paper·ghost), `Field`, `Paper`, `Note`, `TableScatter`.
- `packages/client/src/ui/doodles.tsx` — 낙서 SVG(별·반짝이·소용돌이·화살표·왕관·주사위·점봉·패·밑줄).
- `packages/client/src/api.ts` — HTTP API 호출, 가입 입력 규칙(서버 `auth.ts`와 동일).
- `packages/client/src/room/useRoom.ts` — 방 WebSocket: hello → lobby/update/gameOver 수신, 끊기면 재접속(최대 8회), 서버가 4000번으로 닫으면(가득 참·이미 시작) 중단.
- `packages/client/src/screens/` — `LoginScreen`, `SignupScreen`, `HomeScreen`, `LobbyScreen`.
- `packages/client/src/App.tsx` — 주소 기준 화면 전환(history API, 라이브러리 없음).
- `packages/client/test/validators.test.ts` — 가입 입력 규칙이 서버와 같은지.
- 의존성: `@fontsource/gaegu`, `@riichi/protocol`(메시지 타입·`PROTOCOL_VERSION`).

## 검증 (로컬 wrangler dev + Vite, 브라우저에서 직접 조작)

- 가입 입력 오류 표시 → 정상 가입 → 처음 화면.
- 3인 방 만들기 → 다른 탭 2개에서 초대 링크로 각각 가입·입장 → 대기실 실시간 갱신(1/3 → 3/3), 방장만 시작 가능 → 시작 후 자리 배정 화면.
- 빈 칸 로그인 → 오류 안내.
- 휴대폰 크기(375×812): 로그인, 4인 대기실 2열, 게임 진행 중 화면.
- 콘솔 오류 없음. `pnpm build` 정상(CSS 113KB, 글꼴은 쓰는 글자 묶음만 그때그때 받음).
- 참고: 같은 브라우저의 탭은 로그인 쿠키를 같이 쓰므로, 여러 명 시험은 탭마다 로그인한 직후 그 탭의 WebSocket이 붙은 상태를 유지하는 식으로 했다.

## 같이 고친 것

- CLAUDE.md 5단계의 "Cloudflare Pages + Worker" → "Worker(화면+API 한 주소)"로 수정(서버 작업 때 바뀐 구성과 맞춤).

## 남은 일

1. 이 브랜치를 master에 합칠지 결정(합치면 dev 배포 대상이 됨).
2. 게임 테이블 화면 — 이번 분위기 기준으로 디자인 진행.
3. 움직임(`bouncy`·`confetti` 등)·커스텀 노출 정도 태그 결정(보류 중).
4. 장난스러운 문구 적용(지금은 사무적 문구로 통일).
5. 전적 화면(API는 있음: `GET /api/users/me/stats?mode=3|4`).
6. 남은 문서 불일치: `docs/server-spec.md` 135줄 "(Pages에서 제공)", 13장 2·3번이 15장과 달리 "제안"으로 남아 있음.

## 추가 — 타이틀 변경, 임시 마스코트 제거 (같은 날 이어서)

- 제작자 결정: 게임 타이틀 **리치 마작 → 집구석 마작**. 로그인 화면 제목·브라우저 탭 제목(`index.html`) 변경, CLAUDE.md 맨 위에 타이틀 명시.
  - 코드·문서 안의 "리치 마작"이 규칙 이름(일본 리치 마작)을 뜻하는 곳은 그대로 둠.
- 처음에 넣었던 눈 달린 패 캐릭터(마스코트)는 제거. 제작자가 비슷한 느낌의 마스코트를 따로 전달할 예정이므로, 받으면 로그인 화면 제목 위 등에 넣는다. 그 전까지 임시 캐릭터는 넣지 않는다.
