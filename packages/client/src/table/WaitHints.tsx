import { type DiscardHint, type GameView, type ScorePreview, type WaitHint, waitHints } from '@riichi/engine';
import { LIMIT_NAMES } from '@riichi/rules';
import { useMemo } from 'react';
import { Tile, faceNameOfId } from '../tiles/index.js';

/**
 * 대기패 표시 (engine/hints — 내 화면 정보만으로 계산).
 * - WaitBar: 텐파이면 손패 위에 대기패·남은 장수. 리치 중에는 내 차례에도 항상 보임.
 * - DiscardHintCard: 손패에 마우스를 올리면 그 패를 버렸을 때의 대기·예상 역 미니 창.
 */

const kindArt = (kind: number) => faceNameOfId(kind * 4 + 1);

export function WaitBar({ view, unit }: { view: GameView; unit: number }) {
  const me = view.players[view.seat]!;
  const myTurnDrawn = view.self.hand.length % 3 === 2;
  // 내 차례(뽑은 상태)에는 리치 중일 때만 — 그 외에는 무엇을 버리느냐에 따라 대기가 달라지므로 손패 힌트로 본다
  const show = !myTurnDrawn || me.riichi !== 'none';
  const hints = useMemo(() => (show ? waitHints(view) : []), [view, show]);
  if (hints.length === 0) return null;
  const total = hints.reduce((a, h) => a + h.remaining, 0);
  return (
    <div className="wait-bar" aria-label="대기패">
      <strong>{me.riichi !== 'none' ? '리치 대기' : '대기'}</strong>
      {hints.map((h) => (
        <span key={h.kind} className={h.furiten ? 'wait furiten' : 'wait'} title={waitTitle(h)}>
          <Tile art={kindArt(h.kind)} width={unit * 0.62} />
          <span className="wait-count">{h.remaining}장</span>
        </span>
      ))}
      <span className="muted-ink">남은 {total}장</span>
      {view.self.furiten && <strong className="furiten-label">후리텐</strong>}
    </div>
  );
}

function waitTitle(h: WaitHint): string {
  const part = (label: string, p: ScorePreview | null) => `${label}: ${p ? `${pointsText(p)} (${yakuText(p)})` : '역 없음'}`;
  return [part('론', h.ron), part('쯔모', h.tsumo), h.furiten ? '내 버림패에 있어 론 불가(후리텐)' : ''].filter(Boolean).join('\n');
}

const yakuText = (p: ScorePreview) =>
  [
    ...p.yaku.map((y) => (y.yakuman > 0 ? `${y.name}${y.yakuman > 1 ? ` ${y.yakuman}배` : ''}` : `${y.name} ${y.han}`)),
    ...(p.yakumanMultiplier === 0 && p.dora > 0 ? [`도라 ${p.dora}`] : []),
  ].join(' · ');

const pointsText = (p: ScorePreview) => {
  const label =
    p.yakumanMultiplier > 0
      ? p.yakumanMultiplier > 1
        ? `${p.yakumanMultiplier}배 역만`
        : '역만'
      : p.limit !== 'none'
        ? `${p.han}판 ${LIMIT_NAMES[p.limit as keyof typeof LIMIT_NAMES] ?? ''}`
        : `${p.han}판 ${p.fu}부`;
  return `${label} ${p.points.toLocaleString()}점`;
};

/** 손패 위 미니 창: 이 패를 버리면 어떤 대기·역이 되는지 */
export function DiscardHintCard({ hint, riichi }: { hint: DiscardHint; riichi: boolean }) {
  return (
    <div className="discard-hint" role="tooltip">
      <div className="discard-hint-title">
        <Tile art={faceNameOfId(hint.tile)} width={22} /> 버리면 {riichi ? '리치 · ' : ''}텐파이
      </div>
      {hint.waits.map((w) => (
        <div key={w.kind} className="discard-hint-row">
          <span className="discard-hint-tile">
            <Tile art={kindArt(w.kind)} width={24} />
            <span>{w.remaining}장</span>
          </span>
          <div className="discard-hint-scores">
            {w.furiten ? (
              <span className="furiten-label">론 불가(후리텐)</span>
            ) : (
              <ScoreLine label="론" p={w.ron} />
            )}
            <ScoreLine label="쯔모" p={w.tsumo} />
          </div>
        </div>
      ))}
      <div className="discard-hint-note">뒷도라·일발 등은 빼고 계산한 예상입니다.</div>
    </div>
  );
}

function ScoreLine({ label, p }: { label: string; p: ScorePreview | null }) {
  return (
    <div>
      <strong>{label}</strong> {p ? <>{pointsText(p)} <span className="muted-ink">({yakuText(p)})</span></> : <span className="muted-ink">역 없음</span>}
    </div>
  );
}
