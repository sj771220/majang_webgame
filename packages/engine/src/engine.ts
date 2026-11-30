import {
  type TileId, type TileKind,
  NORTH, calcPayment, isHonor, isRedId, isYaochu, kindOfId, toCounts, waits, yakumanTenpai,
} from '@riichi/rules';
import { createRng, shuffle } from './rng.js';
import {
  actionKey, distinctByRed, evaluateWin, isFuriten, isMenzenPlayer, kinds, meldTiles,
  nextSeat, pickKind, playerWaits, redCount, removeIds, roundWindKind, seatWindOf, visibleDora, visibleUra,
} from './helpers.js';
import type {
  AbortReason, Action, ApplyResult, EngineMeld, FinalStanding, GameConfig, GameEvent, GameState,
  PendingCall, PendingKind, PlayerAction, PlayerState, RoundResult, Seat, WinResult,
} from './types.js';

/**
 * 게임 진행 상태 머신.
 *
 *   createGame(opts)            → 첫 국 배패 + 친 첫 쯔모까지 진행된 상태
 *   legalActions(state, seat)   → 그 자리가 지금 할 수 있는 행동 목록
 *   apply(state, action)        → 새 상태 + 이벤트 (입력 상태는 바꾸지 않음)
 *
 * 흐름: 쯔모 → (타패 | 쯔모화료 | 깡 | 북뽑기 | 구종구패) → 울기/론 선언 창 → 다음 쯔모 ...
 * 국이 끝나면 phase = 'roundEnd' 가 되고, 시스템이 nextRound 를 보내면 다음 국(또는 게임 종료)으로 간다.
 */

type Events = GameEvent[];

export interface CreateGameOptions {
  config: GameConfig;
  /** 산패 시드 (서버가 암호학적 난수로 생성) */
  seed: string;
  /** 테스트용: 첫 국 산패를 직접 지정 (앞에서부터 자리 순으로 13장씩 배패, 뒤 14장은 왕패) */
  wall?: TileId[];
}

// ---------------------------------------------------------------------------
// 생성 / 국 시작
// ---------------------------------------------------------------------------

function freshPlayer(score: number): PlayerState {
  return {
    score, connected: true, hand: [], drawn: null, melds: [], discards: [], nuki: [],
    riichi: 'none', riichiPending: 'none', ippatsu: false, furitenTemp: false, furitenRiichi: false,
    kuikaeBan: [], hasDiscarded: false, yakumanStatus: 'none', timedOut: false,
  };
}

export function createGame(opts: CreateGameOptions): ApplyResult {
  const { config } = opts;
  const s: GameState = {
    config,
    seed: opts.seed,
    players: Array.from({ length: config.players }, () => freshPlayer(config.startingPoints)),
    roundWind: 0, dealer: 0, honba: 0, kyoutaku: 0, roundCounter: 0,
    wall: [], deadWall: { rinshan: [], indicators: [], ura: [] },
    doraCount: 0, pendingKanDora: 0,
    turn: 0, turnKind: 'draw', phase: 'turn', pending: null, afterKan: false,
    noCallsYet: true, kanSeats: [], lastResult: null, standings: null,
  };
  const ev: Events = [];
  startRound(s, ev, opts.wall);
  return { state: s, events: ev };
}

export function wallTileIds(players: 3 | 4): TileId[] {
  const ids = Array.from({ length: 136 }, (_, i) => i);
  return players === 4 ? ids : ids.filter((id) => !(kindOfId(id) >= 1 && kindOfId(id) <= 7)); // 삼마: 2m~8m 제외
}

function startRound(s: GameState, ev: Events, override?: TileId[]): void {
  const n = s.config.players;
  const tiles = override ? override.slice() : shuffle(wallTileIds(n), createRng(`${s.seed}:${s.roundCounter}`));
  const expected = n === 4 ? 136 : 108;
  if (tiles.length !== expected || new Set(tiles).size !== expected) throw new Error(`산패가 ${expected}장이 아님`);

  const dead = tiles.splice(-14);
  s.deadWall = { rinshan: dead.slice(0, 4), indicators: dead.slice(4, 9), ura: dead.slice(9, 14) };
  for (let seat = 0; seat < n; seat++) {
    const old = s.players[seat]!;
    const p = freshPlayer(old.score);
    p.connected = old.connected;
    p.hand = tiles.splice(0, 13);
    s.players[seat] = p;
  }
  s.wall = tiles;
  s.doraCount = 1;
  s.pendingKanDora = 0;
  s.pending = null;
  s.afterKan = false;
  s.noCallsYet = true;
  s.kanSeats = [];
  s.lastResult = null;
  ev.push({
    type: 'roundStart', roundWind: s.roundWind, dealer: s.dealer, honba: s.honba, kyoutaku: s.kyoutaku,
    doraIndicator: s.deadWall.indicators[0]!,
  });
  draw(s, ev, s.dealer, false);
}

function draw(s: GameState, ev: Events, seat: Seat, rinshan: boolean): void {
  const p = s.players[seat]!;
  let tile: TileId;
  if (rinshan) {
    tile = s.deadWall.rinshan.shift()!;
    const refill = s.wall.pop(); // 왕패 14장 유지: 산패 끝에서 1장 보충
    if (refill !== undefined) s.deadWall.rinshan.push(refill);
  } else {
    tile = s.wall.shift()!;
  }
  p.hand.push(tile);
  p.drawn = tile;
  s.turn = seat;
  s.turnKind = 'draw';
  s.phase = 'turn';
  s.afterKan = rinshan;
  ev.push({ type: 'draw', seat, tile, rinshan });
}

// ---------------------------------------------------------------------------
// 가능한 행동
// ---------------------------------------------------------------------------

function tenpaiAfterRemoving(p: PlayerState, id: TileId): boolean {
  const rest = p.hand.filter((x) => x !== id);
  return waits(toCounts(kinds(rest))).length > 0;
}

/** 리치 중 안깡: 쯔모한 패로만, 대기가 바뀌지 않을 때만 */
function riichiAnkanAllowed(p: PlayerState, kind: TileKind): boolean {
  if (p.drawn === null || kindOfId(p.drawn) !== kind) return false;
  const before = waits(toCounts(kinds(p.hand.filter((id) => id !== p.drawn))));
  const after = waits(toCounts(kinds(p.hand.filter((id) => kindOfId(id) !== kind))));
  return before.length > 0 && before.join() === after.join();
}

export function legalActions(s: GameState, seat: Seat): PlayerAction[] {
  if (s.phase === 'call') {
    if (!s.pending || s.pending.responses[seat]) return [];
    return s.pending.options[seat] ?? [];
  }
  if (s.phase !== 'turn' || seat !== s.turn) return [];

  const p = s.players[seat]!;
  const out: PlayerAction[] = [];
  const inRiichi = p.riichi !== 'none';

  // 타패
  if (inRiichi && p.drawn !== null) {
    out.push({ type: 'discard', seat, tile: p.drawn });
  } else {
    let cands = p.hand.filter((id) => !p.kuikaeBan.includes(kindOfId(id)));
    if (cands.length === 0) cands = p.hand;
    for (const tile of cands) out.push({ type: 'discard', seat, tile });
  }

  if (s.turnKind !== 'draw') return out;

  // 리치 선언 타패
  // 리치 후 자기 쯔모가 한 번은 더 와야 함: 산패가 인원수(4인 4장 / 3인 3장) 이상
  if (!inRiichi && isMenzenPlayer(p) && p.score >= 1000 && s.wall.length >= s.config.players) {
    const okByKind = new Map<TileKind, boolean>();
    for (const tile of p.hand) {
      const k = kindOfId(tile);
      if (!okByKind.has(k)) okByKind.set(k, tenpaiAfterRemoving(p, tile));
      if (okByKind.get(k)) out.push({ type: 'discard', seat, tile, riichi: true });
    }
  }

  // 쯔모 화료
  if (p.drawn !== null && evaluateWin(s, seat, p.drawn, true, { rinshan: s.afterKan })) {
    out.push({ type: 'tsumo', seat });
  }

  // 깡 (국 전체 4회까지, 산패가 남아 있을 때)
  if (s.kanSeats.length < 4 && s.wall.length > 0) {
    const counts = toCounts(kinds(p.hand));
    counts.forEach((c, kind) => {
      if (c === 4 && (!inRiichi || riichiAnkanAllowed(p, kind))) out.push({ type: 'ankan', seat, kind });
    });
    if (!inRiichi) {
      for (const m of p.melds) {
        const kind = kindOfId(m.tiles[0]!);
        if (m.type === 'pon' && counts[kind]! > 0) out.push({ type: 'kakan', seat, kind });
      }
    }
  }

  // 구종구패
  if (s.config.abortiveDraws && !p.hasDiscarded && s.noCallsYet) {
    const distinct = new Set(kinds(p.hand).filter(isYaochu)).size;
    if (distinct >= 9) out.push({ type: 'kyuushu', seat });
  }

  // 삼마 북 뽑기
  if (s.config.players === 3 && s.wall.length > 0) {
    const hasNorth = p.hand.some((id) => kindOfId(id) === NORTH);
    if (hasNorth && (!inRiichi || (p.drawn !== null && kindOfId(p.drawn) === NORTH))) out.push({ type: 'nuki', seat });
  }
  return out;
}

/** 같은 종류 패 중 2장 고르기. 적도라 포함 여부가 다른 조합만 남긴다 */
function pairCombos(ids: TileId[]): [TileId, TileId][] {
  const out: [TileId, TileId][] = [];
  const seen = new Set<string>();
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      const a = ids[i]!, b = ids[j]!;
      const key = [isRedId(a), isRedId(b)].sort().join();
      if (!seen.has(key)) {
        seen.add(key);
        out.push([a, b]);
      }
    }
  }
  return out;
}

function chiBan(calledKind: TileKind, own: TileKind[]): TileKind[] {
  const [a, b] = [...own].sort((x, y) => x - y) as [TileKind, TileKind];
  const pos = calledKind % 9;
  if (a === calledKind + 1 && b === calledKind + 2 && pos <= 5) return [calledKind, calledKind + 3];
  if (a === calledKind - 2 && b === calledKind - 1 && pos >= 3) return [calledKind, calledKind - 3];
  return [calledKind];
}

function leavesDiscard(p: PlayerState, used: TileId[], ban: TileKind[]): boolean {
  const rest = p.hand.filter((id) => !used.includes(id));
  return rest.some((id) => !ban.includes(kindOfId(id)));
}

function computeCallOptions(s: GameState, kind: PendingKind, from: Seat, tile: TileId, seat: Seat): PlayerAction[] {
  const p = s.players[seat]!;
  const k = kindOfId(tile);
  const out: PlayerAction[] = [];

  if (playerWaits(p).includes(k) && !isFuriten(p)) {
    const r = evaluateWin(s, seat, tile, false, { chankan: kind === 'chankan' || kind === 'ankan' }); // 북 뽑기 론은 창깡 아님
    // 안깡은 국사무쌍만 창깡 가능
    if (r && (kind !== 'ankan' || r.structure.form === 'kokushi')) out.push({ type: 'ron', seat });
  }

  if (kind === 'discard' && p.riichi === 'none' && s.wall.length > 0) {
    const same = p.hand.filter((id) => kindOfId(id) === k);
    if (same.length >= 2) {
      for (const pair of pairCombos(same)) {
        if (leavesDiscard(p, pair, [k])) out.push({ type: 'pon', seat, tiles: pair });
      }
    }
    if (same.length >= 3 && s.kanSeats.length < 4) out.push({ type: 'daiminkan', seat });
    if (s.config.players === 4 && seat === nextSeat(s, from) && !isHonor(k)) {
      const pos = k % 9;
      for (const [da, db] of [[-2, -1], [-1, 1], [1, 2]] as const) {
        if (pos + da < 0 || pos + db > 8) continue;
        const as = distinctByRed(p.hand.filter((id) => kindOfId(id) === k + da));
        const bs = distinctByRed(p.hand.filter((id) => kindOfId(id) === k + db));
        for (const a of as) {
          for (const b of bs) {
            const ban = chiBan(k, [k + da, k + db]);
            if (leavesDiscard(p, [a, b], ban)) out.push({ type: 'chi', seat, tiles: [a, b] });
          }
        }
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// apply
// ---------------------------------------------------------------------------

export function apply(state: GameState, action: Action): ApplyResult {
  const s = structuredClone(state);
  const ev: Events = [];

  if (action.type === 'setConnected') {
    s.players[action.seat]!.connected = action.connected;
    ev.push({ type: 'connection', seat: action.seat, connected: action.connected });
    return { state: s, events: ev };
  }
  if (action.type === 'timeout') {
    // 시간 초과: 자동 행동(쯔모기리/패스)을 하고, 이 국이 끝날 때까지 짧은 제한 시간 적용
    const auto = seatsToAct(state).includes(action.seat) ? autoAction(state, action.seat) : null;
    if (!auto) throw new Error(`시간 초과 처리 불가: 자리 ${action.seat}는 지금 행동할 차례가 아님`);
    const r = apply(state, auto);
    r.state.players[action.seat]!.timedOut = true;
    // 선언 창에서의 시간 초과는 '그 사람에게 선택지가 있었다'는 정보라 본인에게만 보낸다 (eventsFor)
    return { state: r.state, events: [{ type: 'timeout', seat: action.seat, inCall: state.phase === 'call' }, ...r.events] };
  }
  if (action.type === 'nextRound') {
    if (s.phase !== 'roundEnd') throw new Error('국이 끝나지 않았음');
    proceedNextRound(s, ev);
    return { state: s, events: ev };
  }

  const key = actionKey(action);
  if (!legalActions(state, action.seat).some((a) => actionKey(a) === key)) {
    throw new Error(`불가능한 행동: ${key}`);
  }

  if (s.phase === 'call') {
    const pend = s.pending!;
    pend.responses[action.seat] = action;
    const waiting = Object.keys(pend.options).some((seat) => !pend.responses[Number(seat)]);
    if (!waiting) resolveCall(s, ev);
    return { state: s, events: ev };
  }

  switch (action.type) {
    case 'discard':
      doDiscard(s, ev, action.seat, action.tile, action.riichi === true);
      break;
    case 'tsumo':
      winTsumo(s, ev, action.seat);
      break;
    case 'ankan':
      doAnkan(s, ev, action.seat, action.kind);
      break;
    case 'kakan':
      doKakan(s, ev, action.seat, action.kind);
      break;
    case 'nuki':
      doNuki(s, ev, action.seat);
      break;
    case 'kyuushu':
      endRound(s, ev, { kind: 'abortive', abortReason: 'kyuushu', deltas: zeros(s), renchan: true });
      break;
    default:
      throw new Error(`턴 중 처리할 수 없는 행동: ${action.type}`);
  }
  return { state: s, events: ev };
}

const zeros = (s: GameState): number[] => new Array<number>(s.config.players).fill(0);

// ---------------------------------------------------------------------------
// 턴 행동
// ---------------------------------------------------------------------------

function revealPendingKanDora(s: GameState, ev: Events): void {
  while (s.pendingKanDora > 0) {
    s.pendingKanDora--;
    if (s.doraCount < 5) {
      s.doraCount++;
      ev.push({ type: 'doraReveal', indicator: s.deadWall.indicators[s.doraCount - 1]! });
    }
  }
}

function notifyYakumanTenpai(s: GameState, ev: Events, seat: Seat): void {
  const p = s.players[seat]!;
  let status = 'none' as PlayerState['yakumanStatus'];
  if (playerWaits(p).length > 0) {
    const riichi = p.riichi !== 'none' ? p.riichi : p.riichiPending;
    status = yakumanTenpai(
      {
        hand: kinds(p.hand),
        melds: p.melds.map((m) => ({ type: m.type, tile: Math.min(...kinds(m.tiles)) })),
        seatWind: seatWindOf(s, seat),
        roundWind: roundWindKind(s),
        ...(riichi !== 'none' ? { riichi } : {}),
        doraIndicators: kinds(visibleDora(s)),
        redCount: redCount(s, [...p.hand, ...meldTiles(p)]),
        nukiCount: p.nuki.length,
      },
      s.config.rules,
    ).status;
  }
  if (status !== 'none' && status !== p.yakumanStatus) ev.push({ type: 'yakumanTenpai', seat, status });
  p.yakumanStatus = status;
}

function doDiscard(s: GameState, ev: Events, seat: Seat, tile: TileId, riichi: boolean): void {
  const p = s.players[seat]!;
  removeIds(p.hand, [tile]);
  const tsumogiri = tile === p.drawn;
  p.drawn = null;
  p.kuikaeBan = [];
  if (p.riichi !== 'none') p.ippatsu = false; // 리치 후 자기 다음 타패로 일발 소멸
  p.furitenTemp = false;
  if (riichi) p.riichiPending = !p.hasDiscarded && s.noCallsYet ? 'double' : 'riichi';
  p.hasDiscarded = true;
  s.afterKan = false;
  p.discards.push({ tile, tsumogiri, riichi });
  ev.push({ type: 'discard', seat, tile, tsumogiri, riichi });
  notifyYakumanTenpai(s, ev, seat);
  revealPendingKanDora(s, ev);
  openCallWindow(s, ev, 'discard', seat, tile);
}

function clearIppatsu(s: GameState): void {
  for (const p of s.players) p.ippatsu = false;
}

function doAnkan(s: GameState, ev: Events, seat: Seat, kind: TileKind): void {
  const p = s.players[seat]!;
  revealPendingKanDora(s, ev);
  const tiles = pickKind(p.hand, kind, 4);
  removeIds(p.hand, tiles);
  const meld: EngineMeld = { type: 'ankan', tiles };
  p.melds.push(meld);
  p.drawn = null;
  s.kanSeats.push(seat);
  s.noCallsYet = false;
  clearIppatsu(s);
  ev.push({ type: 'kan', seat, meld });
  // 안깡 도라는 즉시 공개
  if (s.doraCount < 5) {
    s.doraCount++;
    ev.push({ type: 'doraReveal', indicator: s.deadWall.indicators[s.doraCount - 1]! });
  }
  openCallWindow(s, ev, 'ankan', seat, tiles[0]!, { seat, kind, type: 'ankan' });
}

function doKakan(s: GameState, ev: Events, seat: Seat, kind: TileKind): void {
  const p = s.players[seat]!;
  revealPendingKanDora(s, ev);
  const tile = pickKind(p.hand, kind, 1)[0]!;
  removeIds(p.hand, [tile]);
  const meld = p.melds.find((m) => m.type === 'pon' && kindOfId(m.tiles[0]!) === kind)!;
  meld.type = 'kakan';
  meld.tiles.push(tile);
  p.drawn = null;
  s.kanSeats.push(seat);
  ev.push({ type: 'kan', seat, meld });
  openCallWindow(s, ev, 'chankan', seat, tile, { seat, kind, type: 'kakan' });
}

function completeKan(s: GameState, ev: Events, kan: NonNullable<PendingCall['kan']>): void {
  if (kan.type === 'kakan') {
    s.pendingKanDora++; // 명깡·가깡 도라는 다음 타패 때 공개
    s.noCallsYet = false;
    clearIppatsu(s);
  }
  draw(s, ev, kan.seat, true);
}

function doNuki(s: GameState, ev: Events, seat: Seat): void {
  const p = s.players[seat]!;
  const tile = p.drawn !== null && kindOfId(p.drawn) === NORTH ? p.drawn : p.hand.find((id) => kindOfId(id) === NORTH)!;
  removeIds(p.hand, [tile]);
  p.nuki.push(tile);
  p.drawn = null;
  ev.push({ type: 'nuki', seat, tile });
  // 뽑은 북으로 론 가능. 론이 없으면 영상패 쯔모 (영상개화 가능)
  openCallWindow(s, ev, 'nuki', seat, tile);
}

// ---------------------------------------------------------------------------
// 선언 창
// ---------------------------------------------------------------------------

/** previewUntilWindow 실행 중에만 true: 선택지가 없어도 창을 연 상태에서 멈춘다 */
let holdEmptyWindow = false;

/**
 * 위장 지연용 미리보기: 행동을 적용하되, 선언 창이 열리지 않는 경우에도 "창이 열린 직후" 상태에서 멈춘다.
 * 이 상태의 getView는 모든 자리에 'waiting'(타패한 사람이 행동 중)으로 보여, 진짜 창이 열렸을 때의 첫 업데이트와 같다.
 * 진행·저장에는 쓰지 않는다(화면 전송 전용).
 */
export function previewUntilWindow(state: GameState, action: Action): ApplyResult {
  holdEmptyWindow = true;
  try {
    return apply(state, action);
  } finally {
    holdEmptyWindow = false;
  }
}

function openCallWindow(
  s: GameState, ev: Events, kind: PendingKind, from: Seat, tile: TileId, kan?: PendingCall['kan'],
): void {
  const options: PendingCall['options'] = {};
  for (let seat = 0; seat < s.config.players; seat++) {
    if (seat === from) continue;
    const opts = computeCallOptions(s, kind, from, tile, seat);
    // 형태상 대기패인데 역이 없어(또는 이미 후리텐이라) 론 선택지가 없으면 동순 후리텐만 적용.
    // 리치 중에는 항상 역이 있으므로 영구 후리텐과는 무관. 안깡(국사만 창깡)은 제외.
    if (kind !== 'ankan' && !opts.some((a) => a.type === 'ron') && playerWaits(s.players[seat]!).includes(kindOfId(tile))) {
      s.players[seat]!.furitenTemp = true;
    }
    if (!s.players[seat]!.connected) {
      // 접속이 끊긴 사람은 울기·론 없음. 다만 론할 수 있었던 패를 놓친 것이므로
      // 시간 초과로 패스한 경우와 똑같이 후리텐을 적용한다.
      if (opts.some((a) => a.type === 'ron')) markMissedRon(s.players[seat]!);
      continue;
    }
    if (opts.length) options[seat] = [...opts, { type: 'pass', seat }];
  }
  if (Object.keys(options).length === 0 && !holdEmptyWindow) {
    closeWindowWithoutRon(s, ev, kind, from, kan);
    return;
  }
  s.pending = { kind, from, tile, options, responses: {}, ...(kan ? { kan } : {}) };
  s.phase = 'call';
}

/** 깡·북 뽑기 창이 론 없이 닫히면 영상패 쯔모로 이어간다 */
function closeWindowWithoutRon(s: GameState, ev: Events, kind: PendingKind, from: Seat, kan?: PendingCall['kan']): void {
  if (kind === 'discard') afterDiscardPassed(s, ev, from);
  else if (kind === 'nuki') draw(s, ev, from, true);
  else completeKan(s, ev, kan!);
}

/** 론을 놓친 사람은 동순 후리텐, 리치 중이면 영구 후리텐 */
function markMissedRon(p: PlayerState): void {
  p.furitenTemp = true;
  if (p.riichi !== 'none') p.furitenRiichi = true;
}

/** 사개깡: 깡 4회가 2명 이상에게서 나옴 (도중 유국 설정이 켜져 있을 때) */
function isSuukaikan(s: GameState): boolean {
  return s.config.abortiveDraws && s.kanSeats.length === 4 && new Set(s.kanSeats).size > 1;
}

function seatsFrom(s: GameState, from: Seat): Seat[] {
  const n = s.config.players;
  return Array.from({ length: n - 1 }, (_, i) => (from + 1 + i) % n);
}

function resolveCall(s: GameState, ev: Events): void {
  const pend = s.pending!;
  s.pending = null;
  s.phase = 'turn';
  const order = seatsFrom(s, pend.from);
  const resp = (seat: Seat) => pend.responses[seat]?.type;

  for (const seat of order) {
    const hadRon = pend.options[seat]?.some((a) => a.type === 'ron');
    if (hadRon && resp(seat) !== 'ron') markMissedRon(s.players[seat]!);
  }

  const rons = order.filter((seat) => resp(seat) === 'ron');
  if (rons.length) {
    winRon(s, ev, pend, s.config.multiRon ? rons : [rons[0]!]);
    return;
  }
  if (pend.kind !== 'discard') {
    closeWindowWithoutRon(s, ev, pend.kind, pend.from, pend.kan);
    return;
  }

  establishRiichi(s, ev, pend.from);
  const caller =
    order.find((seat) => resp(seat) === 'pon' || resp(seat) === 'daiminkan') ?? order.find((seat) => resp(seat) === 'chi');
  if (caller === undefined) {
    afterDiscardPassed(s, ev, pend.from);
    return;
  }
  // 4번째 깡 뒤 타패가 론 없이 지나가면 사개깡 유국 — 울어도 마찬가지
  if (isSuukaikan(s)) {
    endRound(s, ev, { kind: 'abortive', abortReason: 'suukaikan', deltas: zeros(s), renchan: true });
    return;
  }
  doCall(s, ev, caller, pend.responses[caller]!, pend);
}

function establishRiichi(s: GameState, ev: Events, seat: Seat): void {
  const p = s.players[seat]!;
  if (p.riichiPending === 'none') return;
  p.riichi = p.riichiPending;
  p.riichiPending = 'none';
  p.score -= 1000;
  s.kyoutaku++;
  p.ippatsu = true;
  ev.push({ type: 'riichiEstablished', seat, double: p.riichi === 'double' });
}

function doCall(s: GameState, ev: Events, seat: Seat, action: PlayerAction, pend: PendingCall): void {
  const p = s.players[seat]!;
  const discarder = s.players[pend.from]!;
  discarder.discards[discarder.discards.length - 1]!.calledBy = seat;
  clearIppatsu(s);
  s.noCallsYet = false;
  const k = kindOfId(pend.tile);

  if (action.type === 'pon' || action.type === 'chi') {
    removeIds(p.hand, action.tiles);
    const meld: EngineMeld = { type: action.type, tiles: [...action.tiles, pend.tile], called: pend.tile, from: pend.from };
    p.melds.push(meld);
    p.drawn = null;
    p.kuikaeBan = action.type === 'pon' ? [k] : chiBan(k, kinds(action.tiles));
    s.turn = seat;
    s.turnKind = 'call';
    s.phase = 'turn';
    ev.push({ type: 'call', seat, meld });
    return;
  }
  if (action.type === 'daiminkan') {
    const own = pickKind(p.hand, k, 3);
    removeIds(p.hand, own);
    const meld: EngineMeld = { type: 'minkan', tiles: [...own, pend.tile], called: pend.tile, from: pend.from };
    p.melds.push(meld);
    s.kanSeats.push(seat);
    s.pendingKanDora++;
    ev.push({ type: 'kan', seat, meld });
    draw(s, ev, seat, true);
    return;
  }
  throw new Error(`처리할 수 없는 울기: ${action.type}`);
}

function afterDiscardPassed(s: GameState, ev: Events, from: Seat): void {
  establishRiichi(s, ev, from);
  const n = s.config.players;
  if (s.config.abortiveDraws) {
    let reason: AbortReason | null = null;
    if (n === 4 && s.players.every((p) => p.riichi !== 'none')) reason = 'suucha';
    const firsts = s.players.map((p) => p.discards[0]);
    if (
      n === 4 && s.noCallsYet && s.players.every((p) => p.discards.length === 1) &&
      firsts.every((d) => d && kindOfId(d.tile) >= 27 && kindOfId(d.tile) <= 30 && kindOfId(d.tile) === kindOfId(firsts[0]!.tile))
    ) {
      reason = 'suufon';
    }
    if (isSuukaikan(s)) reason = 'suukaikan';
    if (reason) {
      endRound(s, ev, { kind: 'abortive', abortReason: reason, deltas: zeros(s), renchan: true });
      return;
    }
  }
  if (s.wall.length === 0) {
    exhaustiveDraw(s, ev);
    return;
  }
  draw(s, ev, nextSeat(s, from), false);
}

// ---------------------------------------------------------------------------
// 화료 / 유국
// ---------------------------------------------------------------------------

function payTsumo(s: GameState, deltas: number[], winner: Seat, pay: { fromDealer?: number; fromEachChild?: number }): void {
  for (let seat = 0; seat < s.config.players; seat++) {
    if (seat === winner) continue;
    const amount = seat === s.dealer ? pay.fromDealer! : pay.fromEachChild!;
    deltas[seat]! -= amount;
    deltas[winner]! += amount;
  }
}

function winTsumo(s: GameState, ev: Events, seat: Seat): void {
  const p = s.players[seat]!;
  const winTile = p.drawn!;
  const score = evaluateWin(s, seat, winTile, true, { rinshan: s.afterKan })!;
  const deltas = zeros(s);
  payTsumo(s, deltas, seat, score.payment);
  deltas[seat]! += s.kyoutaku * 1000;
  s.kyoutaku = 0;
  const win: WinResult = { seat, from: null, winTile, hand: p.hand.slice(), melds: structuredClone(p.melds), score };
  endRound(s, ev, { kind: 'win', wins: [win], deltas, renchan: seat === s.dealer });
}

function winRon(s: GameState, ev: Events, pend: PendingCall, winners: Seat[]): void {
  const deltas = zeros(s);
  const wins: WinResult[] = [];
  for (const seat of winners) {
    const p = s.players[seat]!;
    const score = evaluateWin(s, seat, pend.tile, false, { chankan: pend.kind === 'chankan' || pend.kind === 'ankan' })!;
    const amount = score.payment.fromDiscarder!;
    deltas[seat]! += amount;
    deltas[pend.from]! -= amount;
    wins.push({ seat, from: pend.from, winTile: pend.tile, hand: [...p.hand, pend.tile], melds: structuredClone(p.melds), score });
  }
  deltas[winners[0]!]! += s.kyoutaku * 1000; // 공탁은 방총자에서 가까운 화료자에게
  s.kyoutaku = 0;

  const discarder = s.players[pend.from]!;
  discarder.riichiPending = 'none'; // 리치 선언패로 방총하면 리치 불성립
  if (pend.kind === 'chankan') {
    const meld = discarder.melds.find((m) => m.type === 'kakan' && kindOfId(m.tiles[0]!) === kindOfId(pend.tile))!;
    meld.type = 'pon';
    meld.tiles = meld.tiles.filter((id) => id !== pend.tile);
    s.kanSeats.pop();
  }
  if (pend.kind === 'nuki') {
    discarder.nuki = discarder.nuki.filter((id) => id !== pend.tile); // 뽑은 북은 화료자에게
  }
  endRound(s, ev, { kind: 'win', wins, deltas, renchan: winners.includes(s.dealer) });
}

function exhaustiveDraw(s: GameState, ev: Events): void {
  const n = s.config.players;
  const tenpai = s.players.map((p, seat) => (playerWaits(p).length > 0 ? seat : -1)).filter((x) => x >= 0);
  const nagashi = s.config.nagashiMangan
    ? s.players
        .map((p, seat) => (p.discards.length > 0 && p.discards.every((d) => isYaochu(kindOfId(d.tile)) && d.calledBy === undefined) ? seat : -1))
        .filter((x) => x >= 0)
    : [];
  const deltas = zeros(s);
  if (nagashi.length) {
    for (const seat of nagashi) {
      payTsumo(s, deltas, seat, calcPayment(2000, true, { isDealer: seat === s.dealer }, s.config.rules));
    }
  } else if (tenpai.length > 0 && tenpai.length < n) {
    const total = n === 4 ? 3000 : 2000;
    for (let seat = 0; seat < n; seat++) {
      deltas[seat] = tenpai.includes(seat) ? total / tenpai.length : -total / (n - tenpai.length);
    }
  }
  endRound(s, ev, { kind: 'exhaustive', tenpai, nagashi, deltas, renchan: tenpai.includes(s.dealer) });
}

interface PartialResult {
  kind: RoundResult['kind'];
  abortReason?: AbortReason;
  wins?: WinResult[];
  tenpai?: Seat[];
  nagashi?: Seat[];
  deltas: number[];
  renchan: boolean;
}

function endRound(s: GameState, ev: Events, r: PartialResult): void {
  const n = s.config.players;
  s.players.forEach((p, seat) => (p.score += r.deltas[seat]!));
  s.honba = r.kind === 'win' && !r.renchan ? 0 : s.honba + 1;

  const scores = s.players.map((p) => p.score);
  const isAllLast = s.roundWind >= 1 && s.dealer === n - 1;
  const dealerTop = scores.every((sc, seat) => seat === s.dealer || scores[s.dealer]! > sc);
  let gameOver = s.config.tobi && scores.some((sc) => sc < 0);
  if (!gameOver && isAllLast) {
    if (!r.renchan) gameOver = true;
    else if (s.config.agariYame && r.kind !== 'abortive' && dealerTop) gameOver = true;
  }

  const wins = r.wins ?? [];
  const showUra = wins.some((w) => s.players[w.seat]!.riichi !== 'none');
  // 유국(도중 유국 포함) 시 텐파이 판정. 화료로 끝난 국은 텐파이를 공개하지 않는다
  const tenpai = r.kind === 'win' ? [] : (r.tenpai ?? s.players.map((p, seat) => (playerWaits(p).length > 0 ? seat : -1)).filter((x) => x >= 0));
  // 손패 공개: 화료자(화료패 포함) · 텐파이한 사람 · 구종구패 선언자. 그 외(텐파이 없는 유국 등)는 비공개
  const hands = s.players.map((p, seat): TileId[] | null => {
    const win = wins.find((w) => w.seat === seat);
    if (win) return win.hand.slice();
    if (tenpai.includes(seat)) return p.hand.slice();
    if (r.abortReason === 'kyuushu' && seat === s.turn) return p.hand.slice(); // 구종구패 선언자는 증명을 위해 공개
    return null;
  });
  const result: RoundResult = {
    kind: r.kind,
    ...(r.abortReason ? { abortReason: r.abortReason } : {}),
    wins,
    tenpai,
    nagashi: r.nagashi ?? [],
    deltas: r.deltas,
    doraIndicators: visibleDora(s),
    uraIndicators: showUra ? visibleUra(s) : [],
    hands,
    renchan: r.renchan,
    gameOver,
  };
  s.lastResult = result;
  s.pending = null;
  s.phase = 'roundEnd';
  ev.push(r.kind === 'win' ? { type: 'win', result } : { type: 'ryuukyoku', result });
}

function proceedNextRound(s: GameState, ev: Events): void {
  const r = s.lastResult!;
  if (r.gameOver) {
    finishGame(s, ev);
    return;
  }
  if (!r.renchan) {
    s.dealer = (s.dealer + 1) % s.config.players;
    if (s.dealer === 0) s.roundWind++;
  }
  s.roundCounter++;
  startRound(s, ev);
}

function finishGame(s: GameState, ev: Events): void {
  const order = s.players
    .map((p, seat) => ({ seat, score: p.score }))
    .sort((a, b) => b.score - a.score || a.seat - b.seat);
  // 남은 공탁은 1위에게
  s.players[order[0]!.seat]!.score += s.kyoutaku * 1000;
  order[0]!.score += s.kyoutaku * 1000;
  s.kyoutaku = 0;
  const standings: FinalStanding[] = order.map((o, i) => ({ seat: o.seat, score: o.score, rank: i + 1 }));
  s.standings = standings;
  s.phase = 'gameEnd';
  ev.push({ type: 'gameEnd', standings });
}

// ---------------------------------------------------------------------------
// 조회
// ---------------------------------------------------------------------------

/**
 * 자동 행동 (공통 규칙 3: 접속이 끊긴 동안은 쯔모기리만, 화료·울기 없음). 시간 초과에도 같은 행동을 쓴다.
 * - 자기 차례: 쯔모한 패를 그대로 버림 (울고 난 직후라 쯔모패가 없으면 버릴 수 있는 첫 패)
 * - 선언 창: 패스
 */
export function autoAction(s: GameState, seat: Seat): PlayerAction | null {
  const legal = legalActions(s, seat);
  if (legal.length === 0) return null;
  if (s.phase === 'call') return legal.find((a) => a.type === 'pass') ?? null;
  const p = s.players[seat]!;
  const discards = legal.filter((a) => a.type === 'discard' && !a.riichi);
  return discards.find((a) => a.type === 'discard' && a.tile === p.drawn) ?? discards[0] ?? null;
}

/** 이 자리의 현재 1행동 제한 시간 (이번 국에 시간 초과한 적 있으면 짧은 시간) */
export function timeLimitMs(s: GameState, seat: Seat): number {
  const { normalMs, penaltyMs } = s.config.timeLimit;
  return s.players[seat]!.timedOut ? penaltyMs : normalMs;
}

/** 지금 행동해야 하는 자리들 (서버 타이머·자동 진행용) */
export function seatsToAct(s: GameState): Seat[] {
  if (s.phase === 'turn') return [s.turn];
  if (s.phase === 'call' && s.pending) {
    return Object.keys(s.pending.options).map(Number).filter((seat) => !s.pending!.responses[seat]);
  }
  return [];
}

