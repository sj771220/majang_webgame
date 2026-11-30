import { describe, expect, it } from 'vitest';
import { kindOfId, makeRules, parseKinds } from '@riichi/rules';
import {
  type Action, type GameState, type PlayerAction,
  apply, autoAction, createGame, createRng, decoyDelayMs, eventsFor, getView, legalActions, makeConfig, previewUntilWindow, runDisconnected, seatsToAct,
  timeLimitMs,
} from '../src/index.js';
import { checkTileConservation, stackWall, totalPoints } from './helpers.js';

const one = (s: string) => parseKinds(s)[0]!;
const findTile = (s: GameState, seat: number, mpsz: string) => s.players[seat]!.hand.find((id) => kindOfId(id) === one(mpsz))!;

// 자리 0(친)이 5s를 버리면 자리 1이 론(탕야오·핑후)할 수 있는 배치
const RON_SETUP = {
  hands: ['1119m19p19s1234z5s', '234567m234p67s88s', '2233m4466p2233s7z', '5577m3377p4477s7z'],
  draws: '6z',
};

describe('국 시작', () => {
  it('배패 13장 + 친 첫 쯔모 14장, 산패/왕패 장수', () => {
    const { state, events } = createGame({ config: makeConfig(4), seed: 'abc' });
    expect(state.players.map((p) => p.hand.length)).toEqual([14, 13, 13, 13]);
    expect(state.wall.length).toBe(136 - 52 - 14 - 1);
    expect(state.phase).toBe('turn');
    expect(state.turn).toBe(0);
    expect(events.map((e) => e.type)).toEqual(['roundStart', 'draw']);
    checkTileConservation(state);
  });

  it('삼마: 108장, 2m~8m 없음', () => {
    const { state } = createGame({ config: makeConfig(3), seed: 'abc' });
    checkTileConservation(state);
    const all = [...state.wall, ...state.players.flatMap((p) => p.hand)];
    expect(all.some((id) => kindOfId(id) >= 1 && kindOfId(id) <= 7)).toBe(false);
    expect(state.config.startingPoints).toBe(35000);
  });

  it('같은 시드면 같은 산패', () => {
    const a = createGame({ config: makeConfig(4), seed: 'same' }).state;
    const b = createGame({ config: makeConfig(4), seed: 'same' }).state;
    const c = createGame({ config: makeConfig(4), seed: 'other' }).state;
    expect(a.wall).toEqual(b.wall);
    expect(a.wall).not.toEqual(c.wall);
  });
});

describe('화료', () => {
  it('천화: 친 첫 쯔모 화료 = 역만 16000 all', () => {
    const wall = stackWall(4, { hands: ['123m456p789s1122z'], draws: '1z' });
    const { state } = createGame({ config: makeConfig(4), seed: 'x', wall });
    expect(legalActions(state, 0).some((a) => a.type === 'tsumo')).toBe(true);
    const r = apply(state, { type: 'tsumo', seat: 0 });
    expect(r.state.phase).toBe('roundEnd');
    const res = r.state.lastResult!;
    expect(res.wins[0]!.score.yaku.map((y) => y.id)).toContain('tenhou');
    expect(res.deltas).toEqual([48000, -16000, -16000, -16000]);
    expect(res.renchan).toBe(true);
    expect(r.state.honba).toBe(1);
  });

  it('첫 쯔모 전 론은 인화(역만) → 친 들통으로 게임 종료', () => {
    const { state } = createGame({ config: makeConfig(4), seed: 'x', wall: stackWall(4, RON_SETUP) });
    const s1 = apply(state, { type: 'discard', seat: 0, tile: findTile(state, 0, '5s') }).state;
    const s2 = apply(s1, { type: 'ron', seat: 1 }).state;
    const res = s2.lastResult!;
    expect(res.wins[0]!.score.yaku.map((y) => y.id)).toEqual(['renhou']);
    expect(res.deltas).toEqual([-32000, 32000, 0, 0]);
    expect(res.gameOver).toBe(true);
    // 손패 공개는 화료자만 (화료패 포함 14장)
    expect(res.hands.map((h) => h?.length ?? null)).toEqual([null, 14, null, null]);
    const end = apply(s2, { type: 'nextRound' }).state;
    expect(end.phase).toBe('gameEnd');
    expect(end.standings!.map((x) => x.seat)).toEqual([1, 2, 3, 0]);
  });

  it('론: 방총자가 지불, 다음 국은 친이 넘어감 (인화 끔)', () => {
    const config = makeConfig(4, { rules: makeRules({ localYaku: { renhou: false } }) });
    const { state } = createGame({ config, seed: 'x', wall: stackWall(4, RON_SETUP) });
    const s1 = apply(state, { type: 'discard', seat: 0, tile: findTile(state, 0, '5s') }).state;
    expect(s1.phase).toBe('call');
    expect(seatsToAct(s1)).toEqual([1]);
    expect(legalActions(s1, 1).map((a) => a.type)).toEqual(['ron', 'chi', 'pass']); // 67s 보유 → 치도 가능
    const s2 = apply(s1, { type: 'ron', seat: 1 }).state;
    const res = s2.lastResult!;
    expect(res.wins[0]!.score.yaku.map((y) => y.id).sort()).toEqual(['pinfu', 'tanyao']);
    expect(res.deltas).toEqual([-2000, 2000, 0, 0]);
    const s3 = apply(s2, { type: 'nextRound' }).state;
    expect(s3.dealer).toBe(1);
    expect(s3.honba).toBe(0);
    expect(s3.turn).toBe(1);
  });

  it('론을 놓치면 동순 후리텐 → 다음 쯔모는 그대로 진행', () => {
    const { state } = createGame({ config: makeConfig(4), seed: 'x', wall: stackWall(4, RON_SETUP) });
    const s1 = apply(state, { type: 'discard', seat: 0, tile: findTile(state, 0, '5s') }).state;
    const s2 = apply(s1, { type: 'pass', seat: 1 }).state;
    expect(s2.players[1]!.furitenTemp).toBe(true);
    expect(s2.phase).toBe('turn');
    expect(s2.turn).toBe(1);
    expect(getView(s2, 1).self.furiten).toBe(true);
  });
});

describe('삼마 북 뽑기', () => {
  // 친(자리 0)이 북을 뽑으면 자리 1이 북 단기로 론할 수 있는 배치 (일기통관)
  const NUKI_RON = { hands: ['1199m1199p5566s4z', '123p456p789p111s4z'], draws: '5z' };

  it('뽑은 북으로 론: 창깡은 아님, 북은 화료자에게', () => {
    const { state } = createGame({ config: makeConfig(3), seed: 'n', wall: stackWall(3, NUKI_RON) });
    expect(legalActions(state, 0).some((a) => a.type === 'nuki')).toBe(true);
    const s1 = apply(state, { type: 'nuki', seat: 0 }).state;
    expect(s1.phase).toBe('call');
    expect(legalActions(s1, 1).map((a) => a.type)).toEqual(['ron', 'pass']);
    const s2 = apply(s1, { type: 'ron', seat: 1 }).state;
    const win = s2.lastResult!.wins[0]!;
    expect(win.from).toBe(0);
    expect(kindOfId(win.winTile)).toBe(one('4z'));
    expect(win.score.yaku.map((y) => y.id)).not.toContain('chankan');
    expect(s2.players[0]!.nuki).toEqual([]);
  });

  it('론을 넘기면 동순 후리텐, 뽑은 사람은 영상패 쯔모', () => {
    const { state } = createGame({ config: makeConfig(3), seed: 'n', wall: stackWall(3, NUKI_RON) });
    const s1 = apply(state, { type: 'nuki', seat: 0 }).state;
    const r = apply(s1, { type: 'pass', seat: 1 });
    expect(r.state.phase).toBe('turn');
    expect(r.state.turn).toBe(0);
    expect(r.state.afterKan).toBe(true);
    expect(r.events.some((e) => e.type === 'draw' && e.rinshan)).toBe(true);
    expect(r.state.players[1]!.furitenTemp).toBe(true);
    checkTileConservation(r.state);
  });

  it('북 뽑기 후 영상패로 화료하면 영상개화', () => {
    // 친: 123 456 789p 11s 23s (1s·4s 대기). 첫 쯔모 5z 버림 → 두 사람 쯔모기리 → 북 쯔모 → 북 뽑기 → 영상패 4s
    const wall = stackWall(3, { hands: ['123p456p789p11s23s'], draws: '5z6z7z4z', rinshan: '4s' });
    let s = createGame({ config: makeConfig(3), seed: 'r', wall }).state;
    s = apply(s, { type: 'discard', seat: 0, tile: findTile(s, 0, '5z') }).state;
    for (let i = 0; i < 2; i++) s = apply(s, autoAction(s, seatsToAct(s)[0]!)!).state;
    expect(s.turn).toBe(0);
    s = apply(s, { type: 'nuki', seat: 0 }).state;
    expect(kindOfId(s.players[0]!.drawn!)).toBe(one('4s'));
    s = apply(s, { type: 'tsumo', seat: 0 }).state;
    expect(s.lastResult!.wins[0]!.score.yaku.map((y) => y.id)).toContain('rinshan');
    expect(s.lastResult!.wins[0]!.score.dora.nuki).toBe(1);
  });
});

describe('선언 창 위장 지연', () => {
  const always = () => 0; // 5% 안에 들어감
  const never = () => 0.99;

  it('창이 열리지 않은 타패 뒤에만 확률적으로 2초', () => {
    const { state } = createGame({ config: makeConfig(4), seed: 'd', wall: stackWall(4, RON_SETUP) });
    const quiet: Action = { type: 'discard', seat: 0, tile: findTile(state, 0, '6z') };
    const next = apply(state, quiet).state;
    expect(next.phase).toBe('turn');
    expect(decoyDelayMs(state, quiet, next, always)).toBe(2000);
    expect(decoyDelayMs(state, quiet, next, never)).toBe(0);
    // 실제로 창이 열리면 위장 불필요
    const loud: Action = { type: 'discard', seat: 0, tile: findTile(state, 0, '5s') };
    const opened = apply(state, loud).state;
    expect(opened.phase).toBe('call');
    expect(decoyDelayMs(state, loud, opened, always)).toBe(0);
  });

  it('확률·시간은 설정으로 조절', () => {
    const config = makeConfig(4, { decoyDelay: { chance: 0.5, ms: 1500 } });
    const { state } = createGame({ config, seed: 'd', wall: stackWall(4, RON_SETUP) });
    const quiet: Action = { type: 'discard', seat: 0, tile: findTile(state, 0, '6z') };
    const next = apply(state, quiet).state;
    expect(decoyDelayMs(state, quiet, next, () => 0.4)).toBe(1500);
    expect(decoyDelayMs(state, quiet, next, () => 0.6)).toBe(0);
  });
});

describe('선언 창 정보 보호', () => {
  it('선언 창 시간 초과 이벤트는 본인에게만', () => {
    const { state } = createGame({ config: makeConfig(4), seed: 'x', wall: stackWall(4, RON_SETUP) });
    const s1 = apply(state, { type: 'discard', seat: 0, tile: findTile(state, 0, '5s') }).state;
    const r = apply(s1, { type: 'timeout', seat: 1 });
    expect(r.events[0]).toEqual({ type: 'timeout', seat: 1, inCall: true });
    expect(eventsFor(r.events, 1).some((e) => e.type === 'timeout')).toBe(true);
    for (const seat of [0, 2, 3]) expect(eventsFor(r.events, seat).some((e) => e.type === 'timeout')).toBe(false);
  });

  it('위장용 미리보기: 창이 안 열리는 타패도 "창 열림 직후"처럼 보임 (쯔모 전 단계)', () => {
    const { state } = createGame({ config: makeConfig(4), seed: 'x', wall: stackWall(4, RON_SETUP) });
    const quiet: Action = { type: 'discard', seat: 0, tile: findTile(state, 0, '6z') };
    const real = apply(state, quiet);
    expect(real.state.phase).toBe('turn'); // 실제로는 창이 안 열림
    const pv = previewUntilWindow(state, quiet);
    expect(pv.events.map((e) => e.type)).toEqual(['discard']); // 다음 쯔모 이벤트 없음
    expect(real.events.slice(0, pv.events.length)).toEqual(pv.events); // 실제 이벤트의 앞부분
    for (const seat of [0, 1, 2, 3]) {
      const v = getView(pv.state, seat);
      expect(v.phase).toBe('waiting');
      expect(v.turn).toBe(0);
      expect(v.legal).toEqual([]);
      expect(v.players[1]!.handCount).toBe(13);
    }
    // 진짜 창이 열린 경우 선택지 없는 사람이 보는 첫 화면과 같은 모양
    const loud = apply(state, { type: 'discard', seat: 0, tile: findTile(state, 0, '5s') });
    const a = getView(loud.state, 2);
    const b = getView(pv.state, 2);
    expect([a.phase, a.turn, a.pending, a.wallCount]).toEqual([b.phase, b.turn, b.pending, b.wallCount]);
  });
});

describe('제한 시간', () => {
  it('기본 20초, 시간 초과하면 쯔모기리 후 그 국 동안 5초', () => {
    const { state } = createGame({ config: makeConfig(4), seed: 'x', wall: stackWall(4, RON_SETUP) });
    expect([0, 1, 2, 3].map((seat) => timeLimitMs(state, seat))).toEqual([20000, 20000, 20000, 20000]);
    const drawn = state.players[0]!.drawn;
    const r = apply(state, { type: 'timeout', seat: 0 });
    expect(r.events[0]).toEqual({ type: 'timeout', seat: 0, inCall: false });
    const last = r.state.players[0]!.discards.at(-1)!;
    expect(last.tile).toBe(drawn);
    expect(last.tsumogiri).toBe(true);
    expect([0, 1, 2, 3].map((seat) => timeLimitMs(r.state, seat))).toEqual([5000, 20000, 20000, 20000]);
    expect(getView(r.state, 0).players[0]!.timeLimitMs).toBe(5000); // 본인에게만
    expect(getView(r.state, 2).players[0]!.timeLimitMs).toBeNull(); // 남의 제한 시간은 숨김
  });

  it('선언 창에서 시간 초과하면 패스 + 후리텐 + 5초', () => {
    const { state } = createGame({ config: makeConfig(4), seed: 'x', wall: stackWall(4, RON_SETUP) });
    const s1 = apply(state, { type: 'discard', seat: 0, tile: findTile(state, 0, '5s') }).state;
    const s2 = apply(s1, { type: 'timeout', seat: 1 }).state;
    expect(s2.phase).toBe('turn');
    expect(s2.players[1]!.furitenTemp).toBe(true);
    expect(timeLimitMs(s2, 1)).toBe(5000);
  });

  it('다음 국에는 20초로 복귀', () => {
    let s = createGame({ config: makeConfig(4), seed: 'x', wall: stackWall(4, RON_SETUP) }).state;
    s = apply(s, { type: 'timeout', seat: 0 }).state;
    expect(timeLimitMs(s, 0)).toBe(5000);
    for (let seat = 0; seat < 4; seat++) s = apply(s, { type: 'setConnected', seat, connected: false }).state;
    s = runDisconnected(s).state;
    expect(s.phase).toBe('roundEnd');
    expect(timeLimitMs(s, 0)).toBe(5000); // 결과 화면까지는 그 국
    s = apply(s, { type: 'nextRound' }).state;
    expect(timeLimitMs(s, 0)).toBe(20000);
  });

  it('행동할 차례가 아닌 자리의 시간 초과는 거부', () => {
    const { state } = createGame({ config: makeConfig(4), seed: 'x', wall: stackWall(4, RON_SETUP) });
    expect(() => apply(state, { type: 'timeout', seat: 2 })).toThrow();
  });

  it('행동 중 표시: 선언 창은 본인에게만, 남에게는 타패한 사람이 행동 중으로 보임', () => {
    const { state } = createGame({ config: makeConfig(4), seed: 'x', wall: stackWall(4, RON_SETUP) });
    expect(getView(state, 1).players.map((p) => p.acting)).toEqual([true, false, false, false]);
    const s1 = apply(state, { type: 'discard', seat: 0, tile: findTile(state, 0, '5s') }).state;
    expect(getView(s1, 1).players.map((p) => p.acting)).toEqual([false, true, false, false]);
    expect(getView(s1, 2).players.map((p) => p.acting)).toEqual([true, false, false, false]);
  });
});

describe('도중 유국', () => {
  it('구종구패: 선언자 손패는 공개', () => {
    const wall = stackWall(4, { hands: ['19m19p19s1234z23m5p'], draws: '5z' });
    const { state } = createGame({ config: makeConfig(4), seed: 'k', wall });
    const r = apply(state, { type: 'kyuushu', seat: 0 }).state.lastResult!;
    expect(r.abortReason).toBe('kyuushu');
    expect(r.hands[0]).toHaveLength(14);
    r.hands.slice(1).forEach((h, i) => expect(h !== null).toBe(r.tenpai.includes(i + 1)));
  });

  it('사개깡: 4번째 깡 뒤 타패를 울어도 유국', () => {
    const { state } = createGame({ config: makeConfig(4), seed: 'x', wall: stackWall(4, RON_SETUP) });
    const s1 = apply(state, { type: 'discard', seat: 0, tile: findTile(state, 0, '5s') }).state;
    // 깡 4회(2명 이상)가 이미 나온 상황을 가정
    const forced = structuredClone(s1);
    forced.kanSeats = [0, 2, 3, 0];
    const chi = legalActions(forced, 1).find((a) => a.type === 'chi')!;
    const r = apply(forced, chi).state;
    expect(r.phase).toBe('roundEnd');
    expect(r.lastResult!.abortReason).toBe('suukaikan');
    // 한 사람이 4번 깡한 경우는 유국 아님 (스깡쯔 가능)
    const single = structuredClone(s1);
    single.kanSeats = [2, 2, 2, 2];
    expect(apply(single, legalActions(single, 1).find((a) => a.type === 'chi')!).state.phase).toBe('turn');
  });
});

describe('리치', () => {
  it('첫 타패 리치는 더블 리치, 통과하면 1000점 공탁 + 일발', () => {
    const wall = stackWall(4, {
      hands: ['234567m234p67s88s', '1119m19p19s1234z5s', '2233m4466p2233s7z', '5577m3377p4477s7z'],
      draws: '6z',
    });
    const { state } = createGame({ config: makeConfig(4), seed: 'x', wall });
    const riichi = legalActions(state, 0).find((a) => a.type === 'discard' && a.riichi && kindOfId(a.tile) === one('6z'));
    expect(riichi).toBeDefined();
    const s1 = apply(state, riichi!).state;
    const p = s1.players[0]!;
    expect(p.riichi).toBe('double');
    expect(p.score).toBe(24000);
    expect(p.ippatsu).toBe(true);
    expect(s1.kyoutaku).toBe(1);
    expect(totalPoints(s1)).toBe(100000);
  });

  it('리치 후에는 쯔모한 패만 버릴 수 있음', () => {
    const wall = stackWall(4, {
      hands: ['234567m234p67s88s', '1119m19p19s1234z5s', '2233m4466p2233s7z', '5577m3377p4477s7z'],
      draws: '6z9p9s8p8m',
    });
    let s = createGame({ config: makeConfig(4), seed: 'x', wall }).state;
    s = apply(s, legalActions(s, 0).find((a) => a.type === 'discard' && a.riichi && kindOfId(a.tile) === one('6z'))!).state;
    // 나머지 3명은 쯔모기리
    for (let i = 0; i < 3; i++) s = apply(s, autoAction(s, s.turn)!).state;
    expect(s.turn).toBe(0);
    const discards = legalActions(s, 0).filter((a) => a.type === 'discard');
    expect(discards).toHaveLength(1);
    expect((discards[0] as Extract<PlayerAction, { type: 'discard' }>).tile).toBe(s.players[0]!.drawn);
  });
});

describe('접속 끊김 (공통 규칙 3)', () => {
  it('끊긴 사람에게는 론·울기 선택지가 없음', () => {
    let s = createGame({ config: makeConfig(4), seed: 'x', wall: stackWall(4, RON_SETUP) }).state;
    s = apply(s, { type: 'setConnected', seat: 1, connected: false }).state;
    s = apply(s, { type: 'discard', seat: 0, tile: findTile(s, 0, '5s') }).state;
    expect(s.phase).toBe('turn');
    expect(s.turn).toBe(1);
    // 론할 수 있던 패를 놓쳤으므로 시간 초과 패스와 똑같이 동순 후리텐
    expect(s.players[1]!.furitenTemp).toBe(true);
  });

  it('끊긴 사람 차례는 쯔모기리로 자동 진행, 화료하지 않음', () => {
    // 자리 1은 텐파이, 쯔모로 8s가 들어와도 화료하지 않고 버려야 함
    const wall = stackWall(4, { ...RON_SETUP, draws: '6z8s' });
    let s = createGame({ config: makeConfig(4), seed: 'x', wall }).state;
    s = apply(s, { type: 'setConnected', seat: 1, connected: false }).state;
    s = apply(s, { type: 'discard', seat: 0, tile: findTile(s, 0, '1z') }).state;
    expect(legalActions(s, 1).some((a) => a.type === 'tsumo')).toBe(true); // 접속 중이었다면 화료 가능
    const r = runDisconnected(s);
    const last = r.state.players[1]!.discards.at(-1)!;
    expect(kindOfId(last.tile)).toBe(one('8s'));
    expect(last.tsumogiri).toBe(true);
    expect(r.state.phase).not.toBe('roundEnd');
  });

  it('전원 끊기면 유국을 거쳐 반장전이 끝까지 진행되고 점수 합은 보존', () => {
    let s = createGame({ config: makeConfig(4), seed: 'all-dc' }).state;
    for (let seat = 0; seat < 4; seat++) s = apply(s, { type: 'setConnected', seat, connected: false }).state;
    let rounds = 0;
    while (s.phase !== 'gameEnd') {
      s = runDisconnected(s).state;
      expect(s.phase).toBe('roundEnd');
      expect(s.lastResult!.kind).not.toBe('win');
      // 손패는 텐파이한 사람만 공개, 텐파이 없으면 아무도 공개하지 않음
      s.lastResult!.hands.forEach((h, seat) => expect(h !== null).toBe(s.lastResult!.tenpai.includes(seat)));
      expect(s.lastResult!.deltas.reduce((a, b) => a + b, 0)).toBe(0);
      s = apply(s, { type: 'nextRound' }).state;
      rounds++;
      expect(rounds).toBeLessThan(100);
    }
    expect(s.standings!.reduce((a, x) => a + x.score, 0)).toBe(100000);
    expect(s.standings!.map((x) => x.rank)).toEqual([1, 2, 3, 4]);
  });

  it('재접속하면 다시 직접 행동', () => {
    let s = createGame({ config: makeConfig(4), seed: 'x', wall: stackWall(4, RON_SETUP) }).state;
    s = apply(s, { type: 'setConnected', seat: 1, connected: false }).state;
    s = apply(s, { type: 'setConnected', seat: 1, connected: true }).state;
    s = apply(s, { type: 'discard', seat: 0, tile: findTile(s, 0, '5s') }).state;
    expect(legalActions(s, 1).some((a) => a.type === 'ron')).toBe(true);
  });
});

describe('시점 / 이벤트', () => {
  it('다른 사람 손패와 쯔모패는 보이지 않음', () => {
    const { state, events } = createGame({ config: makeConfig(4), seed: 'v' });
    const v = getView(state, 1);
    expect(v.self.hand).toHaveLength(13);
    expect(v.players[0]).not.toHaveProperty('hand');
    expect(v.players[0]!.handCount).toBe(14);
    expect(v).not.toHaveProperty('wall');
    expect(v.legal).toEqual([]);
    const forOther = eventsFor(events, 1).find((e) => e.type === 'draw')!;
    expect(forOther).not.toHaveProperty('tile');
    const forSelf = eventsFor(events, 0).find((e) => e.type === 'draw')!;
    expect(forSelf).toHaveProperty('tile');
  });

  it('선언 창은 선택지가 있는 사람에게만 보이고, 나머지는 대기 상태로 보임', () => {
    const { state } = createGame({ config: makeConfig(4), seed: 'x', wall: stackWall(4, RON_SETUP) });
    const s1 = apply(state, { type: 'discard', seat: 0, tile: findTile(state, 0, '5s') }).state;
    expect(s1.phase).toBe('call');
    const holder = getView(s1, 1);
    expect(holder.phase).toBe('call');
    expect(holder.pending).toEqual({ from: 0, tile: findTile(state, 0, '5s'), kind: 'discard' });
    for (const seat of [0, 2, 3]) {
      const v = getView(s1, seat);
      expect(v.phase).toBe('waiting');
      expect(v.pending).toBeNull();
      expect(v.turn).toBe(0);
    }
  });

  it('역만 텐파이 연출은 본인에게만', () => {
    // 친: 스안커 단기 텐파이로 만들기 (111m222p333s444s + 5z, 쯔모 6z 버림)
    const wall = stackWall(4, { hands: ['111m222p333s444s5z'], draws: '6z' });
    const { state } = createGame({ config: makeConfig(4), seed: 'y', wall });
    const r = apply(state, { type: 'discard', seat: 0, tile: findTile(state, 0, '6z') });
    const e = r.events.find((x) => x.type === 'yakumanTenpai');
    expect(e).toEqual({ type: 'yakumanTenpai', seat: 0, status: 'confirmed' });
    expect(eventsFor(r.events, 1).some((x) => x.type === 'yakumanTenpai')).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// 무작위 대국: 가능한 행동 중 하나를 골라 끝까지 진행하며 불변식 검사
// ---------------------------------------------------------------------------

function pickAction(legal: PlayerAction[], rand: () => number): PlayerAction {
  const win = legal.find((a) => a.type === 'tsumo' || a.type === 'ron');
  if (win) return win;
  const riichi = legal.filter((a) => a.type === 'discard' && a.riichi);
  if (riichi.length && rand() < 0.5) return riichi[Math.floor(rand() * riichi.length)]!;
  const calls = legal.filter((a) => ['chi', 'pon', 'daiminkan', 'ankan', 'kakan', 'nuki'].includes(a.type));
  if (calls.length && rand() < 0.3) return calls[Math.floor(rand() * calls.length)]!;
  const pass = legal.find((a) => a.type === 'pass');
  if (pass) return pass;
  const discards = legal.filter((a) => a.type === 'discard' && !a.riichi);
  return discards[Math.floor(rand() * discards.length)] ?? legal[0]!;
}

function playRandomGame(players: 3 | 4, seed: string) {
  const rand = createRng(`agent:${seed}`);
  let s = createGame({ config: makeConfig(players), seed }).state;
  const initial = totalPoints(s);
  const kinds = new Set<string>();
  let steps = 0;
  while (s.phase !== 'gameEnd') {
    if (++steps > 50000) throw new Error('대국이 끝나지 않음');
    let action: Action;
    if (s.phase === 'roundEnd') {
      const res = s.lastResult!;
      kinds.add(res.kind);
      if (res.abortReason) kinds.add(`abort:${res.abortReason}`);
      // 화료가 아니면 점수 이동 합은 0 (화료는 공탁 회수분만큼 양수)
      if (res.kind !== 'win') expect(res.deltas.reduce((a, b) => a + b, 0)).toBe(0);
      else expect(res.deltas.reduce((a, b) => a + b, 0) % 1000).toBe(0);
      action = { type: 'nextRound' };
    } else {
      const seat = seatsToAct(s)[0]!;
      action = pickAction(legalActions(s, seat), rand);
    }
    const r = apply(s, action);
    for (const e of r.events) kinds.add(`event:${e.type}`);
    s = r.state;
    if (s.phase === 'turn' || s.phase === 'call') checkTileConservation(s);
    expect(totalPoints(s)).toBe(initial);
  }
  return { s, kinds };
}

// 판 수·시드는 환경변수로 늘릴 수 있다: FUZZ_GAMES=200 FUZZ_SEED=run2- pnpm test
const FUZZ_GAMES = Number(process.env.FUZZ_GAMES ?? 12);
const FUZZ_SEED = process.env.FUZZ_SEED ?? '';
const FUZZ_TIMEOUT = Math.max(120000, FUZZ_GAMES * 2000);

describe('무작위 대국', () => {
  it('4인 반장전 여러 판: 패 보존·점수 보존·정상 종료', () => {
    const kinds = new Set<string>();
    for (let g = 0; g < FUZZ_GAMES; g++) {
      const r = playRandomGame(4, `${FUZZ_SEED}four-${g}`);
      r.kinds.forEach((k) => kinds.add(k));
      expect(r.s.standings).toHaveLength(4);
    }
    // 주요 흐름이 실제로 일어났는지
    for (const k of ['win', 'exhaustive', 'event:call', 'event:kan', 'event:doraReveal', 'event:riichiEstablished']) {
      expect(kinds, k).toContain(k);
    }
  }, FUZZ_TIMEOUT);

  it('3인 반장전 여러 판', () => {
    for (let g = 0; g < FUZZ_GAMES; g++) {
      const r = playRandomGame(3, `${FUZZ_SEED}three-${g}`);
      expect(r.s.standings).toHaveLength(3);
      expect(r.s.standings!.reduce((a, x) => a + x.score, 0)).toBe(105000);
    }
  }, FUZZ_TIMEOUT);

  it('같은 시드 + 같은 행동이면 같은 결과 (결정적)', () => {
    const a = playRandomGame(4, 'det').s;
    const b = playRandomGame(4, 'det').s;
    expect(a.standings).toEqual(b.standings);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  }, 60000);
});

describe('2026-11-30 검토 반영', () => {
  it('사가리치: 4번째가 더블 리치여도 통과하면 유국 (리치 중인 사람은 울 수 없어 선언패는 론·통과만 가능)', () => {
    const wall = stackWall(4, {
      hands: ['234567m234p67s88s', '123m456m789m55p66p', '123s456s789s33p44p', '111p999p111s999s5z'],
      draws: '6z7z6z7z',
    });
    let s = createGame({ config: makeConfig(4), seed: 'x', wall }).state;
    for (let seat = 0; seat < 4; seat++) {
      const drawn = s.players[seat]!.drawn!;
      const riichi = legalActions(s, seat).find((a) => a.type === 'discard' && a.riichi && a.tile === drawn);
      expect(riichi).toBeDefined();
      s = apply(s, riichi!).state;
      if (seat < 3) expect(s.phase).toBe('turn');
    }
    expect(s.players.map((p) => p.riichi)).toEqual(['double', 'double', 'double', 'double']);
    expect(s.phase).toBe('roundEnd');
    expect(s.lastResult!.abortReason).toBe('suucha');
    expect(totalPoints(s)).toBe(100000);
  });

  it('리치 가능 산패 수: 4인 4장 이상, 3인 3장 이상', () => {
    const wall4 = stackWall(4, {
      hands: ['234567m234p67s88s', '1119m19p19s1234z5s', '2233m4466p2233s7z', '5577m3377p4477s7z'],
      draws: '6z',
    });
    const s4 = createGame({ config: makeConfig(4), seed: 'x', wall: wall4 }).state;
    const canRiichi = (st: GameState, left: number) => {
      const f = structuredClone(st);
      f.wall = f.wall.slice(0, left);
      return legalActions(f, f.turn).some((a) => a.type === 'discard' && a.riichi);
    };
    expect(canRiichi(s4, 4)).toBe(true);
    expect(canRiichi(s4, 3)).toBe(false);

    const wall3 = stackWall(3, { hands: ['123p456p789p11s22s'], draws: '5z' });
    const s3 = createGame({ config: makeConfig(3), seed: 'x', wall: wall3 }).state;
    expect(canRiichi(s3, 3)).toBe(true);
    expect(canRiichi(s3, 2)).toBe(false);
  });

  it('역이 없어 론할 수 없는 대기패를 보내도 동순 후리텐 (영구 후리텐 아님)', () => {
    // 자리 2: 123m456p789s55m68m → 7m 간짱 대기, 론하면 역 없음
    const wall = stackWall(4, { hands: ['1119m19p19s1234z7m', undefined, '123m456p789s5568m'], draws: '6z' });
    const config = makeConfig(4, { rules: makeRules({ localYaku: { renhou: false } }) }); // 첫 순번 인화(역) 제외
    let s = createGame({ config, seed: 'x', wall }).state;
    s = apply(s, { type: 'discard', seat: 0, tile: findTile(s, 0, '7m') }).state;
    expect(legalActions(s, 2).some((a) => a.type === 'ron')).toBe(false);
    expect(s.players[2]!.furitenTemp).toBe(true);
    expect(s.players[2]!.furitenRiichi).toBe(false);
    // 선언 창이 열려 있으면 모두 패스시키고 자리 2 차례까지 진행
    while (s.phase === 'call' || s.turn !== 2) s = apply(s, autoAction(s, seatsToAct(s)[0]!)!).state;
    expect(getView(s, 2).self.furiten).toBe(true);
    // 자기 타패로 동순 후리텐 해제
    const keep = s.players[2]!.drawn!;
    s = apply(s, { type: 'discard', seat: 2, tile: keep }).state;
    expect(s.players[2]!.furitenTemp).toBe(false);
  });
});
