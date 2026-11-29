import type { CustomTileOption } from './resolve.js';

/**
 * 제작자 내장 패 커스텀 옵션 목록.
 *
 * 이미지는 public/tiles/custom/ 아래에 두고, 그 폴더 기준 상대 경로로 적는다.
 * 사용자는 설정 화면에서 옵션 단위로 켜고 끈다. 여러 옵션이 같은 패를 바꾸면
 * 이 목록에서 뒤에 있는 옵션이 우선한다.
 *
 * 예시:
 * {
 *   id: 'cute-chun',
 *   name: '귀여운 중',
 *   description: '중(中) 패를 캐릭터 그림으로 바꿉니다.',
 *   mode: 'face',                       // 'face' = 패 바탕 위 문양만 교체, 'full' = 패 전체 이미지 교체
 *   tiles: { Chun: 'cute-chun/Chun.svg' },
 *   // themes: ['regular'],             // 특정 테마에서만 적용하려면 지정 (생략 시 모든 테마)
 * },
 */
export const CUSTOM_TILE_OPTIONS: readonly CustomTileOption[] = [];
