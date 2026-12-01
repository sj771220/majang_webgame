# 소리 파일 (저장소에 넣지 않음)

이 폴더의 소리 파일은 **이용 조건상 재배포가 금지**되어 있어 공개 저장소(GitHub)에 올리지 않는다(`.gitignore`).
새 PC에서 작업하거나 배포하려면 아래대로 직접 받아 이 폴더에 넣는다. 파일이 없어도 게임은 동작하고 소리만 나지 않는다.
`pnpm test`의 "소리 파일" 테스트는 이 폴더가 있을 때만 파일 목록이 맞는지 확인한다.

## 폴더 구조

```
sounds/
  voice/
    girl/    chi.wav pon.wav kan.wav riichi.wav ron.wav tsumo.wav   ← 마작 보이스 세트 「ロリセット」 voice_01_*
    boy/     (같은 6개 .wav)                                         ← 「ショタセット」 voice_02_*
    sister/  (같은 6개 .wav)                                         ← 「お姉さんセット」 voice_03_*
    milk/    (같은 6개 .wav)                                         ← 「みるくセット」 voice_milk_*
    tstudio/ chi.mp3 pon.mp3 kan.mp3 riichi.mp3 ron.mp3 tsumo.mp3   ← T-STUDIO 마작 보이스
  sfx/
    discard1~4.mp3   ← T-STUDIO 「牌を置く その1~4」 (타패)
    stick1~3.mp3     ← 「点棒 その1~3」 (리치봉 내기)
    stickout1~4.mp3  ← 「点棒を取り出す その1~4」 (점수 주고받기)
    shuffle.mp3      ← 「麻雀牌をまぜる」 (국 시작)
    dice.mp3         ← 「サイコロを振る・二個」 (지금은 안 씀)
    tiles.mp3        ← 「麻雀牌」 (북 뽑기)
```

세트 보이스 파일 이름 바꾸기: `chii→chi`, `reach→riichi`, 나머지(pon·kan·ron·tsumo)는 그대로.

## 출처·이용 조건 (2026-12-01 확인)

| 소재 | 받는 곳 | 조건 |
|---|---|---|
| 마작 보이스 세트 (天川みるく / みるるん, 2023) | BOOTH 「【フリー素材】麻雀ボイスセット_01（天鳳）」 https://booth.pm/ja/items/6607138 (무료) | 동봉 문서: **재배포·상업 이용 금지, 개인 범위에서 사용**. 천봉 외 다른 용도 사용은 허용. |
| T-STUDIO 카지노·마작 효과음 | https://tnosite.com/board-game_casino_mahjong_sound-effects-2/ | 규약 https://tnosite.com/agreement/ : 상업·비상업 사용 가능, 출처 표기 선택, 소재 자체의 판매·재배포·배포 사이트 등록 금지 |

- 게임 안 환경설정 창 아래에 출처를 표기해 두었다.
- 마작 보이스 세트는 **상업 이용 금지**이므로, 유료화·광고 등 상업적으로 바꾸게 되면 다른 보이스로 교체해야 한다.
