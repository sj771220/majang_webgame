# 인계서 — 2026-12-01 서버 남은 작업 마무리 (메인 PC, Windows)

이전 인계서: `2026-12-01_ui-login-lobby.md`(Mac — 로그인·대기실·개발자 모드·임시 테이블). 이 작업은 master에 직접 커밋.

## 이어받기 전에

```bash
git pull
pnpm install
pnpm test        # 192개 통과 (UI 작업 166 + 서버 10 + 설정 연결 9 + 전적·역 이름 7). Test Files 줄의 실패 수도 확인
pnpm typecheck
```

D1 스키마 변경은 없다(`users.settings_json` 컬럼은 처음부터 있었음) — 마이그레이션 추가 없음.

## 한 일

1. **사용자 설정 저장 API** — `GET`/`PUT /api/me/settings` (`packages/server/src/settings.ts`)
   - 형식은 `@riichi/protocol`의 `userSettingsSchema`: `tileTheme`(`regular`|`black`), `customTiles`(옵션 ID 배열, 50개 이하), `ronEffect`/`tsumoEffect`(`{text, sticker}` 옵션 ID 또는 null).
   - 옵션 ID는 영문·숫자·`_`·`-` 1~40자만(경로·HTML 불가). 모르는 항목은 400, 4KB 초과 413. 빠진 항목은 기본값.
   - 저장된 값이 나중에 형식이 바뀌어 맞지 않으면 그 항목만 기본값(`readStoredSettings`).
   - **화면은 아직 연결 안 됨**: Mac에서 만든 환경설정 창(`packages/client/src/settings/SettingsDialog.tsx`)은 localStorage에 저장한다. 로그인 후 서버 설정을 받아 적용하고, 바꿀 때 PUT하도록 연결하는 것이 다음 작업.
2. **비밀번호 변경** — `POST /api/me/password {currentPassword, newPassword}` (`auth.ts`)
   - 로그인과 같은 ID별 시도 제한(5분 10회) 공유. 성공하면 그 계정의 모든 세션 삭제 + 지금 기기에 새 세션 쿠키. 화면은 없음.
3. **방 7일 보관 후 삭제** — `RoomCore.expiresAt`/`shutdown`, `RoomDO` 알람
   - 끝난 방: 종료 7일 뒤. 시작 안 한 대기실: 생성 7일 뒤(`RoomMeta.createdAt` 추가, 예전 방은 깨어난 시점부터 7일). 진행 중은 삭제 안 함.
   - 삭제 = D1 `rooms` 행 삭제(초대 링크 404) → 접속자에게 `room_closed`(코드 4000) 후 끊기 → DO 저장소 비우기. 전적은 그대로.
   - 알람 하나로 전적 기록 재시도(1분)와 삭제를 함께 관리. 전적 기록이 남아 있으면 기록 후 삭제.
   - Worker의 방 WebSocket 연결 전에 D1 `rooms`를 확인해 없는 방은 404(삭제된 방·없는 ID로 객체를 깨우지 않음).
   - 프로토콜 `ErrorCode`에 `room_closed` 추가. 클라이언트 `useRoom`은 4000번 종료에서 재접속을 멈추므로 그대로 동작.
   - 로컬 확인용 변수 `ROOM_RETENTION_MS`(배포 환경에는 넣지 않음).
4. **관리자 비밀번호 초기화** — `packages/server/scripts/reset-password.mjs`, 사용법 `docs/deploy.md` "관리자: 비밀번호 초기화"
   - `node scripts/reset-password.mjs <ID> --env local|dev|production [--yes]` (packages/server에서). production은 `--yes` 필수.
   - 16자 임시 비밀번호를 서버와 같은 PBKDF2 형식으로 해시 → D1 갱신, 세션·시도 기록 삭제. wrangler를 셸 없이 직접 실행(Windows·Mac 공통).

## 검증

- 단위 테스트 +10: 설정 형식 4(`protocol.test.ts`), 방 보관 3(`room.test.ts`), 초기화 스크립트 3(`resetPassword.test.ts` — 스크립트 해시를 서버 `verifyPassword`로 검증, SQL을 실제 스키마에 실행, 잘못된 ID 거부).
- 로컬 런타임(`wrangler dev --var ROOM_RETENTION_MS:5000`) 스모크 전부 통과: 설정 조회·저장·거부(400·400·401·403)·계정별 분리, 비밀번호 변경(틀림 403, 성공 시 다른 세션 끊김, 예전 비밀번호 불가), 대기실 5초 뒤 삭제(room_closed, 초대 링크 404, 재접속 불가).
- 로컬 DB에서 초기화 스크립트 실행 → 임시 비밀번호로 로그인 200, 없는 ID는 오류, production `--yes` 없으면 거부.
- 스모크 스크립트에 설정·비밀번호 변경 항목 추가(dev에서도 실행), 보관 삭제 항목은 `SMOKE_RETENTION_MS`를 줄 때만(로컬 전용).

## 남은 일

1. ~~환경설정 창 ↔ 설정 API 연결~~ → 완료(아래 "추가"). 화료 연출 목록(텍스트·스티커)은 제작자 전달 대기.
2. ~~비밀번호 변경 화면~~ → 완료(아래).
3. 게임 테이블 정식 디자인(이미지 대기). ~~전적 화면~~ → 완료(아래).
4. production 배포, Actions 자동 배포 토큰, 개인 도메인, Hibernation — **제작자 지시로 아직 하지 않음**.
5. ~~스펙 13장 2·3번~~ → 제작자 확정(2026-12-01). 리플레이는 만들지 않음, 움직임 연출·장난 문구는 보류.

## 추가 — 환경설정 창을 계정 설정에 연결 (같은 날 이어서)

- `packages/client/src/settings/accountSettings.ts` — `SettingsSyncer`(화면 없는 동기화 로직, 테스트 대상) + 변환 함수.
- `packages/client/src/settings/AccountSettingsSync.tsx` — `App`을 감싸 로그인한 동안 동기화, 상태(`useSettingsSyncStatus`).
- 동작
  - 로그인하면 `GET /api/me/settings` → 화면에 적용(**계정 값이 기준**, 이 브라우저의 예전 값은 덮어씀). localStorage는 다음에 열 때 첫 화면용 캐시.
  - 바꾸면 0.6초 모아서 `PUT` 한 번. 계정에서 받은 값을 적용한 것은 다시 보내지 않음. 원래 값으로 되돌리면 보내지 않음.
  - 저장 실패 → 창에 "저장하지 못했습니다" 표시, 다음 변경 때 다시 저장. 불러오기 실패 → 계정 값을 덮어쓰지 않도록 저장도 안 함(이 브라우저에만).
  - 이 빌드가 모르는 커스텀 옵션 ID와 화료 연출 값은 지우지 않고 보존.
  - 로그아웃·다른 계정 로그인 시 동기화를 멈추고 새로 시작.
- `TileSettingsContext`에 `replace` 추가, 환경설정 창 안내 문구가 동기화 상태를 보여 줌.
- 검증: 단위 테스트 9개(`test/accountSettings.test.ts`), 브라우저(로컬 서버+Vite)에서 개발자 모드 환경설정 → 블랙 → 서버에 저장 확인 → 브라우저 캐시를 일반으로 바꾸고 다시 로그인 → 블랙 적용, 추가 PUT 없음, 콘솔 오류 없음.

## 추가 — 전적 화면·비밀번호 변경 화면·임시 테이블 점검 (같은 날 이어서, 브랜치 `feature/account-screens` → master)

- 제작자 결정: 방장 이탈·국 결과 15초 **확정**, **리플레이 없음**, 움직임 연출·장난 문구 보류, production 배포 이후 항목은 아직 불필요. CLAUDE.md "확정된 운영 결정"에 기록.
- **내 전적** `src/screens/StatsScreen.tsx`, 계산 `src/stats/statsView.ts`, 스타일 `src/stats/stats.css`
  - 4인/3인 전환, 판 수·1위율·화료율·방총율 칸, 최근 20판 순위 선 그래프(1위가 위, 점에 올리면 순위·점수·날짜, "표로 보기"), 달성한 역 표.
  - 역 ID → 이름: `packages/rules/src/yakuNames.ts`(`YAKU_NAMES`·`yakuName`). yaku.ts에 역을 추가하면 여기도 추가 — `test/yakuNames.test.ts`가 빠진 것을 잡는다.
  - 전적 응답 타입 `StatsResponse`를 `@riichi/protocol`로 옮김(서버·화면 공용).
- **비밀번호 변경** `src/screens/PasswordScreen.tsx` — 현재·새·새 확인, 틀리면 칸 아래 오류, 완료 시 "다른 기기의 로그인은 모두 해제" 안내.
- 처음 화면 아래에 **내 전적**·**비밀번호 변경** 버튼, 주소 `/me/stats`·`/me/password`.
- **임시 테이블 점검**(개발자 모드, 시드 목록은 `docs/testing.md` 3-3): 치·퐁·대명깡(영상패·도라 추가)·안깡(도라 즉시)·북(3인)·구종구패 정상.
  - **고친 것**: 유국 결과창에 공개 손패가 안 나오던 문제 — 엔진은 `result.hands`로 텐파이한 사람·구종구패 선언자의 손패를 주는데 화면이 화료 때만 손패를 그렸다. 이제 유국·도중 유국에서도 공개 손패를 표시.
  - 론·가깡은 쯔모기리만으로 나오는 시드가 없어 화면으로는 못 봄(같은 코드 경로).
- **서버 대국 끝까지**: 로컬 서버에서 3인 방(나 + 시험 계정 2명이 입장 후 연결 끊김 → 자동 쯔모기리)으로 남 3국까지 진행 → 게임 종료 순위표 → 전적 API에 1판 기록 → 전적 화면(3인) 표시 확인.
- 검증: 테스트 192개(전적 계산 5, 역 이름표 2 추가), 타입 체크·빌드 정상, 브라우저(426px 폭 창)에서 위 화면 모두 조작.
