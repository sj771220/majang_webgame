/**
 * Web Audio로 짧은 소리 재생. 파일은 처음 쓸 때 한 번 받아 디코딩해 둔다(없거나 실패하면 다시 받지 않고 무시).
 * 브라우저는 사용자가 화면을 누르기 전에는 소리를 막는다. 앱 시작 때 install()로 클릭·터치·키 입력마다 오디오를 깨우고,
 * 아직 깨어나지 않았으면 그 소리는 건너뛴다(밀려 있다가 한꺼번에 나지 않게).
 */
export class SoundPlayer {
  private ctx: AudioContext | null = null;
  private readonly buffers = new Map<string, Promise<AudioBuffer | null>>();

  private context(): AudioContext | null {
    if (this.ctx) return this.ctx;
    if (typeof window === 'undefined') return null;
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    this.ctx = new AC();
    return this.ctx;
  }

  /** 앱 시작 때 한 번: 사용자 입력이 있을 때마다 (멈춰 있으면) 오디오를 깨운다 */
  install(): void {
    if (typeof window === 'undefined') return;
    const wake = () => {
      const ctx = this.context();
      if (ctx && ctx.state !== 'running') void ctx.resume().catch(() => undefined);
    };
    for (const ev of ['pointerdown', 'keydown', 'touchend'] as const) window.addEventListener(ev, wake, { capture: true, passive: true });
  }

  private load(url: string): Promise<AudioBuffer | null> {
    let p = this.buffers.get(url);
    if (!p) {
      const ctx = this.context();
      p = ctx
        ? fetch(url)
            .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
            .then((b) => ctx.decodeAudioData(b))
            .catch(() => null)
        : Promise.resolve(null);
      this.buffers.set(url, p);
    }
    return p;
  }

  preload(urls: readonly string[]): void {
    for (const u of urls) void this.load(u);
  }

  /** volume 0~1 */
  async play(url: string, volume: number): Promise<void> {
    if (volume <= 0) return;
    const ctx = this.context();
    const buf = await this.load(url);
    if (!ctx || !buf) return;
    // 막 깨우는 중이면 잠깐(최대 0.3초) 기다리고, 그래도 막혀 있으면(사용자 입력 전) 건너뜀
    if (ctx.state !== 'running') await Promise.race([ctx.resume().catch(() => undefined), new Promise((r) => setTimeout(r, 300))]);
    if (ctx.state !== 'running') return;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const gain = ctx.createGain();
    gain.gain.value = Math.min(1, volume);
    src.connect(gain).connect(ctx.destination);
    src.start();
  }
}

/** 앱 전체에서 하나 */
export const soundPlayer = new SoundPlayer();
