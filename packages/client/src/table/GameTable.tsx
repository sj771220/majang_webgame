import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { type DiscardHint, type EngineMeld, type FinalStanding, type GameView, type PlayerAction, type PublicPlayer, type RoundResult, type Seat, discardHint } from '@riichi/engine';
import { LIMIT_NAMES, type TileId } from '@riichi/rules';
import type { RoomMember } from '@riichi/protocol';
import { Avatar } from '../avatar/index.js';
import type { TableData } from '../room/localGame.js';
import { SettingsDialog } from '../settings/SettingsDialog.js';
import { BACK, Tile, faceNameOfId } from '../tiles/index.js';
import { Button, Paper } from '../ui/components.js';
import { useTableSounds } from '../sound/useTableSounds.js';
import { usePrefs } from '../settings/PrefsContext.js';
import { DiscardHintCard, WaitBar } from './WaitHints.js';
import './table.css';

/**
 * 게임 테이블 (기능 확인용 임시 배치).
 * 서버 대국(update 메시지)과 개발자 모드(LocalGame) 모두 같은 TableData를 받아 그린다.
 * 화면은 view(본인 시점)만 사용하므로 다른 사람 손패는 알 수 없다.
 */

const WIND = ['동', '남', '서', '북'] as const;
const ABORT_NAME = { kyuushu: '구종구패', suufon: '사풍연타', suucha: '사가리치', suukaikan: '사개깡' } as const;
const MELD_SHOUT = { chi: '치', pon: '퐁', minkan: '깡', ankan: '깡', kakan: '깡' } as const;

export interface GameTableProps {
  data: TableData;
  gameOver: { standings: FinalStanding[] } | null;
  /** 개발자 모드 표시 */
  devMode?: boolean;
  /** 개발자 모드 재현 정보 (시드·자리) */
  devInfo?: string;
  /** 행동 전송. 오류 문구를 돌려주면 화면에 잠깐 표시 */
  onAction: (a: PlayerAction) => string | null | void;
  onReady: () => void;
  onExit: () => void;
}

export function GameTable({ data, gameOver, devMode, devInfo, onAction, onReady, onExit }: GameTableProps) {
  const { view, roster } = data;
  const n = view.players.length;
  const me = view.seat;
  const { unit, rw } = useTileUnit(n);
  const lastDiscard = useLastDiscard(data);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [riichiMode, setRiichiMode] = useState(false);
  const [readySent, setReadySent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const shouts = useShouts(data);
  useTableSounds(data);
  const now = useNow(data.myDeadline !== null || data.nextRoundAt !== null);

  // 새 화면이 오면 리치 선택·확인 상태 초기화
  useEffect(() => setRiichiMode(false), [data.seq]);
  useEffect(() => {
    if (view.phase !== 'roundEnd') setReadySent(false);
  }, [view.phase]);

  const nameOf = (seat: Seat | null | undefined) => (seat === null || seat === undefined ? '' : (roster.find((r) => r.seat === seat)?.nickname ?? `${seat + 1}번`));
  const memberOf = (seat: Seat) => roster.find((r) => r.seat === seat);
  const rel = (seat: Seat) => (seat - me + n) % n;
  const windOf = (seat: Seat) => WIND[(seat - view.dealer + n) % n]!;

  const send = (a: PlayerAction) => {
    const err = onAction(a);
    if (typeof err === 'string') {
      setError(err);
      setTimeout(() => setError(null), 2500);
    }
  };

  const L = useMemo(() => groupLegal(view.legal), [view.legal]);
  const areaOf = (r: number) => (n === 4 ? ['bottom', 'right', 'top', 'left'][r]! : ['bottom', 'right', 'left'][r]!);

  return (
    <div className="table-screen">
      <div className="table-top">
        {devMode && <span className="badge">개발자 모드</span>}
        <span style={{ fontSize: 20 }}>집구석 마작 · {n}인</span>
        {devInfo && (
          <code title="주소 뒤에 ?를 붙여 이 값을 넣으면 같은 패로 다시 시작합니다" style={{ fontSize: 13, opacity: 0.75, userSelect: 'all' }}>
            {devInfo}
          </code>
        )}
        <span className="spacer" />
        <Button small color="paper" onClick={() => setSettingsOpen(true)}>
          환경설정
        </Button>
        <Button small color="paper" onClick={onExit}>
          나가기
        </Button>
      </div>

      <div className={`table-grid${n === 3 ? ' three' : ''}`}>
        {view.players.map((p) => {
          const r = rel(p.seat);
          if (r === 0) return null;
          return (
            <div key={p.seat} className={`seat-area area-${areaOf(r)}`}>
              <Nameplate p={p} member={memberOf(p.seat)} wind={windOf(p.seat)} dealer={p.seat === view.dealer} acting={p.acting} shout={shouts[p.seat]} />
              <div className="tile-row" aria-label={`${nameOf(p.seat)} 손패 ${p.handCount}장`}>
                {Array.from({ length: p.handCount }, (_, i) => (
                  <Tile key={i} art={BACK} width={unit * (areaOf(r) === 'top' ? 0.42 : 0.32)} />
                ))}
              </div>
              <Melds melds={p.melds} nuki={p.nuki} w={unit * 0.55} />
            </div>
          );
        })}

        <div className="area-center">
          <TableCore view={view} rw={rw} posOf={(seat) => coreSide(rel(seat), n)} last={lastDiscard} windOf={windOf} />
        </div>

        <div className="area-bottom my-area">
          {/* 손패 위 한 줄: 왼쪽 이름표·타이머 / 가운데 행동 버튼·대기 / 오른쪽 울기·북 (손패 오른쪽 위에 고정) */}
          <div className="hand-zone">
            <div className="hand-top">
              <div className="hand-top-left">
                <Nameplate p={view.players[me]!} member={memberOf(me)} wind={windOf(me)} dealer={me === view.dealer} acting={view.players[me]!.acting} shout={shouts[me]} />
                {data.myDeadline !== null && <TimerBar deadline={data.myDeadline} total={view.players[me]!.timeLimitMs ?? 20000} now={now} />}
              </div>
              <div className="hand-top-mid">
                <ActionBar view={view} L={L} unit={unit} riichiMode={riichiMode} setRiichiMode={setRiichiMode} send={send} nameOf={nameOf} />
                {error && <div className="note error pop-in">{error}</div>}
                <WaitBar view={view} unit={unit} />
              </div>
              <div className="hand-top-right">
                <Melds melds={view.players[me]!.melds} nuki={view.players[me]!.nuki} w={unit * 0.62} nukiLast />
              </div>
            </div>
            <Hand view={view} L={L} unit={unit} riichiMode={riichiMode} send={send} />
          </div>
        </div>
      </div>

      {view.phase === 'roundEnd' && view.lastResult && !gameOver && (
        <RoundResultDialog
          result={view.lastResult}
          view={view}
          nameOf={nameOf}
          secondsLeft={data.nextRoundAt ? Math.max(0, Math.ceil((data.nextRoundAt - now) / 1000)) : null}
          waiting={readySent}
          onReady={() => {
            setReadySent(true);
            onReady();
          }}
        />
      )}
      {gameOver && <GameOverDialog standings={gameOver.standings} nameOf={nameOf} me={me} onExit={onExit} />}
      {settingsOpen && <SettingsDialog onClose={() => setSettingsOpen(false)} />}
      <YakumanToast data={data} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// 행동 분류
// ---------------------------------------------------------------------------

type Legal = ReturnType<typeof groupLegal>;

function groupLegal(legal: PlayerAction[]) {
  const discard = new Set<TileId>();
  const riichi = new Set<TileId>();
  const out = {
    discard,
    riichi,
    tsumo: null as PlayerAction | null,
    ron: null as PlayerAction | null,
    pass: null as PlayerAction | null,
    kyuushu: null as PlayerAction | null,
    nuki: null as PlayerAction | null,
    daiminkan: null as PlayerAction | null,
    chi: [] as Extract<PlayerAction, { type: 'chi' }>[],
    pon: [] as Extract<PlayerAction, { type: 'pon' }>[],
    kan: [] as Extract<PlayerAction, { type: 'ankan' | 'kakan' }>[],
  };
  for (const a of legal) {
    switch (a.type) {
      case 'discard':
        (a.riichi ? riichi : discard).add(a.tile);
        break;
      case 'tsumo':
        out.tsumo = a;
        break;
      case 'ron':
        out.ron = a;
        break;
      case 'pass':
        out.pass = a;
        break;
      case 'kyuushu':
        out.kyuushu = a;
        break;
      case 'nuki':
        out.nuki = a;
        break;
      case 'daiminkan':
        out.daiminkan = a;
        break;
      case 'chi':
        out.chi.push(a);
        break;
      case 'pon':
        out.pon.push(a);
        break;
      case 'ankan':
      case 'kakan':
        out.kan.push(a);
        break;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// 조각들
// ---------------------------------------------------------------------------

function Nameplate({ p, member, wind, dealer, acting, shout }: { p: PublicPlayer; member: RoomMember | undefined; wind: string; dealer: boolean; acting: boolean; shout: string | undefined }) {
  return (
    <div className={`nameplate${acting ? ' acting' : ''}`} style={{ opacity: p.connected ? 1 : 0.6 }}>
      {shout && <span className="shout">{shout}</span>}
      <span style={{ border: '2.5px solid var(--ink)', borderRadius: '50%', lineHeight: 0, background: '#fff' }}>
        <Avatar url={member?.avatarUrl ?? null} size={30} />
      </span>
      <span className={`wind${dealer ? ' dealer' : ''}`} title={dealer ? '친' : undefined}>
        {wind}
      </span>
      <span className="nick">{member?.nickname ?? `${p.seat + 1}번`}</span>
      <span className="score">{p.score.toLocaleString()}</span>
      {p.riichi !== 'none' && <span className="riichi-stick" title={p.riichi === 'double' ? '더블 리치' : '리치'} />}
      {!p.connected && <span style={{ fontSize: 14 }}>연결 끊김</span>}
    </div>
  );
}

function Melds({ melds, nuki, w, nukiLast }: { melds: EngineMeld[]; nuki: TileId[]; w: number; nukiLast?: boolean }) {
  if (melds.length === 0 && nuki.length === 0) return null;
  const nukiBox = nuki.length > 0 && (
    <div className="meld" title="북 뽑기">
      {nuki.map((t) => (
        <Tile key={t} art={faceNameOfId(t)} width={w} />
      ))}
    </div>
  );
  return (
    <div className="melds">
      {!nukiLast && nukiBox}
      {melds.map((m, i) => (
        <div key={i} className="meld">
          {m.tiles.map((t, j) => {
            const hidden = m.type === 'ankan' && (j === 0 || j === m.tiles.length - 1);
            return <Tile key={t} art={hidden ? BACK : faceNameOfId(t)} width={w} rotate={m.called === t ? 90 : 0} />;
          })}
        </div>
      ))}
      {nukiLast && nukiBox}
    </div>
  );
}

type CoreSide = 'bottom' | 'right' | 'top' | 'left';
/** 화면 기준 위치: 나 = 아래, 오른쪽 사람 = 오른쪽, 맞은편 = 위, 왼쪽 사람 = 왼쪽 (3인은 위가 비어 있음) */
const coreSide = (r: number, n: number): CoreSide => (n === 4 ? (['bottom', 'right', 'top', 'left'] as const)[r]! : (['bottom', 'right', 'left'] as const)[r]!);
/** 각자 자기 쪽에서 읽는 방향으로 돌린다 (위 사람은 거꾸로, 좌우는 옆으로) */
const SIDE_ROT: Record<CoreSide, number> = { bottom: 0, right: -90, top: 180, left: 90 };

/**
 * 가운데 판 + 판을 둘러싼 4방향 강(버림패).
 * 강은 6장씩 줄을 이루고, 줄은 판에서 멀어지는 쪽으로 쌓인다(실제 테이블과 같은 배치).
 * 강 상자(가로 W × 세로 H)를 자리 방향으로 돌려서 놓는다.
 */
function TableCore({
  view, rw, posOf, last, windOf,
}: {
  view: GameView;
  rw: number;
  posOf: (seat: Seat) => CoreSide;
  last: { seat: Seat; tile: TileId } | null;
  windOf: (seat: Seat) => string;
}) {
  const th = (rw * 4) / 3;
  const W = Math.ceil(rw * 6 + (th - rw) + 5 + 10); // 6장 + 리치 선언패 1장이 옆으로 누운 만큼 + 간격·여백
  const H = Math.ceil((th + 1) * 3 + 10); // 3줄 (셋째 줄은 길어지면 옆으로)
  const bySide = new Map<CoreSide, PublicPlayer>(view.players.map((p) => [posOf(p.seat), p]));
  const cell = (side: CoreSide, area: string) => {
    const p = bySide.get(side);
    return (
      <div className="core-cell" style={{ gridArea: area }}>
        {p && (
          <div className="river-box" style={{ width: W, height: H, transform: `translate(-50%, -50%) rotate(${SIDE_ROT[side]}deg)` }} aria-label={`${windOf(p.seat)}가 버림패 ${p.discards.length}장`}>
            {/* 실제 마작처럼 6장씩 2줄, 셋째 줄부터는 옆으로 계속 이어진다 */}
            {[p.discards.slice(0, 6), p.discards.slice(6, 12), p.discards.slice(12)].map((row, r) => (
              <div key={r} className="river-row">
                {row.map((d, j) => {
                  const i = r * 6 + j;
                  const isLast = last !== null && last.seat === p.seat && last.tile === d.tile && i === p.discards.length - 1;
                  return (
                    <span key={i} className={[d.calledBy !== undefined ? 'called' : '', isLast ? 'last' : ''].filter(Boolean).join(' ') || undefined}>
                      <Tile art={faceNameOfId(d.tile)} width={rw} rotate={d.riichi ? 90 : 0} {...(d.tsumogiri ? { title: '쯔모기리' } : {})} />
                    </span>
                  );
                })}
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };
  const shown = view.doraIndicators;
  return (
    // 3인은 맞은편이 없으므로 위쪽 강 줄을 비운다
    <div className="core" style={{ gridTemplateColumns: `${H}px ${W}px ${H}px`, gridTemplateRows: `${bySide.has('top') ? H : 0}px ${W}px ${H}px` }}>
      {cell('top', 'top')}
      {cell('left', 'left')}
      <div className="center-board" style={{ gridArea: 'mid', width: W - 8, height: W - 8, placeSelf: 'center' }}>
        <div className="round">
          {WIND[view.roundWind]} {view.dealer + 1}국
        </div>
        <div className="sub">
          {view.honba}본장 · 공탁 {view.kyoutaku}
        </div>
        <div className="sub">남은 패 {view.wallCount}</div>
        <div className="tile-row" aria-label="도라 표시패" style={{ justifyContent: 'center' }}>
          {Array.from({ length: 5 }, (_, i) => (
            <Tile key={i} art={i < shown.length ? faceNameOfId(shown[i]!) : BACK} width={Math.round(rw * 0.85)} />
          ))}
        </div>
        {/* 판 가장자리에 각 자리 바람 (그 사람 쪽을 향하게) */}
        {view.players.map((p) => {
          const side = posOf(p.seat);
          return (
            <span key={p.seat} className={`edge-wind edge-${side}${p.seat === view.dealer ? ' dealer' : ''}${p.acting ? ' acting' : ''}`} style={{ transform: `rotate(${SIDE_ROT[side]}deg)` }}>
              {windOf(p.seat)}
            </span>
          );
        })}
      </div>
      {cell('right', 'right')}
      {cell('bottom', 'bottom')}
    </div>
  );
}

function ActionBar({
  view, L, unit, riichiMode, setRiichiMode, send, nameOf,
}: {
  view: GameView;
  L: Legal;
  unit: number;
  riichiMode: boolean;
  setRiichiMode: (b: boolean) => void;
  send: (a: PlayerAction) => void;
  nameOf: (s: Seat | null | undefined) => string;
}) {
  const buttons: ReactNode[] = [];
  const small = unit * 0.5;
  if (view.pending) {
    buttons.push(
      <span key="pending" className="hint-line" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
        {nameOf(view.pending.from)}의 <Tile art={faceNameOfId(view.pending.tile)} width={small} />
      </span>,
    );
  }
  if (L.tsumo) buttons.push(<Button key="tsumo" color="red" onClick={() => send(L.tsumo!)}>쯔모</Button>);
  if (L.ron) buttons.push(<Button key="ron" color="red" onClick={() => send(L.ron!)}>론</Button>);
  if (L.riichi.size > 0)
    buttons.push(
      <Button key="riichi" color={riichiMode ? 'red' : 'yellow'} aria-pressed={riichiMode} onClick={() => setRiichiMode(!riichiMode)}>
        {riichiMode ? '리치 취소' : '리치'}
      </Button>,
    );
  for (const a of L.pon)
    buttons.push(
      <Button key={`pon-${a.tiles.join()}`} color="mint" onClick={() => send(a)}>
        퐁 <MiniTiles ids={a.tiles} w={small} />
      </Button>,
    );
  for (const a of L.chi)
    buttons.push(
      <Button key={`chi-${a.tiles.join()}`} color="blue" onClick={() => send(a)}>
        치 <MiniTiles ids={a.tiles} w={small} />
      </Button>,
    );
  if (L.daiminkan) buttons.push(<Button key="dmk" color="pink" onClick={() => send(L.daiminkan!)}>깡</Button>);
  for (const a of L.kan)
    buttons.push(
      <Button key={`kan-${a.type}-${a.kind}`} color="pink" onClick={() => send(a)}>
        {a.type === 'ankan' ? '안깡' : '가깡'} <MiniTiles ids={[a.kind * 4 + 1]} w={small} />
      </Button>,
    );
  if (L.nuki) buttons.push(<Button key="nuki" color="paper" onClick={() => send(L.nuki!)}>북</Button>);
  if (L.kyuushu) buttons.push(<Button key="kyuushu" color="paper" onClick={() => send(L.kyuushu!)}>구종구패</Button>);
  if (L.pass) buttons.push(<Button key="pass" color="paper" onClick={() => send(L.pass!)}>넘기기</Button>);

  return <div className="action-bar">{buttons}</div>;
}

function MiniTiles({ ids, w }: { ids: TileId[]; w: number }) {
  return (
    <span style={{ display: 'inline-flex', gap: 1 }}>
      {ids.map((t) => (
        <Tile key={t} art={faceNameOfId(t)} width={w} />
      ))}
    </span>
  );
}

function Hand({ view, L, unit, riichiMode, send }: { view: GameView; L: Legal; unit: number; riichiMode: boolean; send: (a: PlayerAction) => void }) {
  const { hand, drawn } = view.self;
  const rest = hand.filter((t) => t !== drawn).sort((a, b) => a - b);
  const myTurn = L.discard.size > 0 || L.riichi.size > 0;
  const { prefs } = usePrefs();
  const [hover, setHover] = useState<TileId | null>(null);
  useEffect(() => setHover(null), [view, riichiMode]);

  // 내 차례: 버리면 텐파이가 되는 패마다 대기·예상 역 (리치 모드면 리치 기준). 리치 중(쯔모기리만)에는 계산하지 않음
  const hints = useMemo(() => {
    const m = new Map<TileId, DiscardHint>();
    if (!myTurn || view.players[view.seat]!.riichi !== 'none') return m;
    for (const t of hand) {
      if (!(riichiMode ? L.riichi.has(t) : L.discard.has(t))) continue;
      const h = discardHint(view, t, { riichi: riichiMode });
      if (h) m.set(t, h);
    }
    return m;
  }, [view, riichiMode, myTurn, hand, L]);

  const tile = (t: TileId) => {
    const ok = riichiMode ? L.riichi.has(t) : L.discard.has(t);
    const hint = hints.get(t);
    const cls = ['hand-tile', ok ? 'can' : myTurn ? 'cannot' : '', riichiMode && ok ? 'riichi-ok' : '', hint && !riichiMode ? 'tenpai-ok' : ''].filter(Boolean).join(' ');
    return (
      <span
        key={t}
        className={cls}
        onMouseEnter={hint ? () => setHover(t) : undefined}
        onMouseLeave={hint ? () => setHover((h) => (h === t ? null : h)) : undefined}
        onFocus={hint ? () => setHover(t) : undefined}
        onBlur={hint ? () => setHover((h) => (h === t ? null : h)) : undefined}
        role={ok ? 'button' : undefined}
        tabIndex={ok ? 0 : undefined}
        aria-label={ok ? `${faceNameOfId(t)} 버리기` : undefined}
        onClick={ok ? () => send(riichiMode ? { type: 'discard', seat: view.seat, tile: t, riichi: true } : { type: 'discard', seat: view.seat, tile: t }) : undefined}
        onKeyDown={ok ? (e) => (e.key === 'Enter' || e.key === ' ') && (e.currentTarget as HTMLElement).click() : undefined}
      >
        <Tile art={faceNameOfId(t)} width={unit} />
        {hint && hover === t && prefs.discardHints && <DiscardHintCard hint={hint} riichi={riichiMode} />}
      </span>
    );
  };

  return (
    // 손패는 가운데 고정, 쯔모패는 오른쪽에 따로 (쯔모할 때 손패가 밀리지 않게)
    <div className="hand" aria-label="내 손패">
      {rest.map(tile)}
      {drawn !== null && hand.includes(drawn) && <span className="drawn-slot">{tile(drawn)}</span>}
    </div>
  );
}

function TimerBar({ deadline, total, now }: { deadline: number; total: number; now: number }) {
  const left = Math.max(0, deadline - now);
  const pct = Math.min(100, (left / total) * 100);
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      <div className={`timer${left < 5000 ? ' low' : ''}`} role="timer" aria-label={`남은 시간 ${Math.ceil(left / 1000)}초`}>
        <span style={{ width: `${pct}%` }} />
      </div>
      <span className="hint-line" style={{ minWidth: 34 }}>
        {Math.ceil(left / 1000)}초
      </span>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 결과 창
// ---------------------------------------------------------------------------

function RoundResultDialog({
  result, view, nameOf, secondsLeft, waiting, onReady,
}: {
  result: RoundResult;
  view: GameView;
  nameOf: (s: Seat | null | undefined) => string;
  secondsLeft: number | null;
  waiting: boolean;
  onReady: () => void;
}) {
  const title = result.kind === 'win' ? '화료' : result.kind === 'abortive' ? `도중 유국 (${ABORT_NAME[result.abortReason!]})` : '유국';
  return (
    <div className="overlay below-top">
      <Paper wide>
        <h2 className="title" style={{ fontSize: 36 }}>
          <span className="hl">{title}</span>
        </h2>

        {result.wins.map((w, i) => {
          const s = w.score;
          const hand = w.hand.filter((t) => t !== w.winTile).sort((a, b) => a - b);
          const points = s.yakumanMultiplier > 0 ? (s.yakumanMultiplier > 1 ? `${s.yakumanMultiplier}배 역만` : LIMIT_NAMES[s.limit] || '역만') : `${s.han}판 ${s.fu}부${s.limit !== 'none' ? ` ${LIMIT_NAMES[s.limit]}` : ''}`;
          return (
            <div key={i} style={{ marginTop: 14, display: 'grid', gap: 6 }}>
              <div style={{ fontSize: 22 }}>
                {nameOf(w.seat)} — {w.from === null ? '쯔모' : `론 (방총: ${nameOf(w.from)})`}
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: 2 }}>
                {hand.map((t) => (
                  <Tile key={t} art={faceNameOfId(t)} width={30} />
                ))}
                <span style={{ width: 10 }} />
                <Tile art={faceNameOfId(w.winTile)} width={30} title="화료패" />
                {w.melds.map((m, j) => (
                  <span key={j} style={{ display: 'inline-flex', gap: 1, marginLeft: 8 }}>
                    {m.tiles.map((t) => (
                      <Tile key={t} art={faceNameOfId(t)} width={24} />
                    ))}
                  </span>
                ))}
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '2px 14px', fontSize: 18 }}>
                {s.yaku.map((y) => (
                  <span key={y.id}>
                    {y.name} {y.yakuman > 0 ? (y.yakuman > 1 ? `${y.yakuman}배 역만` : '역만') : `${y.han}판`}
                  </span>
                ))}
                {s.yakumanMultiplier === 0 && (
                  <>
                    {s.dora.dora > 0 && <span>도라 {s.dora.dora}</span>}
                    {s.dora.red > 0 && <span>적도라 {s.dora.red}</span>}
                    {s.dora.ura > 0 && <span>뒷도라 {s.dora.ura}</span>}
                    {s.dora.nuki > 0 && <span>북 {s.dora.nuki}</span>}
                  </>
                )}
              </div>
              <div style={{ fontSize: 22 }}>
                {points} · {s.payment.total.toLocaleString()}점
              </div>
            </div>
          );
        })}

        {result.kind !== 'win' && (
          <p style={{ margin: '12px 0 0', fontSize: 19 }}>
            텐파이: {result.tenpai.length ? result.tenpai.map((s) => nameOf(s)).join(', ') : '없음'}
            {result.nagashi.length > 0 && ` · 유국만관: ${result.nagashi.map((s) => nameOf(s)).join(', ')}`}
          </p>
        )}

        {/* 유국 시 공개 손패: 텐파이한 사람·구종구패 선언자 (엔진 result.hands, 나머지는 null이라 보이지 않음) */}
        {result.kind !== 'win' &&
          result.hands.map((h, seat) =>
            h ? (
              <div key={seat} style={{ marginTop: 8, display: 'grid', gap: 4 }}>
                <div style={{ fontSize: 19 }}>
                  {nameOf(seat)} — {result.abortReason === 'kyuushu' && !result.tenpai.includes(seat) ? '구종구패 선언' : '텐파이'}
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: 2 }}>
                  {[...h].sort((a, b) => a - b).map((t) => (
                    <Tile key={t} art={faceNameOfId(t)} width={28} />
                  ))}
                  {(view.players[seat]?.melds ?? []).map((m, j) => (
                    <span key={j} style={{ display: 'inline-flex', gap: 1, marginLeft: 8 }}>
                      {m.tiles.map((t) => (
                        <Tile key={t} art={faceNameOfId(t)} width={22} />
                      ))}
                    </span>
                  ))}
                </div>
              </div>
            ) : null,
          )}

        <div style={{ display: 'flex', gap: 14, alignItems: 'center', marginTop: 12, flexWrap: 'wrap' }}>
          <span>도라 표시패</span>
          {result.doraIndicators.map((t) => (
            <Tile key={t} art={faceNameOfId(t)} width={26} />
          ))}
          {result.uraIndicators.length > 0 && <span>뒷도라</span>}
          {result.uraIndicators.map((t) => (
            <Tile key={t} art={faceNameOfId(t)} width={26} />
          ))}
        </div>

        <table className="result-table" style={{ marginTop: 12 }}>
          <tbody>
            {view.players.map((p) => {
              const d = result.deltas[p.seat] ?? 0;
              return (
                <tr key={p.seat}>
                  <td>{nameOf(p.seat)}</td>
                  <td className={d > 0 ? 'plus' : d < 0 ? 'minus' : undefined} style={{ textAlign: 'right' }}>
                    {d > 0 ? '+' : ''}
                    {d.toLocaleString()}
                  </td>
                  <td style={{ textAlign: 'right' }}>{p.score.toLocaleString()}</td>
                </tr>
              );
            })}
          </tbody>
        </table>

        <Button block color="red" disabled={waiting} onClick={onReady} style={{ marginTop: 14 }}>
          {waiting ? '다른 참가자를 기다리는 중입니다' : '확인'}
          {secondsLeft !== null && ` (${secondsLeft})`}
        </Button>
      </Paper>
    </div>
  );
}

function GameOverDialog({ standings, nameOf, me, onExit }: { standings: FinalStanding[]; nameOf: (s: Seat) => string; me: Seat; onExit: () => void }) {
  return (
    <div className="overlay below-top">
      <Paper>
        <h2 className="title" style={{ fontSize: 38 }}>
          <span className="hl">게임 종료</span>
        </h2>
        <table className="result-table" style={{ marginTop: 16, fontSize: 22 }}>
          <tbody>
            {[...standings]
              .sort((a, b) => a.rank - b.rank)
              .map((s) => (
                <tr key={s.seat} style={{ fontWeight: s.seat === me ? 700 : undefined, background: s.seat === me ? 'rgba(255,210,63,0.45)' : undefined }}>
                  <td>{s.rank}위</td>
                  <td>{nameOf(s.seat)}</td>
                  <td style={{ textAlign: 'right' }}>{s.score.toLocaleString()}</td>
                </tr>
              ))}
          </tbody>
        </table>
        <Button block onClick={onExit} style={{ marginTop: 16 }}>
          나가기
        </Button>
      </Paper>
    </div>
  );
}

function YakumanToast({ data }: { data: TableData }) {
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    const e = data.events.find((x) => x.type === 'yakumanTenpai');
    if (!e || e.type !== 'yakumanTenpai') return;
    setMsg(e.status === 'confirmed' ? '역만 확정!' : '역만 준비!');
    const t = setTimeout(() => setMsg(null), 2500);
    return () => clearTimeout(t);
  }, [data.seq, data.events]);
  if (!msg) return null;
  return (
    <div className="toast">
      <span className="shout" style={{ position: 'static', transform: 'none', fontSize: 34, display: 'inline-block' }}>
        {msg}
      </span>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 훅
// ---------------------------------------------------------------------------

/** 화면 크기에 맞춘 패 크기: unit = 손패 1장 가로 px, rw = 강(버림패) 1장 가로 px */
function useTileUnit(n: number): { unit: number; rw: number } {
  const calc = () => {
    const unit = Math.round(Math.max(26, Math.min(54, window.innerWidth / 22, window.innerHeight / 15)));
    // 세로: 위쪽 막대(60) + 맞은편 줄(4인 50) + 내 영역(손패 위 한 줄 64 + 손패 + 간격)을 뺀 높이에 가운데 판+강을 맞춘다
    const bottom = unit * (4 / 3) + 10 + 64 + 20;
    // 강 3줄: 4인 판+강 높이 ≈ 14.4×rw + 56 / 3인(위쪽 강 없음) ≈ 10.4×rw + 43
    const byH = n === 4 ? (window.innerHeight - 60 - 50 - bottom - 16 - 56) / 14.4 : (window.innerHeight - 60 - bottom - 16 - 43) / 10.4;
    // 가로: 양옆 이름표 자리(약 300px씩)를 남긴다
    const byW = (window.innerWidth - 600 - 56) / 14.4;
    return { unit, rw: Math.round(Math.max(18, Math.min(52, byH, byW))) };
  };
  const [u, setU] = useState(calc);
  useEffect(() => {
    const on = () => setU(calc());
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, [n]);
  return u;
}

/** 방금 버려진 패 (강에서 표시) — 다음 타패 전까지 유지 */
function useLastDiscard(data: TableData): { seat: Seat; tile: TileId } | null {
  const [last, setLast] = useState<{ seat: Seat; tile: TileId } | null>(null);
  useEffect(() => {
    for (let i = data.events.length - 1; i >= 0; i--) {
      const e = data.events[i]!;
      if (e.type === 'discard') return setLast({ seat: e.seat, tile: e.tile });
      if (e.type === 'roundStart') return setLast(null);
    }
  }, [data.seq, data.events]);
  return last;
}

/** 타이머 표시용 현재 시각 (필요할 때만 0.25초마다 갱신) */
function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [active]);
  return now;
}

/** 이벤트 → 자리별 외침(리치·치·퐁·깡·론·쯔모·북), 1.4초 표시 */
function useShouts(data: TableData): Partial<Record<Seat, string>> {
  const [shouts, setShouts] = useState<Partial<Record<Seat, string>>>({});
  useEffect(() => {
    const next: Partial<Record<Seat, string>> = {};
    for (const e of data.events) {
      if (e.type === 'riichiEstablished') next[e.seat] = e.double ? '더블 리치' : '리치';
      else if (e.type === 'call' || e.type === 'kan') next[e.seat] = MELD_SHOUT[e.meld.type];
      else if (e.type === 'nuki') next[e.seat] = '북';
      else if (e.type === 'win') for (const w of e.result.wins) next[w.seat] = w.from === null ? '쯔모' : '론';
    }
    if (Object.keys(next).length === 0) return;
    setShouts(next);
    const t = setTimeout(() => setShouts({}), 1400);
    return () => clearTimeout(t);
  }, [data.seq, data.events]);
  return shouts;
}
