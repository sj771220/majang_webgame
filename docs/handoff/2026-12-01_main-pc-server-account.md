# 인계서 — 2026-12-01 메인 PC(Windows): 서버 마무리 · 계정 설정 연결 · 전적/비밀번호 화면 · 임시 테이블 점검

이전 인계서: `2026-12-01_ui-login-lobby.md`(Mac — 로그인·대기실·개발자 모드·임시 테이블).
오늘 작업은 모두 **master에 합쳐 푸시**했고 dev에 배포했다(마지막 커밋 `84ac216` 이후 이 인계서 정리 커밋). 기능 브랜치 `feature/settings-sync`, `feature/account-screens`는 master에 합쳐진 상태(지워도 됨).

## 이어받기 전에

```bash
git pull
pnpm install
pnpm test        # 202개 통과 (Test Files 16개, 실패 0 확인 — 소리 파일이 없는 PC는 소리 파일 테스트 1개가 건너뜀)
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

## 추가 — 소리(발성 보이스·효과음) (같은 날 이어서, 브랜치 `feature/sound` → master)

- 제작자 요청: 다운받은 마작 보이스 세트(4종)를 인게임 설정 보이스로, **각자 고른 보이스가 상대 화면에서도 그 사람 목소리로**. 타패·점봉·기타 보이스는 T-STUDIO.
- **음원**: `packages/client/public/sounds/` — **저장소에 넣지 않음**(공개 저장소인데 보이스 세트 동봉 문서가 재배포·상업 이용 금지, T-STUDIO도 재배포 금지). 폴더 구조·받는 곳·조건은 그 폴더 `README.md`(이것만 커밋). 다른 PC에서는 직접 받아 넣어야 소리가 남(없으면 무음, 게임은 정상).
  - 보이스: 소녀(ロリ)·소년(ショタ)·언니(お姉さん)·밀크(みるく) = 보이스 세트 wav, 내레이터 = T-STUDIO mp3.
  - 효과음(T-STUDIO): 타패 4종(무작위), 리치봉 3종, 점봉 주고받기 4종, 패 섞기(국 시작), 패 소리(북 뽑기), 주사위(미사용).
- **프로토콜**: `VOICE_IDS`·`VoiceId`, 사용자 설정에 `voice`·`sound{volume, voices, effects}`, `RoomMember.voice`, C→S `voice` 메시지.
- **서버**: Worker가 접속 시 계정 설정의 보이스를 `x-user-voice`로 RoomDO에 전달 → 참가자 정보에 저장. `voice` 메시지로 게임 중 변경 → 대기실 목록·모두에게 update 재전송(roster 갱신). 테스트 2개.
- **클라이언트** `src/sound/`
  - `cues.ts`: 이벤트 → 소리(발성은 행동한 사람의 roster 보이스). `manifest.ts`: 파일 경로. `player.ts`: Web Audio, 처음 쓸 때 받아 디코딩, **사용자 입력 전에는 재생하지 않고 건너뜀**(밀렸다 한꺼번에 나는 것 방지, 막 깨우는 중이면 0.3초까지 대기). `useTableSounds.ts`: 게임 테이블에서 업데이트마다 재생, 늦게 나는 소리(점봉)는 다음 업데이트에 끊기지 않음.
  - `settings/PrefsContext.tsx`: 보이스·소리 설정(계정 동기화에 포함 — `LocalSettings = {tile, prefs}`).
  - 환경설정 창: 발성 보이스 5개 버튼(누르면 "론" 미리듣기), 음량 막대, 발성·효과음 켜기/끄기, 아래에 소리 출처.
  - 대기실(서버 대국): 접속·보이스 변경 때 `voice` 전송. 개발자 모드: 봇은 내 보이스와 겹치지 않는 보이스, 내 보이스 변경 즉시 반영.
- 검증: 테스트 202개(소리 6, 서버 보이스 2, 설정 1 추가 — 소리 파일 목록 테스트는 파일이 있는 PC에서만 실행), 브라우저에서 보이스 5종 미리듣기 재생·국 시작 섞는 소리·타패음 재생 확인(오디오 재생 호출을 가로채 확인), 보이스 설정 계정 저장 확인.
- 확인 못 한 것: 게임 중 퐁 발성을 브라우저에서 직접 — 브라우저 창이 숨겨져 타이머가 느려지는 바람에 선언 창이 시간 초과로 지나감(발성 선택 로직은 단위 테스트, 재생은 미리듣기로 확인). 여러 명 서버 대국에서 서로의 보이스가 들리는지(서버 전달은 단위 테스트).
- 알아둘 점: GitHub Actions 배포는 소리 파일이 없어 무음이 된다(`docs/deploy.md`). dev 배포는 이 PC에서 `pnpm deploy:dev`.
