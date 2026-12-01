import { describe, expect, it } from 'vitest';
import { kindOfId, parseKinds } from '@riichi/rules';
import { apply, createGame, discardHint, getView, makeConfig, waitHints } from '../src/index.js';
import { stackWall } from './helpers.js';

// 친(자리 0, 동장 동가): 234m 567p 234s 66s 1z 9m + 쯔모 1z → 9m을 버리면 6s·1z 샤보 대기
const setup = () => {
  const wall = stackWall(4, { hands: ['234m567p234s66s9m1z'], draws: '1z', dora: '9p' });
  return createGame({ config: makeConfig(4), seed: 'h', wall }).state;
};
const K = (s: string) => parseKinds(s)[0]!;

describe('화면 힌트 (대기패·남은 장수·예상 역)', () => {
  it('내 차례: 텐파이가 되는 타패만 힌트, 대기별 남은 장수와 론/쯔모 예상 역', () => {
    const s = setup();
    const view = getView(s, 0);
    const m9 = view.self.hand.find((t) => kindOfId(t) === K('9m'))!;
    const h = discardHint(view, m9)!;
    expect(h.waits.map((w) => w.kind).sort((a, b) => a - b)).toEqual([K('6s'), K('1z')]);
    const s6 = h.waits.find((w) => w.kind === K('6s'))!;
    const e1 = h.waits.find((w) => w.kind === K('1z'))!;
    expect(s6.remaining).toBe(2);
    expect(e1.remaining).toBe(2);
    // 6s 론은 역 없음(멘젠 론, 역패·탕야오 아님), 쯔모는 멘젠쯔모
    expect(s6.ron).toBeNull();
    expect(s6.tsumo!.yaku.map((y) => y.id)).toContain('menzen_tsumo');
    // 1z(동)는 더블 동 역패
    expect(e1.ron!.han).toBeGreaterThanOrEqual(2);
    expect(e1.furiten).toBe(false);
    // 텐파이가 안 되는 타패는 null
    const m2 = view.self.hand.find((t) => kindOfId(t) === K('2m'))!;
    expect(discardHint(view, m2)).toBeNull();
  });

  it('리치 기준이면 리치 판이 붙어 역 없는 대기도 론 가능', () => {
    const view = getView(setup(), 0);
    const m9 = view.self.hand.find((t) => kindOfId(t) === K('9m'))!;
    const s6 = discardHint(view, m9, { riichi: true })!.waits.find((w) => w.kind === K('6s'))!;
    expect(s6.ron!.yaku.map((y) => y.id)).toEqual(['riichi']);
    expect(s6.ron!.points).toBeGreaterThan(0);
  });

  it('타패 후 텐파이면 지금 대기 힌트, 버린 패가 대기면 후리텐 표시', () => {
    let s = setup();
    const m9 = s.players[0]!.hand.find((t) => kindOfId(t) === K('9m'))!;
    s = apply(s, { type: 'discard', seat: 0, tile: m9 }).state;
    const view = getView(s, 0);
    const w = waitHints(view);
    expect(w.map((x) => x.kind).sort((a, b) => a - b)).toEqual([K('6s'), K('1z')]);
    expect(w.every((x) => !x.furiten)).toBe(true);
  });

  it('대기패를 스스로 버리는 타패는 후리텐으로 표시', () => {
    // 234m 567p 234s 666s 1z + 쯔모 1z → 6s를 버려도 6s·1z 대기지만 6s는 내 버림패
    const s = createGame({ config: makeConfig(4), seed: 'f', wall: stackWall(4, { hands: ['234m567p234s666s1z'], draws: '1z', dora: '9p' }) }).state;
    const view = getView(s, 0);
    const s6 = view.self.hand.find((t) => kindOfId(t) === K('6s'))!;
    const w = discardHint(view, s6)!.waits;
    expect(w.find((x) => x.kind === K('6s'))!.furiten).toBe(true);
    expect(w.find((x) => x.kind === K('6s'))!.remaining).toBe(1); // 손 2장 + 버린 1장
    expect(w.find((x) => x.kind === K('1z'))!.furiten).toBe(false);
  });

  it('텐파이가 아니면 대기 힌트 없음', () => {
    const s = createGame({ config: makeConfig(4), seed: 'nt', wall: stackWall(4, { hands: ['159m159p159s1234z'], draws: '7z' }) }).state;
    expect(waitHints(getView(s, 0))).toEqual([]);
  });
});
