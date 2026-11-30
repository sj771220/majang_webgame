# 인계서 — 2026-11-30 서버 스펙 작성 (Mac 작업분)

작성: Mac(다른 PC)의 Claude Code 세션. 코드 변경 없음, 문서만 추가.
이전 인계서: `2026-11-30_engine-review.md`, `2026-11-30_server-design-decisions.md`.

## 한 일

- 서버 구성을 **Cloudflare(Pages + Worker + Durable Objects + D1 + R2)**로 확정하고 상세 스펙 `docs/server-spec.md` 작성.
- `CLAUDE.md` 로드맵 5번에 스펙 문서 경로 1줄 추가.

## 스펙 요점

- 방 1개 = Durable Object 1개(`RoomDO`). 엔진 `apply`를 RoomDO에서 실행, 클라이언트에는 `getView`/`eventsFor`만 전송.
- 진행 중 게임은 **시드 + 행동 기록**만 DO 내장 SQLite에 저장, 재시작 시 다시 적용해 복구(엔진이 결정적이라 가능).
- 계정·세션·전적·역 통계는 D1, 프로필 사진은 R2.
- 신규 패키지: `packages/protocol`(메시지 타입·zod), `packages/server`(Worker·RoomDO·Drizzle).

## 용량 측정 방법 (재현용)

- 엔진으로 봇 대국(샹텐 최소 타패, 텐파이 시 리치, 화료 가능하면 화료)을 3마·4마 각 40판 돌려 판당 행동 수 측정 → 3마 약 300, 4마 약 620.
- 엔진 처리 1회(apply + 전원 getView/eventsFor) 시간: 이 Mac 기준 p50 약 1ms, 최대 3ms.
- 측정용 임시 테스트 파일은 지웠음(레포에 남기지 않음).

## 용량·비용 결론 (상세는 스펙 12장)

- 무료: 행 쓰기 10만 기준으로는 3마 하루 약 190판이지만 **실제 한도는 DO duration** → 3마 하루 약 37~56판, 4마 약 28판. 한도 초과 시 그날은 요청 실패.
- 유료(Workers Paid, 개인용): 월 최소 $5. 3마 약 1,150판/월 포함, 이후 판당 약 $0.0043. 하루 100판이면 월 약 $13.
- 권장: 무료로 시작 → 자주 하게 되면 $5 전환.

## 다음 작업

- 스펙 13장 "결정 필요" 6건 확인(가입 방식, 방장 이탈, 국 종료 후 진행, 설정 저장 위치, 리플레이, 타이머 방식). 지금은 제안값으로 적혀 있음.
- 스펙 14장 순서대로 구현 시작: protocol → server 뼈대 → 계정(PBKDF2 CPU 측정 먼저) → RoomDO → 전적 → R2 → 배포.
