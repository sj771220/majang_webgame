import { type TileKind, NORTH, doraFromIndicator } from './tile.js';
import { type HandStructure, buildStructures } from './structure.js';
import { type FuDetail, computeFu } from './fu.js';
import { type YakuHit, evaluateYaku, isMenzen, structureTiles } from './yaku.js';
import { type RuleConfig, type WinContext, DEFAULT_RULES } from './types.js';

export type Limit = 'none' | 'mangan' | 'haneman' | 'baiman' | 'sanbaiman' | 'kazoe' | 'yakuman';

export const LIMIT_NAMES: Record<Limit, string> = {
  none: '',
  mangan: '만관',
  haneman: '하네만',
  baiman: '배만',
  sanbaiman: '삼배만',
  kazoe: '헤아림 역만',
  yakuman: '역만',
};

export interface DoraCount {
  dora: number;
  ura: number;
  red: number;
  nuki: number;
}

/**
 * 지불.
 * - 론: fromDiscarder 를 방총자가 지불.
 * - 쯔모(친 화료): fromEachChild 를 자 전원이 지불.
 * - 쯔모(자 화료): fromDealer 를 친이, fromEachChild 를 다른 자가 지불.
 * total 은 화료자가 받는 합계(본장 포함, 공탁 리치봉 제외 — 공탁은 엔진이 처리).
 */
export interface Payment {
  fromDiscarder?: number;
  fromDealer?: number;
  fromEachChild?: number;
  total: number;
}

export interface ScoreResult {
  structure: HandStructure;
  yaku: YakuHit[];
  dora: DoraCount;
  /** 역 + 도라 판수 (역만이면 0) */
  han: number;
  fu: number;
  fuDetails: FuDetail[];
  /** 역만 배수 합 (헤아림 역만은 1). 역만이 아니면 0 */
  yakumanMultiplier: number;
  limit: Limit;
  /** 기본점 (부 × 2^(판+2), 한도 적용) */
  basePoints: number;
  payment: Payment;
}

export interface PaymentOptions {
  isDealer: boolean;
  honba?: number;
}

const ceil100 = (x: number): number => Math.ceil(x / 100) * 100;

export function countDora(ctx: WinContext, tiles: TileKind[], rules: RuleConfig): DoraCount {
  const sanma = rules.players === 3;
  const nuki = ctx.nukiCount ?? 0;
  const countFor = (indicators: TileKind[] | undefined) => {
    let n = 0;
    for (const ind of indicators ?? []) {
      const d = doraFromIndicator(ind, sanma);
      n += tiles.filter((k) => k === d).length;
      if (d === NORTH) n += nuki; // 뽑은 북도 도라로 센다
    }
    return n;
  };
  const riichi = ctx.riichi === 'riichi' || ctx.riichi === 'double';
  return {
    dora: countFor(ctx.doraIndicators),
    ura: riichi ? countFor(ctx.uraIndicators) : 0,
    red: ctx.redCount ?? 0,
    nuki,
  };
}

export function basePointsFor(han: number, fu: number, rules: RuleConfig): { base: number; limit: Limit } {
  if (han >= 13 && rules.kazoeYakuman) return { base: 8000, limit: 'kazoe' };
  if (han >= 11) return { base: 6000, limit: 'sanbaiman' };
  if (han >= 8) return { base: 4000, limit: 'baiman' };
  if (han >= 6) return { base: 3000, limit: 'haneman' };
  if (han >= 5) return { base: 2000, limit: 'mangan' };
  const base = fu * 2 ** (han + 2);
  if (base >= 2000) return { base: 2000, limit: 'mangan' };
  if (rules.kiriageMangan && base === 1920) return { base: 2000, limit: 'mangan' };
  return { base, limit: 'none' };
}

export function calcPayment(base: number, isTsumo: boolean, opts: PaymentOptions, rules: RuleConfig): Payment {
  const honba = opts.honba ?? 0;
  const players = rules.players;
  const payers = players - 1;

  if (!isTsumo) {
    const pts = ceil100(base * (opts.isDealer ? 6 : 4)) + 100 * payers * honba;
    return { fromDiscarder: pts, total: pts };
  }

  const split = players === 3 && rules.sanmaTsumo === 'split';
  if (opts.isDealer) {
    let each = ceil100(base * 2);
    if (split) each += ceil100(each / 2); // 없는 자의 몫을 둘이 반씩
    each += 100 * honba;
    return { fromEachChild: each, total: each * payers };
  }
  let dealer = ceil100(base * 2);
  let child = ceil100(base);
  if (split) {
    const missing = ceil100(child / 2);
    dealer += missing;
    child += missing;
  }
  dealer += 100 * honba;
  child += 100 * honba;
  return { fromDealer: dealer, fromEachChild: child, total: dealer + child * (payers - 1) };
}

function scoreStructure(s: HandStructure, ctx: WinContext, rules: RuleConfig, opts: PaymentOptions): ScoreResult | null {
  const { yaku, yakumanTotal } = evaluateYaku(s, ctx, rules);
  if (yaku.length === 0) return null; // 역 없음 (도라만으로는 화료 불가)

  const menzen = isMenzen(ctx);
  const dora = countDora(ctx, structureTiles(s), rules);

  if (yakumanTotal > 0) {
    const base = 8000 * yakumanTotal;
    return {
      structure: s, yaku, dora, han: 0, fu: 0, fuDetails: [],
      yakumanMultiplier: yakumanTotal, limit: 'yakuman', basePoints: base,
      payment: calcPayment(base, ctx.isTsumo, opts, rules),
    };
  }

  const pinfu = yaku.some((y) => y.id === 'pinfu');
  const { fu, details } = computeFu(s, ctx, rules, menzen, pinfu);
  const han = yaku.reduce((a, y) => a + y.han, 0) + dora.dora + dora.ura + dora.red + dora.nuki;
  const { base, limit } = basePointsFor(han, fu, rules);
  return {
    structure: s, yaku, dora, han, fu, fuDetails: details,
    yakumanMultiplier: limit === 'kazoe' ? 1 : 0, limit, basePoints: base,
    payment: calcPayment(base, ctx.isTsumo, opts, rules),
  };
}

/**
 * 화료 점수 계산. 가능한 모든 해석 중 가장 높은 점수를 돌려준다.
 * 화료형이 아니거나 역이 없으면 null.
 */
export function scoreWin(ctx: WinContext, opts: PaymentOptions, rules: RuleConfig = DEFAULT_RULES): ScoreResult | null {
  let best: ScoreResult | null = null;
  for (const s of buildStructures(ctx)) {
    const r = scoreStructure(s, ctx, rules, opts);
    if (!r) continue;
    if (
      !best ||
      r.payment.total > best.payment.total ||
      (r.payment.total === best.payment.total && (r.han > best.han || (r.han === best.han && r.fu > best.fu)))
    ) {
      best = r;
    }
  }
  return best;
}
