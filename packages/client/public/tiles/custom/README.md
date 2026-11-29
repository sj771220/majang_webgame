# 패 커스텀 이미지

제작자가 내장하는 대체 패 이미지를 두는 폴더입니다.

1. 이 폴더 아래에 옵션별 하위 폴더를 만들고 이미지를 넣습니다. 예: `cute-chun/Chun.svg`
2. `packages/client/src/tiles/customOptions.ts`의 `CUSTOM_TILE_OPTIONS`에 옵션을 등록합니다.
3. 사용자는 설정 화면에서 옵션을 켜고 끕니다.

- 패 이름은 원본 파일 이름과 같습니다: `Man1`~`Man9`, `Pin1`~`Pin9`, `Sou1`~`Sou9`, 적5 `Man5-Dora`·`Pin5-Dora`·`Sou5-Dora`, `Ton` `Nan` `Shaa` `Pei` `Haku` `Hatsu` `Chun`, 뒷면 `Back`.
- `mode: 'face'`는 패 바탕 위의 문양만 바꿉니다(투명 배경 300×400 SVG/PNG 권장).
- `mode: 'full'`은 패 전체를 바꿉니다(바탕 포함 300×400).
- 비율은 3:4를 지켜 주세요.
