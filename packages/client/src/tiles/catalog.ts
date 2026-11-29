import { type TileId, type TileKind, isRedId, kindOfId } from '@riichi/rules';

/**
 * 패 그림 이름 = FluffyStuff SVG 파일 이름 (확장자 제외).
 * 커스텀 대체 이미지도 이 이름을 키로 등록한다.
 */
const SUIT_PREFIX = ['Man', 'Pin', 'Sou'] as const;
const HONOR_FACES = ['Ton', 'Nan', 'Shaa', 'Pei', 'Haku', 'Hatsu', 'Chun'] as const;

type Num = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
export type SuitFace = `${(typeof SUIT_PREFIX)[number]}${Num}` | `${(typeof SUIT_PREFIX)[number]}5-Dora`;
export type HonorFace = (typeof HONOR_FACES)[number];
/** 앞면 문양 이름 */
export type FaceName = SuitFace | HonorFace;
/** 뒷면 */
export const BACK = 'Back' as const;
export type TileArt = FaceName | typeof BACK;

export function faceNameOf(kind: TileKind, red = false): FaceName {
  if (kind < 27) {
    const prefix = SUIT_PREFIX[Math.floor(kind / 9)]!;
    const n = (kind % 9) + 1;
    return (red && n === 5 ? `${prefix}5-Dora` : `${prefix}${n}`) as FaceName;
  }
  return HONOR_FACES[kind - 27]!;
}

/** 실물 패(TileId) → 그림 이름. redFives가 꺼져 있으면 적5도 일반 5로 그린다 */
export const faceNameOfId = (id: TileId, redFives = true): FaceName => faceNameOf(kindOfId(id), redFives && isRedId(id));

/** 갤러리·설정 화면용: 모든 앞면 (34종 + 적5 3종) */
export const ALL_FACES: readonly FaceName[] = [
  ...Array.from({ length: 34 }, (_, k) => faceNameOf(k)),
  'Man5-Dora', 'Pin5-Dora', 'Sou5-Dora',
];
