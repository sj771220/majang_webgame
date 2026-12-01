# 서버 스펙 (5단계) — Cloudflare 구성

작성 2026-11-30. 이 문서는 `CLAUDE.md`의 게임 규칙·룰 고정값·정보 노출 방지 원칙을 전제로 한다. 충돌하면 `CLAUDE.md`가 우선.
"결정 필요"로 표시한 항목은 제작자 확인 전까지 **제안값**으로 진행한다.

## 1. 범위

- 초대 링크 기반 방 생성, 3~4인 반장전 1회 진행, ID/PW 계정, 재접속, 제한 시간, 전적 기록·조회, 프로필 사진.
- 룰은 제작자 고정값(`makeConfig(3|4)` 기본값). 방 단위 룰 설정 없음.
- 서버가 판정의 유일한 주체(권한 서버). 클라이언트는 행동을 요청만 하고, 결과는 서버가 보낸 시점 데이터로만 그린다.

## 2. 구성

```
브라우저 (React — 빌드 결과를 Worker가 정적 리소스로 함께 제공)
   │  HTTPS (로그인·방 생성·전적 조회·사진 업로드)
   │  WebSocket (방 입장 후 게임 진행)
   ▼
Worker  (API 라우팅, 인증, 정적 리소스 제외)
   ├── RoomDO  (Durable Object, 방 1개 = 객체 1개, 게임 엔진 실행, 내장 SQLite에 행동 기록)
   ├── D1      (계정·세션·전적·역 통계)
   └── R2      (프로필 사진, 추후 사용자 업로드 이미지)
```

| 구성 요소 | 용도 | 비고 |
|---|---|---|
| Workers 정적 리소스 | 클라이언트 정적 배포 (Worker가 화면과 API를 한 주소로 제공) | 정적 리소스 요청 무료·무제한. 패 이미지(제작자 내장)도 여기서 제공. (변경: Pages를 따로 쓰면 출처가 달라 로그인 쿠키가 전달되지 않음 — docs/deploy.md) |
| Worker | HTTP API, WebSocket 업그레이드를 RoomDO로 넘김 | 무료 플랜은 호출당 CPU 10ms — 엔진·무거운 계산은 Worker에서 하지 않는다 |
| RoomDO | 방 상태, 엔진 `apply`, 타이머, 브로드캐스트 | 요청당 CPU 30초. 같은 방 처리가 한 곳에서 순서대로 실행됨 |
| D1 | users, sessions, games, 통계 | SQLite. 인덱스 갱신도 쓰기 행으로 계산됨 |
| R2 | 프로필 사진 | 무료 10GB, 내보내기 트래픽 무료 |

## 3. 패키지 구조

- `packages/protocol` (신규): 클라이언트↔서버 메시지 타입과 zod 스키마, 프로토콜 버전 상수. client·server가 함께 사용.
- `packages/server` (신규): Worker 진입점, RoomDO, CryptoDO, D1 접근(SQL 직접 작성 + `wrangler d1 migrations`), 인증.
  - 방 로직은 런타임과 분리된 `RoomCore`(`src/room/core.ts`)에 두고, `RoomDO`는 SQLite 저장소·타이머·WebSocket만 연결하는 껍데기. Node vitest로 RoomCore를 직접 테스트한다.
  - (변경) Drizzle ORM은 쓰지 않음: 테이블이 적고 쿼리가 단순해 SQL 직접 작성이 더 가볍다.
- 의존 방향: server → engine → rules, server → protocol, client → protocol·engine·rules. engine은 server·client에 의존하지 않는다(기존 원칙).
- 엔진은 Node 전용 기능을 쓰지 않으므로 Workers 런타임에서 그대로 실행된다(`structuredClone` 지원).

## 4. 계정·인증

- **입장할 때마다 ID/PW 입력**(공통 규칙 2). 초대 링크를 열면 항상 로그인 화면부터.
- 비밀번호 해시: WebCrypto PBKDF2-SHA256, 사용자별 16바이트 솔트, 반복 100,000회(Workers WebCrypto의 PBKDF2 상한). 저장 형식 `pbkdf2$100000$salt$hash`로 두어 나중에 방식 교체 가능.
  - 측정(2026-11-30, 메인 PC Node): PBKDF2 10만 회 약 15ms → 무료 플랜 Worker CPU 10ms 초과. **해시 계산은 `CryptoDO`(Durable Object, CPU 30초)에서 한다**(로그인 ID별 `idFromName`으로 분산, 상태 없음).
- 시도 제한 (검토 반영): 로그인 5분에 **ID별 10회·IP별 30회**(같은 공유기 여럿 고려), 횟수를 먼저 올리고 확인(동시 요청 우회 불가), 성공 시 그 ID 횟수 초기화. 가입은 IP별 1시간 10회. dev·로컬은 스모크 반복용으로 IP 한도를 환경 변수로 늘림.
- 세션: 32바이트 난수 토큰. D1에는 SHA-256 해시만 저장. 쿠키 `HttpOnly; Secure; SameSite=Lax`, 만료 24시간. 배포 환경 쿠키 이름은 `__Host-sid`(로컬 http는 `sid`). 만료 세션·시도 기록은 가끔 정리.
- 상태를 바꾸는 HTTP 요청(POST 등)과 WebSocket 업그레이드는 `Origin` 헤더를 확인한다.
- **가입 방식 (확정, 2026-11-30)**: 로그인 화면에 **회원가입 버튼**을 두고, 가입 화면(ID·PW·PW 확인·닉네임)에서 따로 가입한다. 로그인 실패 후 가입 화면으로 자동 전환하지 않는다.
  - 로그인 실패 응답은 없는 ID·틀린 비밀번호 구분 없이 `invalid_credentials` 하나(없는 ID도 같은 무게의 해시 계산을 거쳐 응답 시간으로도 구분 안 됨). 가입 시 중복 ID는 409로 알려 준다.
  - 제작자 확인 사항: 비밀번호 찾기 없음(잊으면 관리자가 DB에서 초기화), 초대 링크 없이도 가입 가능(방 입장은 초대 링크 필요), 가입 화면에서 ID 중복 여부가 드러나는 것은 허용, 세션 쿠키 24시간 유지 + 화면은 초대 링크로 들어오면 항상 로그인 화면부터.

## 5. 방 수명 주기

1. **생성**: 로그인한 사용자가 3마/4마를 골라 방 생성 → Worker가 `roomId`(UUID)와 초대 토큰(`crypto.randomUUID()`) 발급 → 초대 링크 `/r/{초대 토큰}`.
2. **대기실**: 링크로 들어와 로그인한 사람이 참가자로 등록. 인원(3 또는 4)이 차면 방장이 시작. 자리는 서버가 crypto 난수로 섞어 배정.
3. **진행**: RoomDO가 엔진으로 게임 진행(6장).
4. **종료**: `gameEnd` 후 결과를 D1에 기록(9장), 방은 결과 열람 전용으로 7일 보관 후 삭제.
5. **삭제 (구현, 2026-12-01)**: 끝난 방은 종료 7일 뒤, 시작하지 않은 대기실은 생성 7일 뒤 RoomDO 알람으로 삭제 — D1 `rooms` 행(초대 링크)을 지우고 객체 저장소를 비운다. 전적(`games`·`game_players`·통계)은 남는다. 접속 중이던 사람은 `room_closed`(코드 4000)로 끊기고, 이후 초대 링크는 404, 방 WebSocket은 Worker가 D1에서 방을 확인해 거부. 전적 기록이 남아 있으면(재시도 중) 기록이 끝난 뒤 삭제. 진행 중인 방은 삭제하지 않는다(끊겨도 자동 진행으로 끝나므로 끝난 뒤 7일).
- 참가자 목록은 시작 시 고정. 시작 후 새 사람은 들어올 수 없고, 참가자만 재접속 가능(공통 규칙 3).
- 방 객체 ID: `env.ROOM.idFromName(roomId)`. 초대 토큰 → roomId 매핑은 D1 `rooms` 테이블.
- **방장 이탈 (확정, 2026-12-01)**: 대기실에서 방장이 나가면 다음 참가자가 방장이 된다.

## 6. 게임 진행 (RoomDO)

행동 하나를 처리하는 순서:

1. 메시지 검사(zod) → 보낸 사람의 자리 확인.
2. `apply(state, action)` — 불가능한 행동은 엔진이 예외를 던지므로 그대로 거부 응답.
3. 행동을 SQLite `actions` 테이블에 1행 추가(8장).
4. 각 자리에 `eventsFor(events, seat)`와 `getView(state, seat)`만 전송. **원본 상태·다른 사람 손패·산패·시드는 절대 보내지 않는다.**
5. 위장 지연: `decoyDelayMs(prev, action, next, random)` — `random`은 `crypto.getRandomValues` 기반. 0이 아니면 그만큼 기다린 뒤 다음 단계.
6. 접속이 끊긴 자리가 행동할 차례면 `runDisconnected`로 자동 진행(결과도 기록·전송).
7. 타이머 재설정.

- **제한 시간**: 행동할 자리마다 `timeLimitMs(state, seat)`로 마감 시각을 정하고, 초과하면 `{ type: 'timeout', seat }` 적용. 선언 창에서는 선택지가 있는 자리마다 따로 잰다. 마감 시각은 시점 데이터와 함께 보내 클라이언트가 남은 시간을 표시.
  - 타이머 방식: 1차 구현은 메모리 타이머(`setTimeout`). 단순하고 쓰기 행이 늘지 않는다. 대신 게임 중에는 객체가 잠들지 않아 duration이 게임 시간만큼 든다(12장).
- **국 종료**: `roundEnd`에서 결과 화면 표시. **확정(2026-12-01)**: 모두 확인을 누르거나 15초가 지나면 서버가 `nextRound` 적용.
- **산패 시드**: 게임 생성 시 crypto 난수 128비트(16진수 문자열). 클라이언트에는 보내지 않는다(리플레이 기능은 만들지 않으므로 공개하지 않음).
- **접속 끊김**: WebSocket이 닫히면 `setConnected(false)` → 6번 자동 진행. 재접속해서 로그인하면 `setConnected(true)` 후 최신 시점 데이터 전송.

## 7. 실시간 프로토콜

- 연결: `GET /api/rooms/{roomId}/ws` (세션 쿠키로 인증, Worker가 확인 후 RoomDO로 전달).
- 모든 메시지는 JSON, 공통 필드 `v`(프로토콜 버전).

| 방향 | 종류 | 내용 |
|---|---|---|
| C→S | `hello` | 접속 직후. 서버는 대기실 상태 또는 최신 `view`로 응답 |
| C→S | `action` | `PlayerAction` 1개 + 클라이언트 요청 번호 |
| C→S | `ready` | 국 결과 확인(다음 국으로) |
| C→S | `start` | 방장만, 대기실에서 시작 |
| C→S | `voice` | 내 발성 보이스 변경(`VOICE_IDS`). 게임 중에도 바로 반영 — 대기실 목록·`update.roster`의 `voice`로 모두에게 전달 (2026-12-01) |
| S→C | `lobby` | 참가자 목록·방장·인원 |
| S→C | `update` | `seq`(서버 순번), `events`(eventsFor 결과), `view`(getView 결과), 행동별 마감 시각 |
| S→C | `error` | 거부 사유(불가능한 행동, 권한 없음 등) |
| S→C | `gameOver` | 최종 순위·점수 |

- 참가자 정보(`RoomMember`)에 `voice`(발성 보이스)가 들어 있다. 접속 시 Worker가 계정 설정(`users.settings_json`의 `voice`)을 `x-user-voice`로 넘기고, 클라이언트는 접속할 때마다 `voice` 메시지도 보낸다. 발성은 **행동한 사람의 보이스**로 각자 화면에서 재생(음량·켜기/끄기는 각자 설정).
- `seq`가 건너뛰면 클라이언트는 연결을 다시 맺어 최신 `view`를 받는다(애니메이션은 생략하고 화면만 맞춤).
- 연결 유지 핑: `setWebSocketAutoResponse`는 Hibernation WebSocket 전용이라 1차 구현(일반 WebSocket + 메모리 타이머)에서는 쓰지 않는다. Hibernation 전환 시 함께 적용.

## 8. 진행 중 게임 저장·복구 (RoomDO 내장 SQLite)

```
meta    (key TEXT PRIMARY KEY, value TEXT)        -- roomId, mode, seed, 참가자·자리, 방장, 상태
actions (seq INTEGER PRIMARY KEY, action TEXT, at INTEGER)
```

- 엔진은 같은 시드 + 같은 행동 순서면 결과가 같다(결정적). 그래서 상태 전체가 아니라 **시드와 행동 기록만 저장**한다.
- 기록 대상: 플레이어 행동, `nextRound`, `setConnected`, `timeout` — 상태를 바꾸는 행동 전부.
- 복구: 객체가 재시작되면 `createGame({ config, seed })` 후 `actions`를 순서대로 `apply`해 상태 재구성. 3마 반장전 행동 약 300~500개, 행동당 약 1ms → 1초 이내.
- 보조 키 인덱스를 만들지 않아 행동 1개 = 쓰기 1행.

## 9. D1 스키마 (제안)

```
users        (id PK, login_id UNIQUE, pw_hash, nickname, avatar_key, settings_json, created_at)
sessions     (token_hash PK, user_id, expires_at)
rooms        (id PK, invite_token UNIQUE, mode, host_user_id, status, created_at)
games        (id PK, room_id, mode, started_at, ended_at)
game_players (game_id, seat, user_id, final_score, rank, PRIMARY KEY(game_id, seat))
player_stats (user_id, mode, games, firsts, rounds, wins, deal_ins, PRIMARY KEY(user_id, mode))
yaku_stats   (user_id, mode, yaku_id, count, PRIMARY KEY(user_id, mode, yaku_id))
```

- `mode` = 3 또는 4. 전적은 3마/4마를 나눠 집계.
- 게임 종료 시 RoomDO가 국 결과를 모아 한 번에 기록(D1 batch):
  - 승률(1위율) = `firsts / games`
  - 화료율 = `wins / rounds`, 방총율 = `deal_ins / rounds` (`RoundResult.wins[].seat`·`from`으로 집계, 더블 론은 화료자마다)
  - 역 달성 횟수 = `yaku_stats` upsert(`wins[].score.yaku[].id`)
  - 최근 전적 그래프 = `game_players` ⋈ `games` 최근 20판(`ended_at` 인덱스)
- **사용자 설정 (구현, 2026-12-01)**: 패 테마·패 커스텀 옵션·화료 연출을 `users.settings_json`에 저장해 기기를 바꿔도 유지. 형식은 `@riichi/protocol`의 `userSettingsSchema`(옵션 ID만 저장, 모르는 항목 거부, 4KB 이하). 저장된 값이 형식 변경으로 맞지 않으면 그 항목만 기본값.

## 10. 이미지

- 패 이미지: 제작자만 프로젝트에 내장(Worker 정적 자원으로 제공). 사용자 선택은 옵션 ID로 저장하고 본인 화면에만 적용.
- 프로필 사진 (확정, 2026-11-30): 계정당 1장.
  - 브라우저에서 **가운데 기준 정사각형 자동 자르기** → 256×256 WebP(용량 초과 시 화질 낮춰 재시도). 캔버스에 다시 그려 촬영 위치 등 메타데이터 제거.
  - `POST /api/me/avatar`(로그인 필수, 본문 = 이미지 바이트): 파일 앞부분 바이트로 PNG·JPEG·WebP 판정, 200KB 이하, SVG 거부 → R2 `avatars/{userId}/{난수}.{확장자}` 저장, `users.avatar_key` 갱신, 예전 사진 삭제. `DELETE /api/me/avatar`로 삭제.
  - `GET /api/avatars/{userId}/{난수}.{확장자}`: **주소를 아는 누구나** 볼 수 있음(난수 포함이라 사실상 같이 게임한 사람만 앎). 저장 시 판정한 형식만 붙이고 `nosniff`, 1년 캐시(바꿀 때마다 새 주소).
  - 표시: `/api/me`, 대기실 참가자·게임 자리 정보에 사진 주소 포함. 사진이 없거나 불러오지 못하면 **기본 사람 아이콘**(Google Material Icons `person`, Apache 2.0 — `packages/client/public/avatar/`). 게임 중 사진 변경은 다음 접속부터 반영.
- 추후 사용자 업로드 연출 이미지(지금은 구현 안 함): 같은 업로드 경로를 쓰되 SVG는 스크립트 제거 또는 PNG/WebP 변환, 본인 화면에만 적용.

## 11. 개발·배포

- 로컬: `wrangler dev`(Miniflare)로 Worker·DO·D1·R2를 로컬에서 함께 실행.
- 테스트: vitest 유지. `@cloudflare/vitest-pool-workers`는 vitest 4 이상이 필요해(현재 2) 쓰지 않고, 방 로직은 `RoomCore` 단위 테스트(가짜 시계·저장소·연결), Worker·DO는 `wrangler dev` + `scripts/smoke.mjs`(실제 HTTP·WebSocket)로 확인한다.
- 배포: GitHub Actions에서 `wrangler deploy`. 환경은 `dev`/`prod` 두 개, 비밀값은 `wrangler secret`.
- 주소: 우선 `*.pages.dev`·`*.workers.dev` 무료 주소, 필요하면 개인 도메인 연결.
- 오류 추적: Workers 로그 + (선택) Sentry 무료 플랜.

## 12. 용량·비용 추정

### 측정값 (엔진으로 봇 대국을 돌려 측정, 2026-11-30)

| | 3마 반장전 | 4마 반장전 |
|---|---|---|
| 행동 수(= 저장 행) | 약 300 | 약 620 |
| 국 수 | 약 8 | 약 10 |
| 엔진 처리 1회(apply + 전원 시점 생성) | 약 1ms (최대 3ms) | 약 1ms (최대 2ms) |

사람 대국은 국이 더 길 수 있어 아래 계산은 **3마 판당 500행, 실제 소요 45분**으로 잡았다(4마는 900행, 60분).

### 무료 플랜 — 하루 몇 판?

| 한도(하루) | 판당 사용량(3마) | 3마 가능 판수 | 4마 가능 판수 |
|---|---|---|---|
| DO SQLite 쓰기 100,000행 | 약 520행(행동 500 + 메타) | **약 190판** | 약 110판 |
| DO duration 13,000 GB-s | 45분 × 128MB = 약 346 GB-s | **약 37판** | 약 28판 |
| DO 요청 100,000건 | 약 30건(접속 + 수신 메시지 20:1) | 3,000판 이상 | 2,000판 이상 |
| D1 쓰기 100,000행 | 약 70행(인덱스 포함) | 1,400판 이상 | 1,000판 이상 |
| Worker 요청 100,000건 | 약 150건 | 600판 이상 | 450판 이상 |

- 행 쓰기 10만 개만 보면 3마 하루 약 190판이지만, **실제 한도는 duration**이다. 메모리 타이머 방식이면 게임 중 객체가 잠들지 않아 판당 45분 × 128MB가 그대로 계산되므로 **3마 하루 약 37~56판**(판 길이 45~30분 기준), 4마는 약 28판.
- 개인·지인용으로는 충분하다. 다만 무료 플랜은 한도를 넘으면 **그날 남은 시간 동안 요청이 실패**하므로(요금이 붙는 대신 막힘), 한도 근처에서는 게임 도중 끊길 수 있다.
- duration을 줄이는 방법(필요할 때만): 타이머를 DO 알람(`setAlarm`)으로 바꾸고 WebSocket Hibernation을 쓰면 메시지 사이 대기 시간에 과금되지 않는다. 대신 알람 설정도 쓰기 1행이라 판당 쓰기가 약 2배(약 1,000행) → 무료 기준 3마 하루 약 100판, 깨어날 때마다 상태 복구(8장) 비용이 생긴다.

### 유료 플랜 (Workers Paid, 개인용) — 월 최소 $5 (약 7천 원)

기업용 계약이 아니라 계정에 붙이는 개인 유료 플랜이다. 월 $5에 아래 사용량이 포함되고, 넘는 만큼만 추가 과금된다.

| 항목 | 월 포함량 | 초과 단가 | 3마 기준 의미 |
|---|---|---|---|
| DO duration | 400,000 GB-s | $12.50 / 100만 GB-s | 약 1,150판(45분 기준) → 이후 판당 약 $0.0043(약 6원) |
| DO SQLite 쓰기 | 5,000만 행 | $1.00 / 100만 행 | 약 9만 판 |
| DO 요청 | 100만 건 | $0.15 / 100만 건 | 3만 판 이상 |
| D1 쓰기 | 5,000만 행 | $1.00 / 100만 행 | 70만 판 이상 |
| Worker 요청 | 1,000만 건 | $0.30 / 100만 건 | 6만 판 이상 |
| Worker CPU | 3,000만 CPU ms | $0.02 / 100만 CPU ms | 호출당 CPU 한도가 최대 5분으로 늘어 PBKDF2 걱정 없음 |
| R2 | 무료 10GB(플랜 무관) | $0.015 / GB-월 | 프로필 사진 수만 장 |

- 월 $5로 3마 약 1,150판(하루 약 38판)이 포함되고, 그 이상은 판당 약 6원씩 늘어난다.
  - 하루 100판(월 3,000판) 예시: $5 + 초과 1,850판 × $0.0043 ≈ **월 약 $13(약 1만 8천 원)**.
  - Hibernation + 알람 방식이면 duration이 거의 들지 않아 쓰기 기준 **월 $5로 약 4~5만 판**까지 포함.
- 유료로 바꿔도 duration 포함량은 무료(하루 13,000 GB-s ≈ 월 39만)와 비슷하다. 유료의 실익은 **한도 초과 시 막히지 않고 소액 과금으로 계속 돌아간다는 점**과 Worker CPU 한도 완화다.
- 권장: 무료로 시작하고, 하루 30판 이상 자주 하게 되거나 한도 초과로 끊기는 일이 생기면 유료($5)로 전환.

출처(2026-11-30 확인): Cloudflare 공식 요금 문서 — Durable Objects, D1, R2, Workers pricing 페이지.

## 13. 결정 목록

1. 가입 방식 — **확정**: 로그인 화면의 회원가입 버튼으로 따로 가입 (4장).
2. 방장 이탈 — **확정(2026-12-01)**: 대기실에서 방장이 나가면 다음 참가자가 방장(만든 사람이 다시 들어와도 되돌리지 않음).
3. 국 종료 후 진행 — **확정(2026-12-01)**: 모두 확인 또는 15초.
4. 사용자 설정 저장 위치 — **구현**: D1 `users.settings_json`, `GET`/`PUT /api/me/settings` (9장).
5. 리플레이 — **만들지 않음(2026-12-01 제작자 결정)**. 시드는 공개하지 않는다(행동 기록은 복구용으로만 사용, 방 삭제 시 함께 삭제).
6. 타이머 방식 — 1차는 메모리 타이머, 판수가 늘면 알람 + Hibernation으로 전환.

## 14. 구현 순서 (제안)

1. `packages/protocol` 메시지 타입·스키마.
2. `packages/server` 뼈대: Worker 라우팅, `wrangler.toml`, 로컬 실행.
3. 계정: 가입·로그인·세션, PBKDF2 CPU 측정.
4. RoomDO: 대기실 → 게임 진행 → 행동 기록·복구 → 타이머 → 접속 끊김.
5. 게임 종료 기록·전적 API.
6. 프로필 사진(R2).
7. 배포 파이프라인(dev/prod).

## 15. 구현 현황 (2026-12-01 갱신, 메인 PC)

스펙 14장 순서 기준.

| # | 항목 | 상태 | 위치 |
|---|---|---|---|
| 1 | 프로토콜 메시지 타입·zod 스키마 | 완료 | `packages/protocol` |
| 2 | 서버 뼈대 (Worker 라우팅, `wrangler.toml`, D1 마이그레이션, 로컬 실행) | 완료 | `packages/server` |
| 3 | 계정: 가입·로그인·로그아웃·세션·실패 제한·Origin 확인, PBKDF2 측정 → CryptoDO | 완료 | `src/auth.ts`, `src/cryptoDo.ts` |
| 4 | RoomDO: 대기실 → 진행 → 행동 기록·복구 → 타이머(20초/5초) → 끊김 자동 진행 → 위장 지연 → 국 결과 15초/전원 확인 | 완료 | `src/room/core.ts`, `src/room/do.ts` |
| 5 | 게임 종료 기록(D1 batch)·전적 조회 API | 완료 (API만, 화면 없음) | `src/db.ts`, `src/room/stats.ts` |
| 6 | 프로필 사진(R2): 업로드·검사·제공·삭제, 클라이언트 자르기·기본 아이콘 | 완료 | `src/avatar.ts`, `packages/client/src/avatar` |
| 7 | 배포 파이프라인(dev/prod) | 완료: 자원 생성, **dev 배포(https://riichi-dev.riichi-server.workers.dev)·실주소 스모크 통과**, Actions CI 통과. production 배포·Actions 자동 배포(토큰)는 남음 | `wrangler.toml`, `.github/workflows/ci-deploy.yml`, `docs/deploy.md` |

- 13장 "결정 필요" 1~4번 반영: 가입은 회원가입 버튼으로 따로(로그인 실패는 `invalid_credentials` 하나), 대기실 방장 이탈 시 다음 참가자, 국 결과는 전원 확인 또는 15초, 설정 저장은 서버 API·화면 연결 완료(2026-12-01) — 로그인하면 계정 값 적용, 바꾸면 0.6초 모아 저장, localStorage는 첫 화면용 캐시.
- 검증: 단위 테스트(`packages/server/test`), 로컬 런타임 스모크 테스트 30항목(프로필 사진 포함)(`node packages/server/scripts/smoke.mjs`), 서버 강제 재시작 후 진행 중 게임 복구(같은 자리 복귀) 확인.
- HTTP API:
  - `POST /api/auth/login` `{loginId, password}` → 200 / 401 `invalid_credentials` / 429
  - `POST /api/auth/signup` `{loginId, password, nickname}` → 201 / 409
  - `POST /api/auth/logout`, `GET /api/me`
  - `POST /api/rooms` `{mode: 3|4}` → `{roomId, inviteToken, invitePath}`
  - `GET /api/invites/{inviteToken}` → `{roomId, mode, status}`
  - `GET /api/rooms/{roomId}/ws` (WebSocket)
  - `GET /api/users/me/stats?mode=3|4` → 1위율·화료율·방총율·역 달성 횟수·최근 20판
  - `POST /api/me/avatar` (본문 = 이미지 바이트) → `{avatarUrl}` / 401 / 413 / 415, `DELETE /api/me/avatar`
  - `GET /api/avatars/{userId}/{난수}.{확장자}` (공개)
  - `GET /api/me/settings` → `{settings}`, `PUT /api/me/settings` (본문 = 설정 전체, 빠진 항목은 기본값) → `{settings}` / 400 `bad_settings` / 413
  - `POST /api/me/password` `{currentPassword, newPassword}` → 200(새 세션 쿠키, 다른 세션 모두 끊김) / 403 `wrong_password` / 429
- 남은 것: production 배포(보류), 게임 테이블 정식 디자인. 전적·비밀번호 변경 화면은 완료(2026-12-01). 전적 응답 타입 `StatsResponse`는 `@riichi/protocol`로 옮김.

### 15-1. 코드 검토 반영 (2026-11-30)

독립 검토 + 실배포 점검에서 나온 항목을 고침.

- **위장 지연이 진짜 창과 같아 보이도록**: 지연이 걸리면 엔진 `previewUntilWindow`로 "타패까지만 반영된 창 열림 직후" 화면(모두 `waiting`, 타패한 사람이 행동 중)을 먼저 보내고, 다음 쯔모 등 나머지는 지연 후 보낸다. 지연 중 `hello`·재접속·두 번째 탭에도 미리보기만 보낸다.
- **선언 창 안의 정보 보호**: 창이 닫히지 않은 응답(패스·시간 초과)은 응답한 본인에게만 알리고, 남은 사람의 마감 시각은 늘리지 않는다. 창에서의 시간 초과 이벤트는 본인에게만(`timeout.inCall`), 다른 사람의 제한 시간(`timeLimitMs`)은 보내지 않는다(본인만).
  - 남는 한계: 그 사람이 다음 자기 차례에 짧은 제한(5초)으로 진행하는 것은 보인다(차례 마감 시각). 온라인 게임 특성상 허용.
- **업데이트 순번은 연결별**(본인에게만 가는 업데이트가 있으므로).
- **서버 재시작 복구 유예 15초**(`RESTORE_GRACE_MS`): 재시작 직후 바로 끊김 처리·자동 진행하지 않고, 유예가 끝나도 안 돌아온 자리만 끊김 처리.
- **대기실**: 방장이 들어오지 않은 채 자리가 다 차면 먼저 들어온 사람이 방장. 국 결과 화면에서 누가 나가도 남은 접속자가 모두 확인했으면 바로 다음 국.
- **전적 기록**: 여러 번 실행해도 안전(모든 집계가 "아직 기록 안 된 게임"일 때만, `games` 행은 같은 트랜잭션 마지막), 여러 행을 한 문장으로(보통 5~6문장, 바인딩 100개 이하). RoomDO가 결과를 저장소에 남겨 두고 실패 시 1분 알람으로 성공할 때까지 재시도.
- **기타**: 동시 가입 UNIQUE 충돌 → 409, 프로필 사진은 200KB를 넘는 순간 읽기 중단(분할 전송 대비).
- 검증: 단위 테스트 159개(엔진 36·방 서버 26 포함, 실제 스키마에 전적 SQL 실행), 무작위 방 시험 40판(행동·잘못된 행동·끊김·재접속·타이머 혼합, 종료 후 행동 무시, 기록만으로 같은 결과 복원), 로컬 런타임에서 동시 15회 로그인 시도 중 10회만 처리, dev 실주소 스모크 31항목 3회 통과.
- 손대지 않은 것(위험 낮음): 동시에 사진 두 번 업로드 시 R2에 고아 파일이 남을 수 있음, ID별 제한을 이용한 5분 잠금(일반적인 제한 방식의 특성).

### 15-2. 서버 남은 작업 마무리 (2026-12-01)

- **사용자 설정 API** (`src/settings.ts`, 형식 `packages/protocol`): 9장 참고.
- **방 7일 보관 후 삭제** (`RoomCore.expiresAt`·`shutdown`, `RoomDO` 알람): 5장 5번 참고. 알람 하나로 전적 기록 재시도와 삭제를 함께 처리(기록 재시도가 남아 있으면 1분 뒤, 아니면 삭제 시각). 알람 기능 전에 만든 방은 다음에 깨어날 때 알람을 잡는다(생성 시각이 없으면 그때부터 7일). 로컬 확인용 변수 `ROOM_RETENTION_MS`.
- **비밀번호 변경** (`POST /api/me/password`): 현재 비밀번호 확인(로그인과 같은 ID별 시도 제한 공유), 바꾸면 그 계정의 모든 세션을 끊고 지금 기기에는 새 세션.
- **관리자 비밀번호 초기화** (`packages/server/scripts/reset-password.mjs`, 사용법 `docs/deploy.md`): 16자 임시 비밀번호를 서버와 같은 형식(PBKDF2 10만 회)으로 해시해 D1에 넣고, 세션·로그인 시도 기록을 지운다. production은 `--yes` 필요.
- 검증: 단위 테스트 +10(설정 형식 4, 방 보관 3, 초기화 스크립트 3 — 스크립트 해시를 서버 `verifyPassword`로 검증, SQL을 실제 스키마에 실행), 로컬 런타임 스모크(설정·비밀번호 변경·보관 5초로 줄여 대기실 삭제 확인), 로컬 DB에서 초기화 스크립트 실행 후 임시 비밀번호 로그인 확인.
