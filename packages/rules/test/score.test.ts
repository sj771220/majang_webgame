import { describe, expect, it } from 'vitest';
import {
  EAST, SOUTH, WEST,
  basePointsFor, calcPayment, makeRules, parseKinds, scoreWin,
  type Meld, type RuleConfig, type ScoreResult, type WinContext,
} from '../src/index.js';

const k = parseKinds;
const one = (s: string) => k(s)[0]!;

/** 기본: 남가(자), 동장, 론 */
function ctx(hand: string, win: string, extra: Partial<WinContext> = {}): WinContext {
  return { hand: k(hand), melds: [], winTile: one(win), isTsumo: false, seatWind: SOUTH, roundWind: EAST, ...extra };
}
const chi = (t: string): Meld => ({ type: 'chi', tile: one(t) });
const pon = (t: string): Meld => ({ type: 'pon', tile: one(t) });
const ankan = (t: string): Meld => ({ type: 'ankan', tile: one(t) });
const minkan = (t: string): Meld => ({ type: 'minkan', tile: one(t) });

function score(c: WinContext, opts: { isDealer?: boolean; honba?: number } = {}, rules?: RuleConfig): ScoreResult {
  const r = scoreWin(c, { isDealer: opts.isDealer ?? false, honba: opts.honba ?? 0 }, rules);
  if (!r) throw new Error('화료 불가');
  return r;
}
const ids = (r: ScoreResult) => r.yaku.map((y) => y.id).sort();

describe('기본 점수', () => {
  it('핑후·탕야오·쯔모 3판20부 = 700/1300', () => {
    const r = score(ctx('234567m234p67s88s', '5s', { isTsumo: true }));
    expect(ids(r)).toEqual(['menzen_tsumo', 'pinfu', 'tanyao']);
    expect([r.han, r.fu]).toEqual([3, 20]);
    expect(r.payment).toEqual({ fromDealer: 1300, fromEachChild: 700, total: 2700 });
  });

  it('리치 간짱 론 1판40부 = 1300', () => {
    const r = score(ctx('123m456p789s13s99m', '2s', { riichi: 'riichi' }));
    expect(ids(r)).toEqual(['riichi']);
    expect(r.fu).toBe(40);
    expect(r.payment.total).toBe(1300);
  });

  it('치또이 리치 쯔모 4판25부 = 1600/3200', () => {
    const r = score(ctx('1122m3344p5566s7z', '7z', { isTsumo: true, riichi: 'riichi' }));
    expect(ids(r)).toEqual(['chiitoitsu', 'menzen_tsumo', 'riichi']);
    expect([r.han, r.fu]).toEqual([4, 25]);
    expect(r.payment).toEqual({ fromDealer: 3200, fromEachChild: 1600, total: 6400 });
  });

  it('량페코가 치또이보다 높으면 량페코로 계산', () => {
    const r = score(ctx('112233m445566p1z', '1z'));
    expect(ids(r)).toEqual(['ryanpeikou']);
    // 부저20 + 문전론10 + 단기2 + 장풍 작두2 = 34 → 40부
    expect([r.han, r.fu]).toEqual([3, 40]);
    expect(r.payment.total).toBe(5200);
  });

  it('친 론 1판30부 = 1500, 친 쯔모 500 all', () => {
    const ron = score(ctx('123m456p789s13s99m', '2s', { riichi: 'riichi', seatWind: EAST }), { isDealer: true });
    expect(ron.payment.total).toBe(2000); // 40부 → 1920 → 2000
    expect(calcPayment(30 * 8, false, { isDealer: true }, makeRules()).total).toBe(1500);
    expect(calcPayment(30 * 8, true, { isDealer: true }, makeRules())).toEqual({ fromEachChild: 500, total: 1500 });
  });

  it('본장: 론 +300, 쯔모 1인당 +100', () => {
    const base = 30 * 8;
    expect(calcPayment(base, false, { isDealer: false, honba: 2 }, makeRules()).total).toBe(1000 + 600);
    expect(calcPayment(base, true, { isDealer: false, honba: 1 }, makeRules())).toEqual({
      fromDealer: 600, fromEachChild: 400, total: 1400,
    });
  });

  it('도라: 표시패 다음 패', () => {
    const r = score(ctx('123m456p789s13s99m', '2s', { riichi: 'riichi', doraIndicators: [one('8m')], uraIndicators: [one('1s')] }));
    expect(r.dora).toEqual({ dora: 2, ura: 1, red: 0, nuki: 0 }); // 9m×2, 2s×1
    expect(r.han).toBe(4);
  });

  it('뒷도라는 리치가 아니면 세지 않음', () => {
    const r = score(ctx('234567m234p67s88s', '5s', { isTsumo: true, uraIndicators: [one('1m')] }));
    expect(r.dora.ura).toBe(0);
  });
});

describe('한도', () => {
  it('만관~역만 기본점', () => {
    const rules = makeRules();
    expect(basePointsFor(5, 30, rules)).toEqual({ base: 2000, limit: 'mangan' });
    expect(basePointsFor(4, 40, rules)).toEqual({ base: 2000, limit: 'mangan' });
    expect(basePointsFor(6, 30, rules).limit).toBe('haneman');
    expect(basePointsFor(8, 30, rules).limit).toBe('baiman');
    expect(basePointsFor(11, 30, rules).limit).toBe('sanbaiman');
    expect(basePointsFor(13, 30, rules)).toEqual({ base: 8000, limit: 'kazoe' });
    expect(basePointsFor(13, 30, makeRules({ kazoeYakuman: false })).limit).toBe('sanbaiman');
  });

  it('절상 만관 옵션', () => {
    expect(basePointsFor(4, 30, makeRules()).base).toBe(1920);
    expect(basePointsFor(4, 30, makeRules({ kiriageMangan: true })).base).toBe(2000);
    expect(basePointsFor(3, 60, makeRules({ kiriageMangan: true })).base).toBe(2000);
  });
});

describe('대기 해석과 부수', () => {
  it('샤보 론: 론한 커쯔는 명커 → 또이또이+산안커, 스안커 아님', () => {
    const r = score(ctx('111m222p333s4466s', '6s'));
    expect(ids(r)).toEqual(['sanankou', 'toitoi']);
    // 20 + 10 + 111m안커8 + 222p안커4 + 333s안커4 + 666s명커2 = 48 → 50
    expect([r.han, r.fu]).toEqual([4, 50]);
    expect(r.limit).toBe('mangan');
    expect(r.payment.total).toBe(8000);
  });

  it('같은 손 쯔모면 스안커', () => {
    const r = score(ctx('111m222p333s4466s', '6s', { isTsumo: true }));
    expect(ids(r)).toEqual(['suuankou']);
    expect(r.payment).toEqual({ fromDealer: 16000, fromEachChild: 8000, total: 32000 });
  });

  it('울어서 20부면 30부 (쿠이탕)', () => {
    const r = score(ctx('567p678s22s56m', '4m', { melds: [chi('2m')] }));
    expect(ids(r)).toEqual(['tanyao']);
    expect([r.han, r.fu]).toEqual([1, 30]);
    expect(r.payment.total).toBe(1000);
  });

  it('쿠이탕 끄면 역 없음', () => {
    const c = ctx('567p678s22s56m', '4m', { melds: [chi('2m')] });
    expect(scoreWin(c, { isDealer: false }, makeRules({ kuitan: false }))).toBeNull();
  });

  it('도라만 있고 역이 없으면 화료 불가', () => {
    // 123m(치) 789m 567p 678s 22s, 도라 9m
    const c = ctx('567p678s22s78m', '9m', { melds: [chi('1m')], doraIndicators: [one('8m')] });
    expect(scoreWin(c, { isDealer: false })).toBeNull();
  });

  it('연풍 작두는 4부(옵션 2부), 역패 작두가 있으면 핑후 아님', () => {
    const c = ctx('234567m234p67s11z', '5s', { seatWind: EAST, roundWind: EAST, riichi: 'riichi' });
    const r = score(c, { isDealer: true });
    expect(ids(r)).toEqual(['riichi']);
    expect(r.fuDetails).toContainEqual({ label: '역패 작두', fu: 4 });
    const r2 = score(c, { isDealer: true }, makeRules({ doubleWindPairFu: 2 }));
    expect(r2.fuDetails).toContainEqual({ label: '역패 작두', fu: 2 });
  });

  it('간짱/양면 두 해석이 가능하면 높은 쪽 (23345m + 4m)', () => {
    const r = score(ctx('23345m678p234s99p', '4m', { riichi: 'riichi' }));
    // 양면(234m+345m 중 234m에 화료) → 핑후 2판30부 = 2000 > 간짱 1판40부 = 1300
    expect(ids(r)).toEqual(['pinfu', 'riichi']);
    expect(r.structure.form === 'standard' && r.structure.wait).toBe('ryanmen');
    expect(r.payment.total).toBe(2000);
  });
});

describe('일반 역', () => {
  it('일기통관 (울면 1판)', () => {
    const r = score(ctx('123456789m1p', '1p', { melds: [pon('5z')] }));
    expect(ids(r)).toEqual(['ittsu', 'yakuhai_haku']);
    expect(r.han).toBe(2);
  });

  it('삼색동순 + 핑후', () => {
    const r = score(ctx('123m123p23s456s99p', '1s', { riichi: 'riichi' }));
    expect(ids(r)).toEqual(['pinfu', 'riichi', 'sanshoku']);
    expect(r.han).toBe(4);
  });

  it('혼일색 + 역패 + 찬타', () => {
    const r = score(ctx('123m789m111z55z99m', '5z'));
    // 샤보 론: 백 명커 → 역패 백
    expect(ids(r)).toEqual(['chanta', 'honitsu', 'yakuhai_haku', 'yakuhai_round']);
    expect(r.han).toBe(3 + 2 + 1 + 1);
  });

  it('준찬타 + 삼색', () => {
    const r = score(ctx('123m123p123s789s9m', '9m'));
    expect(ids(r)).toEqual(['junchan', 'sanshoku']);
    expect(r.han).toBe(5);
  });

  it('청일색 (울면 5판)', () => {
    const r = score(ctx('1123456789p', '1p', { melds: [pon('9p')] }));
    expect(ids(r)).toContain('chinitsu');
    expect(r.yaku.find((y) => y.id === 'chinitsu')!.han).toBe(5);
  });

  it('혼노두 + 또이또이', () => {
    const r = score(ctx('111m999p11s22z', '2z', { melds: [pon('1z')] }));
    expect(ids(r)).toEqual(['honroutou', 'toitoi', 'yakuhai_round', 'yakuhai_seat']);
  });

  it('소삼원', () => {
    const r = score(ctx('555z666z77z234m99p', '9p'));
    expect(ids(r)).toEqual(['shousangen', 'yakuhai_haku', 'yakuhai_hatsu']);
  });

  it('산깡쯔', () => {
    const r = score(ctx('234p5s', '5s', { melds: [ankan('1m'), minkan('9p'), minkan('2z')] }));
    expect(ids(r)).toContain('sankantsu');
  });

  it('해저모월 / 영상개화 / 창깡 / 일발 / 더블리치', () => {
    const base = '234567m234p67s88s';
    expect(ids(score(ctx(base, '5s', { isTsumo: true, lastTile: true })))).toContain('haitei');
    expect(ids(score(ctx(base, '5s', { lastTile: true })))).toContain('houtei');
    expect(ids(score(ctx(base, '5s', { isTsumo: true, rinshan: true })))).toContain('rinshan');
    expect(ids(score(ctx(base, '5s', { chankan: true })))).toContain('chankan');
    const r = score(ctx(base, '5s', { riichi: 'double', ippatsu: true }));
    expect(ids(r)).toEqual(['double_riichi', 'ippatsu', 'pinfu', 'tanyao']);
  });
});

describe('역만', () => {
  it('국사 13면 대기 = 더블 역만', () => {
    const r = score(ctx('19m19p19s1234567z', '1m'));
    expect(ids(r)).toEqual(['kokushi13']);
    expect(r.yakumanMultiplier).toBe(2);
    expect(r.payment.total).toBe(64000);
  });

  it('더블 역만 옵션 끄면 국사13면도 1배', () => {
    const r = score(ctx('19m19p19s1234567z', '1m'), {}, makeRules({ doubleYakuman: false }));
    expect(r.yakumanMultiplier).toBe(1);
  });

  it('스안커 단기 = 더블', () => {
    const r = score(ctx('111m222p333s444s5z', '5z'));
    expect(ids(r)).toEqual(['suuankou_tanki']);
    expect(r.yakumanMultiplier).toBe(2);
  });

  it('역만 중첩: 대삼원 + 자일색 + 스안커 단기 = 4배', () => {
    const c = ctx('555z666z777z111z2z', '2z', { isTsumo: true });
    const r = score(c);
    expect(ids(r)).toEqual(['daisangen', 'suuankou_tanki', 'tsuuiisou']);
    expect(r.yakumanMultiplier).toBe(4);
    expect(r.payment.total).toBe(128000);
    expect(score(c, {}, makeRules({ yakumanStacking: false })).yakumanMultiplier).toBe(2);
  });

  it('대칠성(로컬): 자패 치또이 = 더블 역만, 끄면 자일색', () => {
    const c = ctx('1122334455667z', '7z');
    const r = score(c);
    expect(ids(r)).toEqual(['daichisei']);
    expect(r.yakumanMultiplier).toBe(2);
    const off = score(c, {}, makeRules({ localYaku: { daichisei: false } }));
    expect(ids(off)).toEqual(['tsuuiisou']);
  });

  it('순정구련보등 = 더블, 일반 구련보등 = 1배', () => {
    expect(ids(score(ctx('1112345678999m', '5m')))).toEqual(['junsei_chuuren']);
    expect(ids(score(ctx('1112345678899m', '9m')))).toEqual(['chuuren']);
  });

  it('대사희(더블) / 소사희', () => {
    expect(score(ctx('111z222z333z444z5m', '5m')).yaku.map((y) => y.id)).toContain('daisuushii');
    const r = score(ctx('111z222z333z44z23m', '1m'));
    expect(ids(r)).toEqual(['shousuushii']);
  });

  it('녹일색 / 청노두 / 스깡쯔', () => {
    expect(ids(score(ctx('223344s666s888s6z', '6z')))).toContain('ryuuiisou');
    expect(ids(score(ctx('111m999m111p99p11s', '1s')))).toContain('chinroutou');
    const r = score(ctx('5z', '5z', { melds: [ankan('1m'), minkan('9p'), ankan('2z'), minkan('3s')] }));
    expect(ids(r)).toEqual(['suukantsu']);
  });

  it('천화 / 지화 / 인화', () => {
    const base = '234567m234p67s88s';
    expect(ids(score(ctx(base, '5s', { isTsumo: true, seatWind: EAST, tenhou: true }), { isDealer: true }))).toEqual(['tenhou']);
    expect(ids(score(ctx(base, '5s', { isTsumo: true, chiihou: true })))).toEqual(['chiihou']);
    // 인화 기본값: 만관 취급(5판짜리 역)
    const renhou = score(ctx(base, '5s', { renhou: true }));
    expect(renhou.limit).toBe('haneman'); // 인화5 + 핑후 + 탕야오 = 7판
    expect(score(ctx(base, '5s', { renhou: true }), {}, makeRules({ renhouValue: 'yakuman' })).limit).toBe('yakuman');
  });
});

describe('삼마', () => {
  const sanma = makeRules({ players: 3 });
  it('쯔모손: 자 쯔모 2판20부 = 700 + 400', () => {
    const p = calcPayment(20 * 16, true, { isDealer: false }, sanma);
    expect(p).toEqual({ fromDealer: 700, fromEachChild: 400, total: 1100 });
  });
  it('절반 분담: 없는 자 몫 400을 200씩', () => {
    const p = calcPayment(20 * 16, true, { isDealer: false }, makeRules({ players: 3, sanmaTsumo: 'split' }));
    expect(p).toEqual({ fromDealer: 900, fromEachChild: 600, total: 1500 });
  });
  it('북 뽑기는 도라로 계산, 도라 표시패가 서(西)면 북도 도라', () => {
    const r = score(ctx('123m456p789s13s99m', '2s', { riichi: 'riichi', nukiCount: 2, doraIndicators: [WEST] }), {}, sanma);
    expect(r.dora).toEqual({ dora: 2, ura: 0, red: 0, nuki: 2 });
  });
});
