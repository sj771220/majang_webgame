import { type TileId, isRedId, kindOfId, parseKinds } from '@riichi/rules';
import { type GameState, wallTileIds } from '../src/index.js';

/**
 * 테스트용 산패 쌓기.
 * hands[seat] = 13장 (mpsz, 생략하면 남은 패로 채움), draws = 배패 후 쯔모 순서, dora = 첫 도라 표시패,
 * rinshan = 영상패 순서 (깡·북 뽑기 때 꺼내는 패).
 * 적도라는 명시하지 않는 한 쓰지 않도록 일반 5를 먼저 고른다.
 */
export function stackWall(
  players: 3 | 4,
  opts: { hands?: (string | undefined)[]; draws?: string; dora?: string; rinshan?: string },
): TileId[] {
  const unused = new Set(wallTileIds(players));
  const take = (k: number): TileId => {
    const cands = [...unused].filter((id) => kindOfId(id) === k).sort((a, b) => Number(isRedId(a)) - Number(isRedId(b)) || a - b);
    if (!cands.length) throw new Error(`패 부족: kind ${k}`);
    unused.delete(cands[0]!);
    return cands[0]!;
  };
  const handIds: TileId[][] = [];
  for (let seat = 0; seat < players; seat++) {
    const spec = opts.hands?.[seat];
    handIds.push(spec ? parseKinds(spec).map(take) : []);
  }
  const drawIds = parseKinds(opts.draws ?? '').map(take);
  const doraId = opts.dora ? take(parseKinds(opts.dora)[0]!) : undefined;
  const rinshanIds = parseKinds(opts.rinshan ?? '').map(take);
  // 지정하지 않은 손패 채우기
  for (let seat = 0; seat < players; seat++) {
    while (handIds[seat]!.length < 13) {
      const id = [...unused].sort((a, b) => a - b)[0]!;
      unused.delete(id);
      handIds[seat]!.push(id);
    }
  }
  const rest = [...unused].sort((a, b) => a - b);
  const dead = [...rinshanIds, ...rest.splice(-(13 - rinshanIds.length))];
  dead.splice(4, 0, doraId ?? rest.pop()!);
  if (dead.length !== 14) throw new Error('왕패 구성 오류');
  return [...handIds.flat(), ...drawIds, ...rest, ...dead];
}

/** 모든 패가 정확히 한 번씩 어딘가에 있는지 */
export function checkTileConservation(s: GameState): void {
  const all: TileId[] = [
    ...s.wall,
    ...s.deadWall.rinshan, ...s.deadWall.indicators, ...s.deadWall.ura,
    ...s.players.flatMap((p) => [
      ...p.hand,
      ...p.melds.flatMap((m) => m.tiles),
      ...p.discards.filter((d) => d.calledBy === undefined).map((d) => d.tile),
      ...p.nuki,
    ]),
  ];
  const expected = s.config.players === 4 ? 136 : 108;
  if (all.length !== expected || new Set(all).size !== expected) {
    throw new Error(`패 보존 위반: ${all.length}장, 고유 ${new Set(all).size}장`);
  }
}

export function totalPoints(s: GameState): number {
  return s.players.reduce((a, p) => a + p.score, 0) + s.kyoutaku * 1000;
}
