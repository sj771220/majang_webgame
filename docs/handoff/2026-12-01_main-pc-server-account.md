# 인계서 — 2026-12-01 메인 PC(Windows): 서버 마무리 · 계정 설정 연결 · 전적/비밀번호 화면 · 임시 테이블 점검

이전 인계서: `2026-12-01_ui-login-lobby.md`(Mac — 로그인·대기실·개발자 모드·임시 테이블).
오늘 작업은 모두 **master에 합쳐 푸시**했고 dev에 배포했다(마지막 커밋 `84ac216` 이후 이 인계서 정리 커밋). 기능 브랜치 `feature/settings-sync`, `feature/account-screens`는 master에 합쳐진 상태(지워도 됨).

## 이어받기 전에

```bash
git pull
pnpm install
pnpm test        # 192개 통과 (Test Files 15개, 실패 0 확인)
pnpm typecheck
```

- D1 스키마 변경 없음(마이그레이션 추가 없음). 로컬 DB는 그대로 쓰면 된다.
- dev: https://riichi-dev.riichi-server.workers.dev — 실주소 스모크 통과, GitHub Actions CI 통과.
- 화면 확인 절차·버튼 확인용 시드 목록: `docs/testing.md`.

## 제작자 결정 (오늘)

- 방장 이탈 시 다음 참가자가 방장, 국 결과 화면 전원 확인 또는 15초 → **확정**.
- **리플레이는 만들지 않는다**(산패 시드 비공개).
- 움직임 연출 정도·장난스러운 문구 → **보류**.
- production 배포·Actions 자동 배포 토큰·개인 도메인·Hibernation → **아직 하지 않음**.
- 위 내용은 CLAUDE.md "확정된 운영 결정"과 `docs/server-spec.md` 13장에 기록.

## 한 일

### 1. 서버
- **사용자 설정 API** `GET`/`PUT /api/me/settings` (`packages/server/src/settings.ts`)
  - 형식: `@riichi/protocol`의 `userSettingsSchema` — `tileTheme`(`regular`|`black`), `customTiles`(옵션 ID 50개 이하), `ronEffect`/`tsumoEffect`(`{text, sticker}` 옵션 ID 또는 null).
  - 옵션 ID는 영문·숫자·`_`·`-` 1~40자(경로·HTML 불가). 모르는 항목 400, 4KB 초과 413, 빠진 항목은 기본값. 저장 값이 형식 변경으로 안 맞으면 그 항목만 기본값.
- **비밀번호 변경 API** `POST /api/me/password` — 로그인과 같은 ID별 시도 제한, 성공 시 그 계정의 모든 세션 삭제 + 지금 기기 새 세션.
- **방 7일 보관 후 삭제** (`RoomCore.expiresAt`/`shutdown`, `RoomDO` 알람)
  - 끝난 방: 종료 7일 뒤 / 시작 안 한 대기실: 생성 7일 뒤(`RoomMeta.createdAt`, 예전 방은 깨어난 시점부터) / 진행 중은 삭제 안 함.
  - D1 `rooms` 행 삭제(초대 링크 404) → 접속자에게 `room_closed`(코드 4000) → DO 저장소 비움. 전적은 남음.
  - 알람 하나로 전적 기록 재시도(1분)와 삭제를 관리. Worker는 WebSocket 연결 전에 D1에서 방을 확인(없으면 404).
  - 로컬 확인용 변수 `ROOM_RETENTION_MS`(배포 환경에는 없음).
- **관리자 비밀번호 초기화** `packages/server/scripts/reset-password.mjs` (사용법 `docs/deploy.md`)
  - `node scripts/reset-password.mjs <ID> --env local|dev|production [--yes]`, production은 `--yes` 필수. 16자 임시 비밀번호 표시, 세션·시도 기록 삭제.

### 2. 화면
- **환경설정 ↔ 계정 설정 연결** (`src/settings/accountSettings.ts`의 `SettingsSyncer`, `AccountSettingsSync.tsx`)
  - 로그인 시 계정 값 적용(계정 값이 기준, localStorage는 첫 화면용 캐시), 바꾸면 0.6초 모아 저장, 상태를 창 안내 문구로 표시. 불러오기 실패 시 계정 값을 덮어쓰지 않음. 모르는 커스텀 ID·화료 연출 값은 보존.
- **내 전적** `/me/stats` (`src/screens/StatsScreen.tsx`, `src/stats/`)
  - 4인/3인 전환, 판 수·1위율·화료율·방총율, 최근 20판 순위 그래프(점에 올리면 순위·점수·날짜, 표로 보기), 달성한 역.
  - 역 이름표 `packages/rules/src/yakuNames.ts`(`YAKU_NAMES`) — **yaku.ts에 역을 추가하면 여기도 추가**(`test/yakuNames.test.ts`가 잡음).
  - `StatsResponse` 타입을 `@riichi/protocol`로 옮김.
- **비밀번호 변경** `/me/password` (`src/screens/PasswordScreen.tsx`). 처음 화면 아래에 두 버튼 추가.
- **임시 테이블 버그 수정**: 유국·도중 유국 결과창에 공개 손패(텐파이한 사람·구종구패 선언자, 엔진 `result.hands`)가 안 나오던 문제.

## 검증

- 테스트 192개(오늘 +26: 설정 형식 4, 방 보관 3, 초기화 스크립트 3, 설정 동기화 9, 전적 계산 5, 역 이름표 2), 타입 체크·`pnpm build` 정상.
- 로컬 런타임 스모크(보관 기간 5초로 줄여 대기실 삭제까지), dev 실주소 스모크 통과(설정·비밀번호 변경 항목 추가됨).
- 로컬 DB에서 초기화 스크립트 실행 → 임시 비밀번호 로그인 확인.
- 브라우저(로컬 서버 + Vite):
  - 설정: 블랙 저장 → 브라우저 캐시를 일반으로 바꾸고 재로그인 → 블랙, 불필요한 저장 요청 없음.
  - 전적: 표본 데이터로 4인 화면·그래프 툴팁·표 보기·3인 빈 화면 확인(표본 데이터는 확인 후 로컬 DB에서 삭제).
  - 비밀번호 변경: 틀림 → 칸 아래 오류, 성공 → 새 비밀번호로만 로그인.
  - 개발자 모드 시드로 치·퐁·대명깡(영상패·도라 추가)·안깡(도라 즉시)·북(3인)·구종구패(선언자 손패 공개) 확인.
  - 서버 3인 대국을 남 3국 끝까지(시험 계정 2명은 입장 후 끊김 → 자동 쯔모기리) → 순위표 → 전적 1판 기록 → 전적 화면 표시.

## 확인 못 한 것 / 알아둘 점

- 론·가깡 버튼 화면: 쯔모기리만으로 나오는 시드를 못 찾음(같은 코드를 쓰는 쯔모·안깡은 확인, 엔진 테스트로는 검증됨).
- 유국 시 텐파이한 사람 손패 공개 화면: 구종구패 공개와 같은 코드라 화면으로는 따로 못 봄.
- 좁은 창(약 430px)에서 임시 테이블의 오른쪽 상대 이름표가 잘림 — 테이블은 PC 기준, 정식 디자인 때 맞춤.
- 로컬 DB에 시험 계정(`sync_…`, `bot_…`, `smoke_…`)이 남아 있음(로컬 전용, 지워도 무방). dev D1에도 스모크 계정(`smoke_…`)이 쌓임.

## 다음 작업 (제작자 자료 대기)

1. 게임 테이블 정식 디자인 — 디자인 이미지(최소 세트: 매트, 패 몸통 3종, 상대 손패 뒷면, 점수판 바탕).
2. 화료 연출 — 론·쯔모 이펙트 텍스트·스티커 목록(저장 구조는 준비됨: `ronEffect`/`tsumoEffect`).
3. 마스코트 — 로그인 화면 제목 위.
4. 패 커스텀 이미지 — 모든 작업 끝난 뒤.
5. 보류: 움직임 연출·장난 문구 / 아직 안 함: production 배포 이후 항목.
