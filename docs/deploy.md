# 배포 가이드 (Cloudflare)

작성 2026-11-30. 구성은 `docs/server-spec.md` 참고.

## 구성 요약

- **Worker 하나가 화면(클라이언트 빌드)과 API를 함께 제공**한다(Workers 정적 리소스). 한 주소라 로그인 쿠키·Origin 확인이 단순하다.
  - 스펙 초안의 "Pages 따로 + Worker"에서 바꾼 이유: 주소가 둘(`*.pages.dev` / `*.workers.dev`)이면 출처가 달라 로그인 쿠키가 전달되지 않는다.
  - 정적 리소스 요청은 무료·무제한이고 Worker 실행 횟수에 포함되지 않는다. `/api/*`만 Worker 코드가 처리한다.
  - 초대 링크 같은 화면 경로(`/r/...`)는 `index.html`로 응답(SPA).
- 환경 2개 (`packages/server/wrangler.toml`)

| 환경 | Worker 이름 | 주소 | D1 | R2 |
|---|---|---|---|---|
| dev | `riichi-dev` | **https://riichi-dev.riichi-server.workers.dev** (배포됨, 2026-11-30) | `riichi-dev` | `riichi-avatars-dev` |
| production | `riichi` | `https://riichi.riichi-server.workers.dev` (아직 배포 안 함, 나중에 개인 도메인 연결 가능) | `riichi` | `riichi-avatars` |

- 최상위 설정(환경 없음)은 로컬 개발용이다. 클라우드에 올리지 않는다.

## 처음 한 번 — 클라우드 자원 만들기

모든 명령은 `packages/server`에서 실행한다.

1. 로그인 (브라우저가 열리고 Cloudflare 계정 권한 허용을 묻는다)
   ```bash
   npx wrangler login
   npx wrangler whoami
   ```
2. D1 데이터베이스 만들기 → 출력된 `database_id`를 `wrangler.toml`의 `REPLACE_WITH_DEV_D1_ID` / `REPLACE_WITH_PROD_D1_ID`에 넣는다(비밀값 아님, 커밋해도 됨)
   ```bash
   npx wrangler d1 create riichi-dev
   npx wrangler d1 create riichi
   ```
3. R2 버킷 만들기 (R2는 처음 쓸 때 대시보드에서 R2 사용 동의가 필요할 수 있다 — 무료 플랜도 결제 수단 등록을 요구할 수 있음)
   ```bash
   npx wrangler r2 bucket create riichi-avatars-dev
   npx wrangler r2 bucket create riichi-avatars
   ```
4. workers.dev 서브도메인: 계정에서 처음 Worker를 배포할 때 정해진다(대시보드 Workers & Pages에서 확인·변경).

## 배포

저장소 루트에서:

```bash
pnpm deploy:dev     # 빌드(build:dev) → dev D1 마이그레이션 → dev 배포
pnpm deploy:prod    # 빌드(build) → 실서비스
```

- 화면 빌드는 두 가지다. `pnpm build:dev`(Vite 모드 `devtools`, `packages/client/.env.devtools`)는 **개발자 모드 버튼 포함**, `pnpm build`는 **숨김**(실서비스용, 기본값). GitHub Actions도 대상이 dev면 `build:dev`, production이면 `build`.

배포 후 dev에서 스모크 테스트(테스트 계정이 생기므로 **dev에서만** 실행):

```bash
SMOKE_ORIGIN=https://riichi-dev.<서브도메인>.workers.dev node packages/server/scripts/smoke.mjs https://riichi-dev.<서브도메인>.workers.dev
```

## 관리자: 비밀번호 초기화

비밀번호 찾기 기능은 없다. 사용자가 비밀번호를 잊으면 관리자가 임시 비밀번호로 초기화한다(`wrangler login` 필요).

```bash
cd packages/server
node scripts/reset-password.mjs <로그인ID> --env dev              # dev
node scripts/reset-password.mjs <로그인ID> --env production --yes  # 실서비스 (--yes 필수)
node scripts/reset-password.mjs <로그인ID> --env local            # 로컬 DB
```

- 화면에 임시 비밀번호(16자)가 한 번만 표시된다. 본인에게 전달하고, 로그인 후 비밀번호를 바꾸게 한다(`POST /api/me/password`, 화면은 아직 없음).
- 그 계정의 기존 로그인(세션)은 모두 끊기고, 로그인 시도 제한 횟수도 초기화된다.
- 본인 확인은 관리자가 직접 한다(같이 게임하는 지인끼리 쓰는 서비스 전제).

## 방 데이터 정리

- 끝난 방은 종료 7일 뒤, 시작하지 않은 대기실은 생성 7일 뒤 자동 삭제(초대 링크·방 저장소). 전적은 남는다. 따로 할 일 없음.
- 로컬에서 빨리 확인: `pnpm --filter @riichi/server exec wrangler dev --var ROOM_RETENTION_MS:5000` 후 `SMOKE_RETENTION_MS=5000 node packages/server/scripts/smoke.mjs`.

## GitHub Actions 자동 배포 (`.github/workflows/ci-deploy.yml`)

- 모든 push·PR: 설치 → 타입 체크 → 테스트 → 빌드.
- master push 후 dev 자동 배포: 저장소 변수 `CF_AUTO_DEPLOY_DEV` = `true`로 설정했을 때만.
- production: Actions 탭 → CI / Deploy → Run workflow → target `production`.

설정 (GitHub 저장소 Settings):

1. Cloudflare 대시보드 → My Profile → API Tokens → Create Token → 템플릿 **Edit Cloudflare Workers**로 만들고, 권한에 **D1 Edit**를 추가한다(R2·Durable Objects는 Workers 템플릿에 포함).
2. Settings → Secrets and variables → Actions
   - Secrets: `CLOUDFLARE_API_TOKEN`(위 토큰), `CLOUDFLARE_ACCOUNT_ID`(대시보드 오른쪽 사이드바의 Account ID)
   - Variables: `CF_AUTO_DEPLOY_DEV` = `true` (dev 자동 배포를 원할 때)
3. (권장) Settings → Environments → `production`에 Required reviewers를 걸어 실서비스 배포 전에 승인받기.

## 비용·한도 (상세는 스펙 12장)

- 무료 플랜으로 시작. 실제 한도는 Durable Object duration — 3마 하루 약 37~56판, 4마 약 28판. 넘으면 그날은 요청 실패.
- 자주 하게 되면 Workers Paid(월 $5)로 전환.

## 문제 해결

- `wrangler deploy`가 `database_id` 오류: `wrangler.toml`의 `REPLACE_WITH_...`를 실제 ID로 바꿨는지 확인.
- 로그인은 되는데 다른 기능이 401: 배포 환경은 `COOKIE_SECURE = "true"`라 https에서만 쿠키가 저장된다(workers.dev는 https).
- 다른 도메인에서 API를 호출해야 하면 해당 환경의 `ALLOWED_ORIGINS`에 추가(같은 주소에서 쓰면 필요 없음).

## 소리 파일 (저장소에 없음)

- 소리 파일은 이용 조건상 공개 저장소에 넣지 않는다. 배포하는 PC의 `packages/client/public/sounds/`에 직접 받아 두면 `pnpm deploy:dev`/`deploy:prod` 빌드에 함께 들어간다(받는 방법은 그 폴더의 README.md).
- **GitHub Actions로 배포하면 소리 파일이 빠진다**(저장소에 없으므로). 자동 배포를 켜기 전에 소리 파일을 R2 등 비공개 저장소에서 받아 오는 단계를 추가해야 한다.

## 현재 상태 (2026-12-01)

- Cloudflare 계정 서브도메인: `riichi-server.workers.dev`
- 만든 자원: D1 `riichi-dev`·`riichi`(APAC, 마이그레이션 적용), R2 `riichi-avatars-dev`·`riichi-avatars`
- dev 배포 완료 → 실제 주소 스모크 30항목 통과(여러 번 반복). dev D1에는 스모크 테스트 계정(`smoke_…`)이 남아 있다.
- production: 자원만 만들어 두고 배포는 아직 안 함(화면 연결 후 배포 권장).
- GitHub Actions: 테스트·빌드 통과. 자동 배포는 API 토큰·Secrets 설정 전이라 꺼져 있음.
- 알아둘 점
  - 새 서브도메인은 첫 배포 직후 https 인증서 발급에 1분 정도 걸린다(그동안 TLS 오류).
  - workers.dev는 http 접속을 https로 자동 전환하지 않는다. 초대 링크는 항상 https 주소로 만들 것(배포 환경 쿠키는 https 전용).
