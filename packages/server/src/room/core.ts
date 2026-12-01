import {
  type Action, type GameEvent, type GameState, type RoundResult, type Seat,
  apply, autoAction, createGame, decoyDelayMs, eventsFor, getView, makeConfig, previewUntilWindow, seatsToAct, timeLimitMs,
} from '@riichi/engine';
import {
  DEFAULT_VOICE, PROTOCOL_VERSION, type ErrorCode, type RoomMember, type RoomStatus, type ServerMessage, type VoiceId,
  parseClientMessage, toEngineAction,
} from '@riichi/protocol';
import type { GameRecord } from './stats.js';

/**
 * 방 1개의 로직 (docs/server-spec.md 5~8장). Cloudflare 런타임과 분리해 Node에서도 테스트한다.
 * RoomDO는 저장소·시계·소켓을 연결해 주는 껍데기다.
 *
 * - 대기실: 링크로 들어온 사람을 참가자로 등록, 인원이 차면 방장이 시작. 자리는 서버 난수로 섞음.
 * - 진행: 엔진 apply → 행동 기록 → 자리별 getView/eventsFor만 전송 → 위장 지연 → 끊긴 자리 자동 진행 → 타이머.
 * - 저장: 시드 + 행동 기록만. 재시작 시 다시 적용해 복구 (엔진이 결정적).
 */

// ---------------------------------------------------------------------------
// 외부 의존 (RoomDO / 테스트가 주입)
// ---------------------------------------------------------------------------

export interface Member {
  userId: string;
  nickname: string;
  avatarUrl: string | null;
  /** 발성 보이스 (접속 시 계정 설정, 게임 중 'voice' 메시지로 변경). 예전 기록에는 없음 */
  voice?: VoiceId;
}

export interface RoomMeta {
  roomId: string;
  mode: 3 | 4;
  hostUserId: string;
  status: RoomStatus;
  /** 입장 순서 */
  members: Member[];
  /** 게임 시작 후: 자리 → userId */
  seats: string[] | null;
  seed: string | null;
  gameId: string | null;
  startedAt: number | null;
  endedAt: number | null;
  /** 방 생성 시각 (이 필드가 생기기 전에 만든 방은 없음) */
  createdAt?: number;
}

export interface RoomStorage {
  loadMeta(): RoomMeta | null;
  saveMeta(meta: RoomMeta): void;
  appendAction(seq: number, action: Action, at: number): void;
  loadActions(): Action[];
}

export interface TimerHandle {
  cancel(): void;
}

export interface RoomClock {
  now(): number;
  setTimer(ms: number, cb: () => void): TimerHandle;
}

export interface Connection {
  readonly userId: string;
  send(msg: ServerMessage): void;
  close(code?: number, reason?: string): void;
}

export interface RoomHooks {
  /** 서버 쪽 [0,1) 난수 (자리 섞기·위장 지연) */
  random(): number;
  /** 산패 시드 (서버 crypto 난수 128비트) */
  newSeed(): string;
  newId(): string;
  /** 테스트 전용: 첫 국 산패 지정 (시작·복구 모두 같은 값을 써야 한다) */
  testWall?: () => number[];
  onStatusChange?(meta: RoomMeta): void;
  onGameEnd?(record: GameRecord): void;
}

/** 국 결과 화면 자동 진행 시간 (제안값, 스펙 13장 3번) */
export const ROUND_RESULT_MS = 15_000;
/** 서버 재시작 후 끊김 처리까지 기다리는 시간 (행동 제한 20초보다 짧게) */
export const RESTORE_GRACE_MS = 15_000;
/** 방 보관 기간: 끝난 방은 결과 열람용으로 종료 후 7일, 시작하지 않은 대기실은 생성 후 7일 (스펙 5장) */
export const ROOM_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

// ---------------------------------------------------------------------------

export class RoomCore {
  private meta: RoomMeta | null;
  private state: GameState | null = null;
  private actionSeq = 0;
  /** 연결별 업데이트 순번 (건너뛰면 클라이언트가 다시 접속) */
  private readonly updateSeq = new WeakMap<Connection, number>();
  private rounds: RoundResult[] = [];
  private readonly conns = new Map<string, Set<Connection>>();
  /** 자리 → 행동 마감 시각 */
  private deadlines = new Map<Seat, number>();
  private timers: TimerHandle[] = [];
  private nextRoundAt: number | null = null;
  private readyUsers = new Set<string>();
  /** 위장 지연 중에는 새 행동을 받지 않는다 */
  private paused = false;
  /** 아직 보내지 않은 이벤트 (step 마지막에 한 번에 전송) */
  private pendingEvents: GameEvent[] = [];
  private dirty = false;
  /** 마지막 행동 (위장 지연 판단용) */
  private decoy: { prev: GameState; action: Action; next: GameState; eventsStart: number } | null = null;
  /** 위장 지연 중 보여 주는 "창 열림 직후" 상태 (지연 중 접속·hello에도 이것만 보낸다) */
  private previewState: GameState | null = null;
  /** 마감 시각 유지 여부 (접속 변경·아직 안 닫힌 창의 응답만 있었으면 유지) */
  private keepDeadlines = false;
  /** 다음 전송을 이 사용자들에게만 (아직 안 닫힌 선언 창의 응답) */
  private privateTo: Set<string> | null = null;
  private broadcastNeeded = false;
  private restoreGrace: TimerHandle | null = null;

  constructor(
    private readonly storage: RoomStorage,
    private readonly clock: RoomClock,
    private readonly hooks: RoomHooks,
  ) {
    this.meta = storage.loadMeta();
    if (this.meta?.status === 'playing' || this.meta?.status === 'finished') this.restoreGame();
  }

  // -------------------------------------------------------------------------
  // 생성 / 복구
  // -------------------------------------------------------------------------

  /** 방 생성 (Worker가 호출). 이미 있으면 무시 */
  init(roomId: string, mode: 3 | 4, hostUserId: string): void {
    if (this.meta) return;
    this.meta = { roomId, mode, hostUserId, status: 'lobby', members: [], seats: null, seed: null, gameId: null, startedAt: null, endedAt: null, createdAt: this.clock.now() };
    this.storage.saveMeta(this.meta);
  }

  get initialized(): boolean {
    return this.meta !== null;
  }

  get status(): RoomStatus | null {
    return this.meta?.status ?? null;
  }

  get roomId(): string | null {
    return this.meta?.roomId ?? null;
  }

  /**
   * 이 방을 지워도 되는 시각. 진행 중이면 null(게임은 끊겨도 자동 진행으로 끝나므로 끝난 뒤 다시 계산).
   * createdAt이 없는 예전 대기실은 지금부터 보관 기간을 센다(fallbackNow).
   */
  expiresAt(retentionMs = ROOM_RETENTION_MS, fallbackNow = this.clock.now()): number | null {
    const m = this.meta;
    if (!m) return null;
    if (m.status === 'finished') return (m.endedAt ?? fallbackNow) + retentionMs;
    if (m.status === 'lobby') return (m.createdAt ?? fallbackNow) + retentionMs;
    return null;
  }

  /** 방 삭제 직전: 타이머를 멈추고 모든 접속을 끊는다. 이후 이 객체는 쓰지 않는다 */
  shutdown(): void {
    this.clearTimers();
    this.restoreGrace?.cancel();
    this.restoreGrace = null;
    for (const set of this.conns.values()) {
      for (const c of set) this.reject(c, 'room_closed', '보관 기간이 지나 방이 삭제되었습니다.', true);
    }
    this.conns.clear();
    this.meta = null;
    this.state = null;
  }

  /** 테스트·디버그용 (클라이언트에 보내지 않는다) */
  get gameState(): GameState | null {
    return this.state;
  }

  private restoreGame(): void {
    const m = this.meta!;
    let s = createGame(this.gameOptions()).state;
    for (const action of this.storage.loadActions()) {
      const prevPhase = s.phase;
      s = apply(s, action).state;
      this.actionSeq++;
      if (s.phase === 'roundEnd' && prevPhase !== 'roundEnd') this.trackRound(s);
    }
    this.state = s;
    if (m.status !== 'playing') return;
    // 서버 재시작(배포·객체 교체) 직후에는 아무도 접속해 있지 않지만, 곧바로 끊김 처리하면
    // 다시 들어오기도 전에 자동 쯔모기리로 국이 흘러간다. 유예 시간 동안 기다렸다가 그때도 없는 사람만 끊김 처리.
    this.restoreGrace = this.clock.setTimer(RESTORE_GRACE_MS, () => {
      this.restoreGrace = null;
      if (this.meta?.status !== 'playing' || !this.state) return;
      for (let seat = 0; seat < this.state.players.length; seat++) {
        if (this.state.players[seat]!.connected && !this.isOnline(this.meta.seats![seat]!)) {
          this.commit({ type: 'setConnected', seat, connected: false });
        }
      }
      this.step();
    });
    this.step();
  }

  private gameOptions() {
    const m = this.meta!;
    const wall = this.hooks.testWall?.();
    return { config: makeConfig(m.mode), seed: m.seed!, ...(wall ? { wall } : {}) };
  }

  private trackRound(s: GameState): void {
    this.rounds.push(structuredClone(s.lastResult!));
  }

  // -------------------------------------------------------------------------
  // 접속
  // -------------------------------------------------------------------------

  connect(conn: Connection, user: Member): void {
    const m = this.meta;
    if (!m) return this.reject(conn, 'not_member', '존재하지 않는 방입니다.', true);
    const isMember = m.members.some((x) => x.userId === user.userId);

    if (m.status === 'lobby' && !isMember) {
      if (m.members.length >= m.mode) return this.reject(conn, 'room_full', '방이 가득 찼습니다.', true);
      m.members.push({ ...user });
      // 방장은 방을 만든 사람. 만든 사람보다 다른 사람이 먼저 들어와도 바꾸지 않는다.
      // 방장이 나가 대기실이 비었던 경우(빈 방장)에만 새로 들어온 사람이 방장
      if (m.hostUserId === '') m.hostUserId = user.userId;
      // 방장이 링크만 만들고 나간 사이 자리가 다 차면 아무도 시작할 수 없으므로, 그때는 먼저 들어온 사람이 방장
      if (m.members.length === m.mode && !m.members.some((x) => x.userId === m.hostUserId)) m.hostUserId = m.members[0]!.userId;
      this.storage.saveMeta(m);
    } else if (!isMember) {
      return this.reject(conn, 'room_started', '이미 시작된 게임입니다.', true);
    } else {
      // 닉네임·사진 갱신
      const me = m.members.find((x) => x.userId === user.userId)!;
      me.nickname = user.nickname;
      me.avatarUrl = user.avatarUrl;
      if (user.voice) me.voice = user.voice;
    }

    const set = this.conns.get(user.userId) ?? new Set();
    const wasOffline = set.size === 0;
    set.add(conn);
    this.conns.set(user.userId, set);

    this.broadcastLobby();
    if (m.status === 'playing' && this.state) {
      const seat = this.seatOf(user.userId)!;
      if (wasOffline && !this.state.players[seat]!.connected) {
        this.commit({ type: 'setConnected', seat, connected: true });
        this.step();
        // 위장 지연 중이면 step이 결과를 미루므로, 들어온 사람에게는 지금 보여 줄 수 있는 화면(미리보기)을 바로 보낸다
        if (this.paused) this.sendUpdate(conn, []);
      } else {
        this.sendUpdate(conn, []);
      }
    } else if (m.status === 'finished' && this.state) {
      this.sendUpdate(conn, []);
      this.sendGameOver(conn);
    }
  }

  disconnect(conn: Connection): void {
    const m = this.meta;
    const set = this.conns.get(conn.userId);
    if (!m || !set) return;
    set.delete(conn);
    if (set.size > 0) return;
    this.conns.delete(conn.userId);

    if (m.status === 'lobby') {
      // 대기실에서 나가면 참가 취소. 방장이 나가면 다음 참가자가 방장 (제안값, 스펙 13장 2번)
      m.members = m.members.filter((x) => x.userId !== conn.userId);
      if (m.hostUserId === conn.userId) m.hostUserId = m.members[0]?.userId ?? ''; // 아무도 없으면 빈 방장
      this.storage.saveMeta(m);
      this.broadcastLobby();
    } else if (m.status === 'playing' && this.state) {
      const seat = this.seatOf(conn.userId)!;
      this.readyUsers.delete(conn.userId);
      this.commit({ type: 'setConnected', seat, connected: false });
      this.step();
      // 국 결과 화면에서 남은 접속자가 모두 확인한 상태라면 바로 다음 국
      if (this.state.phase === 'roundEnd' && this.allReady()) this.goNextRound();
    }
  }

  message(conn: Connection, raw: string): void {
    const msg = parseClientMessage(raw);
    if (!msg) {
      let v: unknown;
      try { v = (JSON.parse(raw) as { v?: unknown }).v; } catch { /* ignore */ }
      return this.reject(conn, v !== undefined && v !== PROTOCOL_VERSION ? 'version' : 'bad_message', '잘못된 메시지입니다.');
    }
    const m = this.meta;
    if (!m || !m.members.some((x) => x.userId === conn.userId)) return this.reject(conn, 'not_member', '참가자가 아닙니다.');

    switch (msg.type) {
      case 'hello':
        this.sendLobby(conn);
        if (this.state) this.sendUpdate(conn, []);
        return;
      case 'start':
        return this.start(conn);
      case 'ready':
        return this.ready(conn);
      case 'voice': {
        // 게임 중에도 바로 반영: 대기실 목록·다음 업데이트의 roster에 실려 다른 사람 화면에서 이 목소리로 재생
        const me = m.members.find((x) => x.userId === conn.userId)!;
        if (me.voice === msg.voice) return;
        me.voice = msg.voice;
        this.storage.saveMeta(m);
        this.broadcastLobby();
        if (this.state && !this.paused) for (const c of this.conns.values()) for (const x of c) this.sendUpdate(x, []);
        return;
      }
      case 'action': {
        if (m.status !== 'playing' || !this.state) return this.reject(conn, 'not_ready', '게임 중이 아닙니다.', false, msg.reqId);
        if (this.paused) return this.reject(conn, 'not_ready', '잠시 후 다시 시도하세요.', false, msg.reqId);
        const seat = this.seatOf(conn.userId)!;
        const action = toEngineAction(msg.action, seat);
        try {
          this.commit(action);
        } catch (e) {
          return this.reject(conn, 'illegal_action', e instanceof Error ? e.message : '불가능한 행동', false, msg.reqId);
        }
        this.step();
        return;
      }
    }
  }

  // -------------------------------------------------------------------------
  // 대기실 → 시작
  // -------------------------------------------------------------------------

  private start(conn: Connection): void {
    const m = this.meta!;
    if (m.status !== 'lobby') return this.reject(conn, 'room_started', '이미 시작했습니다.');
    if (conn.userId !== m.hostUserId) return this.reject(conn, 'not_host', '방장만 시작할 수 있습니다.');
    if (m.members.length !== m.mode) return this.reject(conn, 'not_ready', `${m.mode}명이 모여야 시작할 수 있습니다.`);

    // 자리 배정: 서버 난수로 섞기
    const seats = m.members.map((x) => x.userId);
    for (let i = seats.length - 1; i > 0; i--) {
      const j = Math.floor(this.hooks.random() * (i + 1));
      [seats[i], seats[j]] = [seats[j]!, seats[i]!];
    }
    m.seats = seats;
    m.seed = this.hooks.newSeed();
    m.gameId = this.hooks.newId();
    m.startedAt = this.clock.now();
    m.status = 'playing';
    this.storage.saveMeta(m);
    this.hooks.onStatusChange?.(m);

    const created = createGame(this.gameOptions());
    this.state = created.state;
    this.pendingEvents.push(...created.events);
    this.dirty = true;
    this.broadcastLobby();
    // 시작 시점에 이미 끊긴 사람이 있으면 기록
    for (let seat = 0; seat < seats.length; seat++) {
      if (!this.isOnline(seats[seat]!)) this.commit({ type: 'setConnected', seat, connected: false });
    }
    this.step();
  }

  // -------------------------------------------------------------------------
  // 진행
  // -------------------------------------------------------------------------

  /** 행동 적용 + 기록. 이벤트는 모아 두었다가 step 마지막에 한 번에 보낸다 */
  private commit(action: Action): void {
    const prev = this.state!;
    const r = apply(prev, action); // 불가능한 행동이면 여기서 예외
    this.state = r.state;
    this.storage.appendAction(this.actionSeq++, action, this.clock.now());
    const eventsStart = this.pendingEvents.length;
    this.pendingEvents.push(...r.events);
    this.dirty = true;

    // 선언 창이 아직 닫히지 않은 응답(패스·시간 초과 등)은 응답한 본인에게만 알린다.
    // 다른 사람에게 업데이트가 가면 "창에 다른 선택지 보유자가 있다"는 사실이 드러나기 때문.
    const windowStillOpen = prev.phase === 'call' && r.state.phase === 'call' && 'seat' in action && action.type !== 'setConnected';
    if (windowStillOpen) {
      const responder = this.meta!.seats![(action as { seat: Seat }).seat]!;
      if (this.privateTo) this.privateTo.add(responder);
      else if (!this.broadcastNeeded) this.privateTo = new Set([responder]);
    } else {
      this.privateTo = null;
      this.broadcastNeeded = true;
    }
    // 마감 시각 유지: 접속 상태 변경이나 아직 안 닫힌 창의 응답이면 남은 사람의 마감은 그대로 (시간이 늘지 않게)
    if (action.type !== 'setConnected' && !windowStillOpen) this.keepDeadlines = false;

    // 위장 지연 후보: 창이 열릴 수 있는 행동(타패·깡·북 뽑기)
    this.decoy = { prev, action, next: r.state, eventsStart };
    if (r.state.phase === 'roundEnd' && prev.phase !== 'roundEnd') this.onRoundEnd();
  }

  /**
   * 진행 루프: 위장 지연 → (게임 종료 | 국 결과 대기 | 끊긴 자리 자동 진행 | 행동 타이머) → 모아 둔 결과 전송
   */
  private step(): void {
    for (let guard = 0; guard < 10000; guard++) {
      if (this.paused || !this.state || this.meta?.status !== 'playing') return;

      // 창이 열리지 않은 타패 뒤 확률적 지연 (서버 난수).
      // 진짜 창이 열렸을 때와 똑같이 보이도록: 타패까지만 반영된 "창 열림 직후" 화면을 먼저 보내고,
      // 다음 쯔모 등 나머지 결과는 지연 후 보낸다. 지연 중에는 행동을 받지 않는다.
      if (this.decoy) {
        const { prev, action, next, eventsStart } = this.decoy;
        this.decoy = null;
        const delay = decoyDelayMs(prev, action, next, this.hooks.random);
        if (delay > 0) {
          const preview = previewUntilWindow(prev, action);
          const shown = [...this.pendingEvents.slice(0, eventsStart), ...preview.events];
          this.pendingEvents = this.pendingEvents.slice(eventsStart + preview.events.length);
          this.clearTimers();
          this.deadlines = new Map();
          this.paused = true;
          this.previewState = preview.state;
          this.privateTo = null;
          this.broadcastNeeded = false;
          this.dirty = false;
          this.broadcastUpdate(shown);
          this.dirty = true; // 나머지 결과는 지연 후 전송
          this.broadcastNeeded = true;
          this.timers.push(this.clock.setTimer(delay, () => {
            this.paused = false;
            this.previewState = null;
            this.keepDeadlines = false;
            this.step();
          }));
          return;
        }
      }

      const s = this.state;
      if (s.phase === 'gameEnd') {
        this.flush();
        return this.finish();
      }
      if (s.phase === 'roundEnd') {
        this.scheduleNextRound();
        return this.flush();
      }
      const offline = seatsToAct(s).find((seat) => !s.players[seat]!.connected);
      const auto = offline !== undefined ? autoAction(s, offline) : null;
      if (auto) {
        this.commit(auto);
        continue;
      }
      this.scheduleActionTimers();
      return this.flush();
    }
    throw new Error('진행 루프가 끝나지 않음');
  }

  private flush(): void {
    if (!this.dirty) return;
    this.dirty = false;
    const events = this.pendingEvents;
    this.pendingEvents = [];
    const only = this.privateTo;
    this.privateTo = null;
    this.broadcastNeeded = false;
    if (only) {
      // 아직 닫히지 않은 선언 창의 응답: 응답한 사람에게만
      for (const userId of only) for (const c of this.conns.get(userId) ?? []) this.sendUpdate(c, events);
      return;
    }
    this.broadcastUpdate(events);
  }

  private scheduleActionTimers(): void {
    this.clearTimers();
    const s = this.state!;
    const now = this.clock.now();
    const keep = this.keepDeadlines ? this.deadlines : new Map<Seat, number>();
    this.deadlines = new Map();
    this.keepDeadlines = true;
    for (const seat of seatsToAct(s)) {
      const deadline = keep.get(seat) ?? now + timeLimitMs(s, seat);
      this.deadlines.set(seat, deadline);
      this.timers.push(this.clock.setTimer(Math.max(0, deadline - now), () => {
        if (this.paused || !this.state || !seatsToAct(this.state).includes(seat)) return;
        this.commit({ type: 'timeout', seat });
        this.step();
      }));
    }
  }

  private onRoundEnd(): void {
    this.trackRound(this.state!);
    this.readyUsers.clear();
    this.nextRoundAt = null;
  }

  private scheduleNextRound(): void {
    this.clearTimers();
    this.deadlines = new Map();
    if (this.nextRoundAt === null) {
      this.nextRoundAt = this.clock.now() + ROUND_RESULT_MS;
      this.dirty = true; // 결과 화면 마감 시각을 알린다
    }
    this.timers.push(this.clock.setTimer(Math.max(0, this.nextRoundAt - this.clock.now()), () => this.goNextRound()));
  }

  private ready(conn: Connection): void {
    if (this.state?.phase !== 'roundEnd') return this.reject(conn, 'not_ready', '국 결과 화면이 아닙니다.');
    this.readyUsers.add(conn.userId);
    if (this.allReady()) this.goNextRound();
  }

  /** 접속 중인 참가자가 모두 확인 */
  private allReady(): boolean {
    const online = this.meta!.seats!.filter((u) => this.isOnline(u));
    return online.length > 0 && online.every((u) => this.readyUsers.has(u));
  }

  private goNextRound(): void {
    if (this.state?.phase !== 'roundEnd' || this.meta?.status !== 'playing') return;
    this.nextRoundAt = null;
    this.commit({ type: 'nextRound' });
    this.step();
  }

  private finish(): void {
    this.restoreGrace?.cancel();
    this.restoreGrace = null;
    const m = this.meta!;
    this.clearTimers();
    this.deadlines = new Map();
    m.status = 'finished';
    m.endedAt = this.clock.now();
    this.storage.saveMeta(m);
    this.hooks.onStatusChange?.(m);
    this.hooks.onGameEnd?.({
      gameId: m.gameId!, roomId: m.roomId, mode: m.mode, startedAt: m.startedAt!, endedAt: m.endedAt,
      seats: m.seats!, standings: this.state!.standings!, rounds: this.rounds,
    });
    this.broadcastLobby();
    for (const set of this.conns.values()) for (const c of set) this.sendGameOver(c);
  }

  private clearTimers(): void {
    for (const t of this.timers) t.cancel();
    this.timers = [];
  }

  // -------------------------------------------------------------------------
  // 전송
  // -------------------------------------------------------------------------

  private seatOf(userId: string): Seat | null {
    const i = this.meta?.seats?.indexOf(userId) ?? -1;
    return i >= 0 ? i : null;
  }

  private isOnline(userId: string): boolean {
    return (this.conns.get(userId)?.size ?? 0) > 0;
  }

  private members(): RoomMember[] {
    const m = this.meta!;
    return m.members.map((x) => ({ ...x, voice: x.voice ?? DEFAULT_VOICE, connected: this.isOnline(x.userId), seat: this.seatOf(x.userId) }));
  }

  private roster(): RoomMember[] {
    const byId = new Map(this.members().map((x) => [x.userId, x]));
    return this.meta!.seats!.map((u) => byId.get(u)!);
  }

  private sendLobby(conn: Connection): void {
    const m = this.meta!;
    conn.send({ v: PROTOCOL_VERSION, type: 'lobby', roomId: m.roomId, mode: m.mode, status: m.status, hostUserId: m.hostUserId, members: this.members(), you: conn.userId });
  }

  private broadcastLobby(): void {
    for (const set of this.conns.values()) for (const c of set) this.sendLobby(c);
  }

  private sendUpdate(conn: Connection, events: GameEvent[]): void {
    // 위장 지연 중에는 "창 열림 직후" 미리보기만 보여 준다 (실제 진행 상태가 새지 않게)
    const s = this.previewState ?? this.state;
    const seat = this.seatOf(conn.userId);
    if (!s || seat === null) return;
    const view = getView(s, seat);
    const acting = seatsToAct(s);
    // 연결별 순번: 그 연결이 받은 업데이트마다 1씩 증가 (건너뛰면 클라이언트가 다시 접속)
    const seq = (this.updateSeq.get(conn) ?? 0) + 1;
    this.updateSeq.set(conn, seq);
    conn.send({
      v: PROTOCOL_VERSION,
      type: 'update',
      seq,
      events: eventsFor(events, seat),
      view,
      roster: this.roster(),
      myDeadline: acting.includes(seat) ? (this.deadlines.get(seat) ?? null) : null,
      turnDeadline: view.phase === 'turn' ? (this.deadlines.get(s.turn) ?? null) : null,
      nextRoundAt: s.phase === 'roundEnd' ? this.nextRoundAt : null,
    });
  }

  private broadcastUpdate(events: GameEvent[]): void {
    for (const set of this.conns.values()) for (const c of set) this.sendUpdate(c, events);
  }

  private sendGameOver(conn: Connection): void {
    if (!this.state?.standings) return;
    conn.send({ v: PROTOCOL_VERSION, type: 'gameOver', standings: this.state.standings, roster: this.roster() });
  }

  private reject(conn: Connection, code: ErrorCode, message: string, close = false, reqId?: number): void {
    conn.send({ v: PROTOCOL_VERSION, type: 'error', code, message, ...(reqId !== undefined ? { reqId } : {}) });
    if (close) conn.close(4000, code);
  }
}
