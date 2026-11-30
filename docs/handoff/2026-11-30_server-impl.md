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

1. 프로필 사진(R2) 업로드·제공 (스펙 10장).
2. 배포: Cloudflare 계정에서 `wrangler d1 create riichi`, `wrangler.toml`의 `database_id` 교체, `COOKIE_SECURE = "true"`, `ALLOWED_ORIGINS`에 배포 주소 추가, GitHub Actions. **제작자의 Cloudflare 계정 로그인이 필요.**
3. 방 7일 보관 후 삭제(DO 알람).
4. 클라이언트 연결(로그인·대기실·게임 화면) — 디자인 이미지 대기. 개발 시 Vite 프록시로 `/api`를 8787로 넘기면 같은 출처가 되어 쿠키·Origin 설정이 단순해진다.
5. 사용자 설정을 `users.settings_json`에 저장하는 API (지금은 컬럼만 있음).
