import {
  type TileKind, CHUN, HAKU, HATSU,
  isDragon, isHonor, isSimple, isTerminal, isWind, isYaochu, toCounts,
} from './tile.js';
import type { HandStructure, TileSet } from './structure.js';
import { pairFu } from './fu.js';
import type { LocalYakuId, RuleConfig, WinContext } from './types.js';
import { isOpenMeld } from './types.js';

/**
 * 역 판정.
 *
 * 역 ID는 고정 문자열(UI·로그용), name은 표시용 한국어 이름.
 * 역만은 han 대신 yakuman(배수)을 가진다.
 * 로컬 역은 RuleConfig.localYaku 로 켜고 끈다.
 */

export interface YakuHit {
  id: string;
  name: string;
  han: number;
  /** 역만 배수 (1 = 역만, 2 = 더블 역만). 일반 역은 0 */
  yakuman: number;
}

const hit = (id: string, name: string, han: number): YakuHit => ({ id, name, han, yakuman: 0 });
const ykm = (id: string, name: string, mult: number): YakuHit => ({ id, name, han: 0, yakuman: mult });

const localOn = (rules: RuleConfig, id: LocalYakuId): boolean => rules.localYaku[id] === true;

const isTriplet = (s: TileSet): boolean => s.type === 'koutsu' || s.type === 'kantsu';
const isConcealedTriplet = (s: TileSet): boolean => isTriplet(s) && !s.open;
const setTiles = (s: TileSet): TileKind[] =>
  s.type === 'shuntsu' ? [s.tile, s.tile + 1, s.tile + 2] : new Array<TileKind>(s.type === 'kantsu' ? 4 : 3).fill(s.tile);
const setHasYaochu = (s: TileSet): boolean => setTiles(s).some(isYaochu);
const suitIndex = (k: TileKind): number => Math.floor(k / 9);

/** 구조에 포함된 모든 패(깡은 4장) */
export function structureTiles(s: HandStructure): TileKind[] {
  switch (s.form) {
    case 'standard':
      return [...s.sets.flatMap(setTiles), s.pair, s.pair];
    case 'chiitoitsu':
      return s.pairs.flatMap((p) => [p, p]);
    case 'kokushi':
      return [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33, s.pair];
  }
}

const GREEN = new Set<TileKind>([19, 20, 21, 23, 25, HATSU]); // 2 3 4 6 8s + 발
const BLACK = new Set<TileKind>([10, 12, 16, 27, 28, 29, 30]); // 2 4 8p + 동남서북
const DAISHARIN_NAMES = ['대수린', '대차륜', '대죽림']; // 만 / 통 / 삭

export interface YakuResult {
  /** 역만이 하나라도 있으면 역만만 담긴다 */
  yaku: YakuHit[];
  yakumanTotal: number;
}

export function isMenzen(ctx: WinContext): boolean {
  return !ctx.melds.some(isOpenMeld);
}

// ---------------------------------------------------------------------------
// 역만
// ---------------------------------------------------------------------------

function findYakuman(s: HandStructure, ctx: WinContext, rules: RuleConfig): YakuHit[] {
  const out: YakuHit[] = [];
  const dbl = rules.doubleYakuman ? 2 : 1;
  const tiles = structureTiles(s);
  const menzen = isMenzen(ctx);

  if (ctx.tenhou) out.push(ykm('tenhou', '천화', 1));
  if (ctx.chiihou) out.push(ykm('chiihou', '지화', 1));
  if (ctx.renhou && localOn(rules, 'renhou') && rules.renhouValue === 'yakuman') out.push(ykm('renhou', '인화', 1));

  if (s.form === 'kokushi') {
    out.push(s.wait === 'kokushi13' ? ykm('kokushi13', '국사무쌍 13면 대기', dbl) : ykm('kokushi', '국사무쌍', 1));
    return out;
  }

  // 자일색 / 대칠성(로컬)
  if (tiles.every(isHonor)) {
    if (s.form === 'chiitoitsu' && localOn(rules, 'daichisei')) {
      out.push(ykm('daichisei', '대칠성', rules.daichiseiMultiplier));
    } else {
      out.push(ykm('tsuuiisou', '자일색', 1));
    }
  }
  if (tiles.every((k) => GREEN.has(k))) out.push(ykm('ryuuiisou', '녹일색', 1));
  if (tiles.every(isTerminal)) out.push(ykm('chinroutou', '청노두', 1));

  // 로컬: 흑일색 (2·4·8통 + 풍패)
  if (localOn(rules, 'heiiisou') && tiles.every((k) => BLACK.has(k))) out.push(ykm('heiiisou', '흑일색', 1));
  // 로컬: 카가백만석 (만수만, 숫자 합 100)
  if (localOn(rules, 'kaga') && tiles.every((k) => k < 9) && tiles.reduce((a, k) => a + k + 1, 0) === 100) {
    out.push(ykm('kaga', '카가백만석', 2));
  }
  // 로컬: 대차륜/대수린/대죽림 (한 수트 연속 7종이 2장씩)
  if (localOn(rules, 'daisharin') && tiles.length === 14) {
    const suit = suitIndex(tiles[0]!);
    if (suit < 3 && tiles.every((k) => suitIndex(k) === suit)) {
      const c = toCounts(tiles).slice(suit * 9, suit * 9 + 9);
      for (let start = 0; start <= 2; start++) {
        if (c.every((n, i) => n === (i >= start && i < start + 7 ? 2 : 0))) {
          out.push(ykm('daisharin', DAISHARIN_NAMES[suit]!, 1));
          break;
        }
      }
    }
  }

  if (s.form !== 'standard') return out;
  const sets = s.sets;
  const triplets = sets.filter(isTriplet);
  const tripletOf = (k: TileKind) => triplets.some((t) => t.tile === k);

  // 로컬: 금문교 (한 수트 123·345·567·789)
  if (localOn(rules, 'kinmonkyou')) {
    for (let suit = 0; suit < 3; suit++) {
      const b = suit * 9;
      const shuntsuStarts = sets.filter((t) => t.type === 'shuntsu').map((t) => t.tile);
      if ([b, b + 2, b + 4, b + 6].every((x) => shuntsuStarts.includes(x))) {
        out.push(ykm('kinmonkyou', '금문교', 1));
        break;
      }
    }
  }
  // 로컬: 화조풍월 (5통·1삭·1통·자풍) / 풍화설월 (자풍·5통·백·1통)
  if (localOn(rules, 'kachoufuugetsu') && [13, 18, 9, ctx.seatWind].every(tripletOf)) {
    out.push(ykm('kachoufuugetsu', '화조풍월', 1));
  }
  if (localOn(rules, 'fuukasetsugetsu') && [ctx.seatWind, 13, HAKU, 9].every(tripletOf)) {
    out.push(ykm('fuukasetsugetsu', '풍화설월', 1));
  }

  // 사암각
  if (sets.filter(isConcealedTriplet).length === 4) {
    out.push(s.wait === 'tanki' ? ykm('suuankou_tanki', '스안커 단기', dbl) : ykm('suuankou', '스안커', 1));
  }
  // 대삼원 / 초삼원(로컬: 삼원패 3종 모두 깡, 대삼원 대체)
  if (triplets.filter((t) => isDragon(t.tile)).length === 3) {
    const allKan = triplets.filter((t) => isDragon(t.tile) && t.type === 'kantsu').length === 3;
    if (allKan && localOn(rules, 'chousangen')) out.push(ykm('chousangen', '초삼원', 2));
    else out.push(ykm('daisangen', '대삼원', 1));
  }
  // 사희화
  const windTriplets = triplets.filter((t) => isWind(t.tile)).length;
  if (windTriplets === 4) out.push(ykm('daisuushii', '대사희', dbl));
  else if (windTriplets === 3 && isWind(s.pair)) out.push(ykm('shousuushii', '소사희', 1));
  // 사깡쯔
  if (sets.filter((t) => t.type === 'kantsu').length === 4) out.push(ykm('suukantsu', '스깡쯔', 1));
  // 구련보등: 부로(안깡 포함) 없이 한 가지 수패로 1112345678999 + 1장
  if (ctx.melds.length === 0 && menzen) {
    const suit = suitIndex(tiles[0]!);
    if (suit < 3 && tiles.every((k) => suitIndex(k) === suit)) {
      const c = toCounts(tiles).slice(suit * 9, suit * 9 + 9);
      const need = [3, 1, 1, 1, 1, 1, 1, 1, 3];
      if (c.every((n, i) => n >= need[i]!)) {
        const before = toCounts(ctx.hand).slice(suit * 9, suit * 9 + 9);
        const junsei = before.every((n, i) => n === need[i]);
        out.push(junsei ? ykm('junsei_chuuren', '순정구련보등', dbl) : ykm('chuuren', '구련보등', 1));
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// 일반 역
// ---------------------------------------------------------------------------

function findYaku(s: HandStructure, ctx: WinContext, rules: RuleConfig): YakuHit[] {
  const out: YakuHit[] = [];
  const menzen = isMenzen(ctx);
  const tiles = structureTiles(s);
  const kuisagari = (closedHan: number) => (menzen ? closedHan : closedHan - 1);

  // 상황 역
  if (ctx.riichi === 'double') out.push(hit('double_riichi', '더블 리치', 2));
  else if (ctx.riichi === 'riichi') out.push(hit('riichi', '리치', 1));
  if (ctx.ippatsu && ctx.riichi && ctx.riichi !== 'none') out.push(hit('ippatsu', '일발', 1));
  if (menzen && ctx.isTsumo) out.push(hit('menzen_tsumo', '멘젠 쯔모', 1));
  if (ctx.lastTile && ctx.isTsumo && !ctx.rinshan) out.push(hit('haitei', '해저모월', 1));
  if (ctx.lastTile && !ctx.isTsumo) out.push(hit('houtei', '하저로어', 1));
  if (ctx.rinshan && ctx.isTsumo) out.push(hit('rinshan', '영상개화', 1));
  if (ctx.chankan && !ctx.isTsumo) out.push(hit('chankan', '창깡', 1));
  if (ctx.renhou && localOn(rules, 'renhou') && rules.renhouValue === 'mangan') out.push(hit('renhou', '인화', 5));

  // 패 구성 역 (공통)
  if (tiles.every(isSimple) && (menzen || rules.kuitan)) out.push(hit('tanyao', '탕야오', 1));

  const suits = new Set(tiles.filter((k) => !isHonor(k)).map(suitIndex));
  const hasHonor = tiles.some(isHonor);
  if (suits.size === 1 && !hasHonor) out.push(hit('chinitsu', '청일색', kuisagari(6)));
  else if (suits.size === 1 && hasHonor) out.push(hit('honitsu', '혼일색', kuisagari(3)));

  const allYaochu = tiles.every(isYaochu);
  if (allYaochu && hasHonor) out.push(hit('honroutou', '혼노두', 2)); // 전부 노두패면 청노두(역만)

  if (s.form === 'chiitoitsu') {
    out.push(hit('chiitoitsu', '치또이쯔', 2));
    return out;
  }
  if (s.form !== 'standard') return out;

  const sets = s.sets;
  const shuntsu = sets.filter((t) => t.type === 'shuntsu');
  const triplets = sets.filter(isTriplet);

  // 핑후
  if (menzen && shuntsu.length === 4 && pairFu(s.pair, ctx, rules) === 0 && s.wait === 'ryanmen') {
    out.push(hit('pinfu', '핑후', 1));
  }

  // 이배구 / 량페코
  if (menzen) {
    const byTile = new Map<TileKind, number>();
    for (const t of shuntsu) byTile.set(t.tile, (byTile.get(t.tile) ?? 0) + 1);
    let pairs = 0;
    for (const n of byTile.values()) pairs += Math.floor(n / 2);
    if (pairs >= 2) out.push(hit('ryanpeikou', '량페코', 3));
    else if (pairs === 1) out.push(hit('iipeikou', '이페코', 1));
  }

  // 역패
  for (const t of triplets) {
    if (t.tile === HAKU) out.push(hit('yakuhai_haku', '역패 백', 1));
    if (t.tile === HATSU) out.push(hit('yakuhai_hatsu', '역패 발', 1));
    if (t.tile === CHUN) out.push(hit('yakuhai_chun', '역패 중', 1));
    if (t.tile === ctx.seatWind) out.push(hit('yakuhai_seat', '자풍패', 1));
    if (t.tile === ctx.roundWind) out.push(hit('yakuhai_round', '장풍패', 1));
  }

  // 찬타 / 준찬타 (혼노두면 순자가 없어서 성립하지 않음)
  if (shuntsu.length > 0 && sets.every(setHasYaochu) && isYaochu(s.pair)) {
    if (hasHonor) out.push(hit('chanta', '찬타', kuisagari(2)));
    else out.push(hit('junchan', '준찬타', kuisagari(3)));
  }

  // 일기통관 / 순일기통관전대요구(로컬)
  const isChinitsu = suits.size === 1 && !hasHonor;
  for (let suit = 0; suit < 3; suit++) {
    const b = suit * 9;
    const ittsuStarts = [b, b + 3, b + 6];
    if (!ittsuStarts.every((x) => shuntsu.some((t) => t.tile === x))) continue;
    // 일기통관에 쓴 순자 3개를 빼고 남은 면자 1개 + 작두가 노두패를 포함하는지 (자패 없음)
    const rest = sets.slice();
    for (const x of ittsuStarts) rest.splice(rest.findIndex((t) => t.type === 'shuntsu' && t.tile === x), 1);
    const junchanRest = !hasHonor && rest.every(setHasYaochu) && isTerminal(s.pair);
    if (junchanRest && !isChinitsu && localOn(rules, 'junchan_ittsu')) {
      out.push(hit('junchan_ittsu', '순일기통관전대요구', kuisagari(4)));
    } else {
      out.push(hit('ittsu', '일기통관', kuisagari(2)));
    }
    break;
  }

  // 일색사보고(로컬): 한 수트 순자 4개가 1칸 또는 2칸씩 비껴남
  if (localOn(rules, 'suubukou') && shuntsu.length === 4) {
    const starts = shuntsu.map((t) => t.tile).sort((a, b) => a - b);
    const sameSuit = starts.every((x) => suitIndex(x) === suitIndex(starts[0]!));
    const step = starts[1]! - starts[0]!;
    if (sameSuit && (step === 1 || step === 2) && starts.every((x, i) => x === starts[0]! + step * i)) {
      out.push(hit('suubukou', '일색사보고', kuisagari(6)));
    }
  }

  // 삼색동순 / 삼색동각
  for (let n = 0; n < 9; n++) {
    if (n <= 6 && [n, n + 9, n + 18].every((x) => shuntsu.some((t) => t.tile === x))) {
      out.push(hit('sanshoku', '삼색동순', kuisagari(2)));
    }
    if ([n, n + 9, n + 18].every((x) => triplets.some((t) => t.tile === x))) {
      out.push(hit('sanshoku_doukou', '삼색동각', 2));
    }
  }

  if (triplets.length === 4) out.push(hit('toitoi', '또이또이', 2));
  if (sets.filter(isConcealedTriplet).length === 3) out.push(hit('sanankou', '산안커', 2));
  if (sets.filter((t) => t.type === 'kantsu').length === 3) out.push(hit('sankantsu', '산깡쯔', 2));
  if (triplets.filter((t) => isDragon(t.tile)).length === 2 && isDragon(s.pair)) {
    out.push(hit('shousangen', '소삼원', 2));
  }
  return out;
}

export function evaluateYaku(s: HandStructure, ctx: WinContext, rules: RuleConfig): YakuResult {
  let yakuman = findYakuman(s, ctx, rules);
  if (yakuman.length > 0) {
    if (!rules.yakumanStacking) {
      yakuman = [yakuman.reduce((a, b) => (b.yakuman > a.yakuman ? b : a))];
    }
    return { yaku: yakuman, yakumanTotal: yakuman.reduce((a, y) => a + y.yakuman, 0) };
  }
  return { yaku: findYaku(s, ctx, rules), yakumanTotal: 0 };
}
