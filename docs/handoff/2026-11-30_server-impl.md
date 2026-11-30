# 인계서 — 2026-11-30 서버 구현 1차 (메인 PC 작업분)

작성: 메인 PC(Windows)의 Claude Code 세션. 이전 인계서: `2026-11-30_server-spec.md`(스펙 작성).

## 이어받기 전에

```bash
git pull
pnpm install
pnpm test        # 142개 통과해야 정상
pnpm typecheck
```

서버를 로컬에서 띄우려면:

```bash
pnpm --filter @riichi/server db:migrate:local   # 처음 한 번 (로컬 D1 테이블 생성)
pnpm dev:server                                 # http://127.0.0.1:8787
node packages/server/scripts/smoke.mjs          # 다른 터미널에서, 19항목 통과해야 정상
```

## 한 일 (스펙 14장 1~5번)

- `packages/protocol`: 클라이언트↔서버 메시지 타입, C→S zod 검사(`parseClientMessage`), 행동의 자리는 서버가 접속자 자리로 강제(`toEngineAction`).
- `packages/server`:
  - `src/worker.ts` — HTTP 라우팅, 상태 변경 요청·WebSocket은 Origin 확인.
  - `src/auth.ts` — 가입·로그인·로그아웃·세션(쿠키 `sid`, D1에는 해시만)·실패 제한(ID·IP별 5분 10회).
  - `src/cryptoDo.ts` — **PBKDF2를 Durable Object에서 계산**. 측정 결과 10만 회 약 15ms라 무료 플랜 Worker CPU 10ms를 넘어서 스펙의 대비책을 적용.
  - `src/room/core.ts` — **RoomCore**: 방 로직 전부(대기실, 시작·자리 섞기, 엔진 진행, 행동 기록, 복구, 타이머 20초/5초, 끊김 자동 진행, 위장 지연, 국 결과 15초/전원 확인, 종료 기록). 런타임과 분리되어 있어 Node vitest로 테스트.
  - `src/room/do.ts` — RoomDO: 내장 SQLite(meta·actions), setTimeout 타이머, WebSocket을 RoomCore에 연결하는 껍데기.
  - `src/db.ts`, `src/room/stats.ts` — 게임 종료 시 D1 batch 기록, 전적 조회 API.
  - `migrations/0001_init.sql` — D1 스키마(스펙 9장 + `login_failures`).
  - `scripts/smoke.mjs` — 실제 HTTP·WebSocket 스모크 테스트.

## 스펙과 달라진 점 (스펙 문서에 반영함)

- Drizzle ORM 대신 SQL 직접 작성 + `wrangler d1 migrations`.
- `@cloudflare/vitest-pool-workers`는 vitest 4가 필요해 미사용 → RoomCore 단위 테스트 + 로컬 스모크 테스트로 대체.
- 연결 유지 핑(`setWebSocketAutoResponse`)은 Hibernation 전용이라 1차 구현에선 미사용.

## 검증

- 단위 테스트 16개(대기실, 시작, 정보 노출, 자리 위장 방지, 타이머, 국 결과 진행, 끊김·재접속, 복구, 위장 지연, 반장전 전체를 타이머만으로 진행, 전적 집계).
- 로컬 workerd 런타임 스모크 19항목 통과.
- 서버 강제 재시작 → 같은 사용자로 재로그인·재접속 → 진행 중 게임에 같은 자리로 복귀 확인.

## 남은 일

1. ~~프로필 사진(R2) 업로드·제공 (스펙 10장).~~ → 완료 (아래 "추가" 참고)
2. 배포: Cloudflare 계정에서 `wrangler d1 create riichi`, `wrangler.toml`의 `database_id` 교체, `COOKIE_SECURE = "true"`, `ALLOWED_ORIGINS`에 배포 주소 추가, GitHub Actions. **제작자의 Cloudflare 계정 로그인이 필요.**
3. 방 7일 보관 후 삭제(DO 알람).
4. 클라이언트 연결(로그인·대기실·게임 화면) — 디자인 이미지 대기. 개발 시 Vite 프록시로 `/api`를 8787로 넘기면 같은 출처가 되어 쿠키·Origin 설정이 단순해진다.
5. 사용자 설정을 `users.settings_json`에 저장하는 API (지금은 컬럼만 있음).

## 추가 — 프로필 사진 (같은 날 이어서)

- 제작자 결정: 공개 범위 = 주소를 아는 누구나, 자르기 = **가운데 기준 자동**, 기본 아바타 = 오픈 리소스의 일반적인 사람 아이콘(Google Material Icons `person`, Apache 2.0).
- 서버: `src/avatar.ts`(업로드·제공·삭제), `src/image.ts`(바이트로 형식 판정 — Cloudflare 의존 없음, Node 테스트 가능).
- 클라이언트: `src/avatar/upload.ts`(가운데 자르기·256 WebP 변환·업로드), `src/avatar/Avatar.tsx`(원형, 없거나 깨지면 기본 아이콘), `public/avatar/default.svg` + `LICENSE.txt`.
  - Windows는 파일 이름 대소문자를 구분하지 않으므로 같은 폴더에 `avatar.ts`/`Avatar.tsx`를 함께 두지 말 것(그래서 `upload.ts`).
- Vite 개발 서버에 `/api` → `127.0.0.1:8787` 프록시 추가(WebSocket 포함). 개발 중 클라이언트와 서버가 같은 출처가 된다.
- 검증: 테스트 146개, 스모크 30항목(SVG·형식 위장·200KB 초과 거부, 교체 시 예전 사진 삭제, 대기실 사진 주소 포함), 브라우저에서 가로 사진 가운데 자르기 → 256 WebP → 프록시 경유 업로드·표시 확인.
- 주의: 이번에 `pnpm test` 결과를 "Tests N passed"만 보고 넘어가다가, Cloudflare 전용 모듈을 불러오는 테스트 파일 하나가 **로드 실패로 빠진 것**을 놓칠 뻔했다. 결과 확인 시 `Test Files` 줄의 실패 수도 함께 볼 것.

## 추가 — 배포 준비 (같은 날 이어서)

- **Worker 하나가 화면 + API를 한 주소로 제공**(Workers 정적 리소스)으로 스펙 변경. Pages를 따로 쓰면 출처가 달라 로그인 쿠키가 전달되지 않기 때문.
  - `originAllowed`: 같은 출처는 항상 허용, 그 외는 `ALLOWED_ORIGINS`.
- `wrangler.toml`: 최상위 = 로컬 개발(`riichi-local`), `[env.dev]`(`riichi-dev`), `[env.production]`(`riichi`). 배포 환경은 `COOKIE_SECURE=true`, 클라이언트 빌드(`packages/client/dist`)를 정적 리소스로, `/api/*`만 Worker 코드, 나머지는 SPA(`/r/...` → index.html).
- 루트 스크립트: `pnpm build`, `pnpm deploy:dev`, `pnpm deploy:prod`.
- `.github/workflows/ci-deploy.yml`: 모든 push·PR에 타입 체크·테스트·빌드, `CF_AUTO_DEPLOY_DEV=true`면 master push 후 dev 자동 배포, 수동 실행으로 production.
- `docs/deploy.md`: 처음 자원 만들기(D1·R2), 배포, Actions 토큰·Secrets 설정, 문제 해결.
- 검증: dev/production `--dry-run` 묶음 정상(압축 약 148KB), dev 설정 그대로 로컬 실행 시 화면·SPA 경로·패 이미지 제공 + 같은 출처 스모크 30항목 통과.
- **남은 것(제작자 계정 필요)**: `npx wrangler login` → `wrangler d1 create riichi-dev`/`riichi` → `database_id`를 `wrangler.toml`에 반영 → R2 버킷 2개 생성 → `pnpm deploy:dev` → dev 스모크. Actions 자동 배포는 API 토큰·Secrets 설정 후.

## 추가 — 첫 배포 (같은 날 이어서)

- 제작자가 GitHub(`workflow` 권한)·Cloudflare 로그인, R2 활성화.
- 자원: D1 `riichi-dev`(ad13f7b8-…)·`riichi`(edd01803-…) 생성·마이그레이션, R2 버킷 2개.
- **dev 배포: https://riichi-dev.riichi-server.workers.dev** — 실주소 스모크 30항목 반복 통과. GitHub Actions 첫 실행 통과.
- 실배포에서 찾은 버그: 방 만든 사람보다 다른 참가자가 먼저 접속하면 방장이 바뀌던 문제 → 방장은 만든 사람 유지, 대기실이 비었을 때만 새로 들어온 사람이 방장. 단위 테스트 2개 추가.
- 남은 것: production 배포(화면 연결 후), Actions 자동 배포용 API 토큰·Secrets(docs/deploy.md), http→https 자동 전환은 workers.dev에서 안 됨(초대 링크는 https로).

## 추가 — 일괄 테스트·코드 점검 (같은 날 이어서)

- 상세는 `docs/server-spec.md` 15-1장. 요약: 위장 지연을 진짜 창과 같은 2단계 전송으로, 선언 창 응답·시간 초과는 본인에게만, 재시작 복구 15초 유예, 방장 없는 대기실 방지, 전적 기록 멱등·소형 batch·알람 재시도, 로그인 ID 10회/IP 30회·원자적 카운트·가입 제한, `__Host-sid`.
- 새 테스트: 방 서버 무작위 시험(`ROOM_FUZZ_GAMES`, 기본 6판), 전적 SQL을 Node 내장 SQLite + 실제 마이그레이션으로 실행(`test/db.test.ts`), 선언 창 정보 보호, 엔진 `previewUntilWindow`.
- 테스트용 훅 `RoomHooks.testWall`(첫 국 산패 지정)과 엔진 테스트 도우미 `stackWall`을 서버 테스트에서도 사용.
- 주의: `wrangler dev`를 강제 종료할 때는 workerd가 아니라 **부모 wrangler(npx) 프로세스**를 종료해야 다시 뜨지 않는다.
