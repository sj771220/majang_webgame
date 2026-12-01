/**
 * 개발자 도구(개발자 모드 등) 표시 여부. 실서비스(production) 빌드에서는 숨긴다.
 * - 로컬 개발 서버(`pnpm dev`): 항상 켜짐
 * - dev 배포 빌드(`pnpm build:dev`, Vite 모드 devtools → packages/client/.env.devtools): 켜짐
 * - 그 외 빌드(`pnpm build`, production 배포): 꺼짐 — 설정을 빠뜨려도 실서비스에는 나오지 않도록 기본값이 꺼짐
 */
export const DEV_TOOLS: boolean = import.meta.env.DEV || import.meta.env.VITE_DEV_TOOLS === 'true';
