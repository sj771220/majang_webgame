import {
  apply, autoAction, createGame, eventsFor, getView, makeConfig, seatsToAct, timeLimitMs,
  type Action, type GameEvent, type GameState, type GameView, type PlayerAction, type Seat,
} from '@riichi/engine';
import type { FinalStanding } from '@riichi/engine';
import { DEFAULT_VOICE, VOICE_IDS, type RoomMember, type VoiceId } from '@riichi/protocol';

/**
 * 개발자 모드: 서버 없이 브라우저에서 엔진을 직접 돌린다 (CLAUDE.md 4단계 "로컬에서 엔진을 직접 돌려 플레이").
 * - 나(사람) 1명 + 봇 2~3명. 봇은 쯔모기리·패스만 한다(엔진 autoAction). 화면에는 다른 참가자처럼 보인다.
 * - 화면에 넘기는 데이터는 서버 update 메시지와 같은 모양(TableData)이라, 같은 게임 테이블 화면을 그대로 쓴다.
 * - 제한 시간(20초/5초), 국 결과 15초 또는 확인 시 다음 국은 서버와 같은 규칙으로 흉내 낸다.
 */

/** 게임 테이블 화면이 받는 데이터 (서버 UpdateMessage와 같은 필드) */
export interface TableData {
  seq: number;
  events: GameEvent[];
  view: GameView;
  roster: RoomMember[];
  myDeadline: number | null;
  turnDeadline: number | null;
  nextRoundAt: number | null;
}

export interface Scheduler {
  setTimer(ms: number, fn: () => void): () => void;
  now(): number;
}

const realScheduler: Scheduler = {
  setTimer: (ms, fn) => {
    const t = setTimeout(fn, ms);
    return () => clearTimeout(t);
  },
  now: () => Date.now(),
};

export const ROUND_RESULT_MS = 15_000;
export const BOT_NAMES = ['봇 하나', '봇 둘', '봇 셋'];

export interface LocalGameOptions {
  mode: 3 | 4;
  me: { userId: string; nickname: string; avatarUrl: string | null; voice?: VoiceId };
  /** 봇이 쯔모기리하기까지 기다리는 시간 (보기 좋게) */
  botDelayMs?: number;
  /** 제한 시간 사용 (기본 사용) */
  timeLimit?: boolean;
  seed?: string;
  mySeat?: Seat;
  scheduler?: Scheduler;
}

function randomSeed(): string {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}

export class LocalGame {
  readonly mode: 3 | 4;
  readonly seat: Seat;
  readonly roster: RoomMember[];
  /** 산패 시드 (같은 시드·자리로 다시 열면 같은 패가 나온다 — 버그 재현용) */
  readonly seed: string;
  private state: GameState;
  private pending: GameEvent[] = [];
  private seq = 0;
  private cancels: (() => void)[] = [];
  private listeners = new Set<(d: TableData) => void>();
  private snapshot: TableData | null = null;
  private running = false;
  private myDeadline: number | null = null;
  private nextRoundAt: number | null = null;
  private readonly sched: Scheduler;
  private readonly botDelayMs: number;
  private readonly useTimeLimit: boolean;

  constructor(opts: LocalGameOptions) {
    this.mode = opts.mode;
    this.sched = opts.scheduler ?? realScheduler;
    this.botDelayMs = opts.botDelayMs ?? 450;
    this.useTimeLimit = opts.timeLimit ?? true;
    this.seat = opts.mySeat ?? Math.floor(Math.random() * opts.mode);
    let bot = 0;
    // 봇은 내 보이스와 겹치지 않는 보이스를 차례로 (발성이 누구 것인지 구분되게)
    const myVoice = opts.me.voice ?? DEFAULT_VOICE;
    const botVoices = VOICE_IDS.filter((v) => v !== myVoice);
    this.roster = Array.from({ length: opts.mode }, (_, seat) =>
      seat === this.seat
        ? { ...opts.me, voice: myVoice, connected: true, seat }
        : { userId: `bot-${seat}`, nickname: BOT_NAMES[bot]!, avatarUrl: null, voice: botVoices[bot++ % botVoices.length]!, connected: true, seat },
    );
    this.seed = opts.seed ?? randomSeed();
    const created = createGame({ config: makeConfig(opts.mode), seed: this.seed });
    this.state = created.state;
    this.pending.push(...created.events);
  }

  /** 내 보이스 변경 (다음 화면 갱신부터 반영) */
  setMyVoice(voice: VoiceId): void {
    const me = this.roster.find((r) => r.seat === this.seat);
    if (!me || me.voice === voice) return;
    me.voice = voice;
    if (!this.snapshot) return;
    // 이벤트 없는 갱신 (소리는 나지 않고 자리 정보만 바뀜)
    this.snapshot = { ...this.snapshot, seq: ++this.seq, events: [], roster: this.roster.map((r) => ({ ...r })) };
    for (const fn of this.listeners) fn(this.snapshot);
  }

  get current(): TableData | null {
    return this.snapshot;
  }

  get finalStandings(): FinalStanding[] | null {
    return this.state.standings;
  }

  subscribe(fn: (d: TableData) => void): () => void {
    this.listeners.add(fn);
    if (this.snapshot) fn(this.snapshot);
    return () => this.listeners.delete(fn);
  }

  /** 진행 시작(또는 멈춘 곳에서 다시 시작). 여러 번 불러도 안전 */
  start(): void {
    if (this.running) return;
    this.running = true;
    this.step();
  }

  stop(): void {
    this.running = false;
    this.clearTimers();
  }

  /** 내 행동. 불가능한 행동이면 오류 문구 */
  act(action: PlayerAction): string | null {
    if (!this.running) return '게임이 진행 중이 아닙니다.';
    try {
      this.commit({ ...action, seat: this.seat } as Action);
    } catch (e) {
      return e instanceof Error ? e.message : '불가능한 행동입니다.';
    }
    this.step();
    return null;
  }

  /** 국 결과 확인 → 다음 국 (참가자가 나 혼자이므로 바로) */
  ready(): void {
    if (this.running && this.state.phase === 'roundEnd') this.goNextRound();
  }

  // -------------------------------------------------------------------------

  private commit(action: Action): void {
    const r = apply(this.state, action);
    this.state = r.state;
    this.pending.push(...r.events);
  }

  private clearTimers(): void {
    for (const c of this.cancels) c();
    this.cancels = [];
  }

  private timer(ms: number, fn: () => void): void {
    this.cancels.push(this.sched.setTimer(ms, () => this.running && fn()));
  }

  private goNextRound(): void {
    this.nextRoundAt = null;
    this.commit({ type: 'nextRound' });
    this.step();
  }

  /** 봇 차례·선언 창을 처리하고, 내 차례나 국 종료에서 멈춰 화면을 갱신 */
  private step(): void {
    this.clearTimers();
    this.myDeadline = null;
    for (let guard = 0; guard < 1000; guard++) {
      const s = this.state;
      if (s.phase === 'gameEnd') return this.publish();
      if (s.phase === 'roundEnd') {
        if (this.nextRoundAt === null) this.nextRoundAt = this.sched.now() + ROUND_RESULT_MS;
        this.timer(Math.max(0, this.nextRoundAt - this.sched.now()), () => this.goNextRound());
        return this.publish();
      }
      const acting = seatsToAct(s);
      // 선언 창: 봇은 바로 패스
      if (s.phase === 'call') {
        const bot = acting.find((x) => x !== this.seat);
        if (bot !== undefined) {
          this.commit(autoAction(s, bot)!);
          continue;
        }
      }
      if (s.phase === 'turn' && s.turn !== this.seat) {
        // 봇 차례: 잠깐 뒤 쯔모기리
        const bot = s.turn;
        this.timer(this.botDelayMs, () => {
          const a = autoAction(this.state, bot);
          if (a) this.commit(a);
          this.step();
        });
        return this.publish();
      }
      if (acting.includes(this.seat) && this.useTimeLimit) {
        const ms = timeLimitMs(s, this.seat);
        this.myDeadline = this.sched.now() + ms;
        this.timer(ms, () => {
          this.commit({ type: 'timeout', seat: this.seat });
          this.step();
        });
      }
      return this.publish();
    }
    throw new Error('진행 루프가 끝나지 않음');
  }

  private publish(): void {
    const s = this.state;
    const view = getView(s, this.seat);
    this.snapshot = {
      seq: ++this.seq,
      events: eventsFor(this.pending, this.seat),
      view,
      roster: this.roster,
      myDeadline: this.myDeadline,
      turnDeadline: view.phase === 'turn' && s.turn === this.seat ? this.myDeadline : null,
      nextRoundAt: s.phase === 'roundEnd' ? this.nextRoundAt : null,
    };
    this.pending = [];
    for (const fn of this.listeners) fn(this.snapshot);
  }
}
