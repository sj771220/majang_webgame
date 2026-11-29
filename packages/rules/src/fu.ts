import { type TileKind, isDragon, isYaochu } from './tile.js';
import type { HandStructure } from './structure.js';
import type { RuleConfig, WinContext } from './types.js';

export interface FuDetail {
  label: string;
  fu: number;
}

export interface FuResult {
  /** 10 단위 절상 후 */
  fu: number;
  /** 절상 전 내역 */
  details: FuDetail[];
}

/** 작두 부수: 삼원패 2, 자풍 2, 장풍 2 (연풍은 룰 설정 2 또는 4) */
export function pairFu(pair: TileKind, ctx: WinContext, rules: RuleConfig): number {
  if (isDragon(pair)) return 2;
  const seat = pair === ctx.seatWind;
  const round = pair === ctx.roundWind;
  if (seat && round) return rules.doubleWindPairFu;
  return seat || round ? 2 : 0;
}

/**
 * 부수 계산.
 * @param menzen 문전(부로 없음, 안깡은 허용) 여부
 * @param pinfu 핑후 성립 여부 (역 판정 결과)
 */
export function computeFu(s: HandStructure, ctx: WinContext, rules: RuleConfig, menzen: boolean, pinfu: boolean): FuResult {
  if (s.form === 'chiitoitsu') return { fu: 25, details: [{ label: '치또이', fu: 25 }] };
  if (s.form === 'kokushi') return { fu: 0, details: [] }; // 역만이라 부수 무관

  if (pinfu) {
    return ctx.isTsumo
      ? { fu: 20, details: [{ label: '핑후 쯔모', fu: 20 }] }
      : { fu: 30, details: [{ label: '부저', fu: 20 }, { label: '문전 론', fu: 10 }] };
  }

  const details: FuDetail[] = [{ label: '부저', fu: 20 }];
  if (menzen && !ctx.isTsumo) details.push({ label: '문전 론', fu: 10 });
  if (ctx.isTsumo) details.push({ label: '쯔모', fu: 2 });

  for (const set of s.sets) {
    if (set.type === 'shuntsu') continue;
    let fu = set.open ? 2 : 4;
    if (isYaochu(set.tile)) fu *= 2;
    if (set.type === 'kantsu') fu *= 4;
    const kind = set.type === 'kantsu' ? (set.open ? '명깡' : '안깡') : set.open ? '명커' : '안커';
    details.push({ label: `${kind}${isYaochu(set.tile) ? '(요구패)' : ''}`, fu });
  }

  const pf = pairFu(s.pair, ctx, rules);
  if (pf) details.push({ label: '역패 작두', fu: pf });

  if (s.wait === 'kanchan' || s.wait === 'penchan' || s.wait === 'tanki') {
    const name = { kanchan: '간짱', penchan: '변짱', tanki: '단기' }[s.wait];
    details.push({ label: `${name} 대기`, fu: 2 });
  }

  const raw = details.reduce((a, d) => a + d.fu, 0);
  // 울어서 부수가 20부뿐인 손(쿠이핑후형)은 30부
  const fu = !menzen && raw === 20 ? 30 : Math.ceil(raw / 10) * 10;
  return { fu, details };
}
