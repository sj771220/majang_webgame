import { useEffect, useState } from 'react';
import type { StatsResponse } from '@riichi/protocol';
import { ApiError, api } from '../api.js';
import { averageRank, formatRate, formatScore, rankPoints, type RankPoint, yakuRows } from '../stats/statsView.js';
import { Button, Note, Paper, TableScatter } from '../ui/components.js';
import '../stats/stats.css';

/**
 * 내 전적 (GET /api/users/me/stats?mode=3|4) — 3인/4인 따로 (CLAUDE.md 5단계 전적 규칙).
 * - 판 수·1위율·화료율·방총율
 * - 최근 전적 그래프: 게임별 최종 순위(1위가 위), 점에 올리면 순위·점수·날짜. 표로 보기 지원.
 * - 달성한 역 횟수
 */
export function StatsScreen({ onBack }: { onBack: () => void }) {
  const [mode, setMode] = useState<3 | 4>(4);
  const [data, setData] = useState<StatsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setData(null);
    setError(null);
    api
      .getStats(mode)
      .then((d) => alive && setData(d))
      .catch((e) => alive && setError(e instanceof ApiError ? e.message : '전적을 불러오지 못했습니다.'));
    return () => {
      alive = false;
    };
  }, [mode]);

  return (
    <main className="screen">
      <TableScatter />
      <Paper wide>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <h1 className="title" style={{ fontSize: 40, margin: 0 }}>
            <span className="hl">내 전적</span>
          </h1>
          <div className="toggle-group" role="group" aria-label="인원" style={{ marginLeft: 'auto' }}>
            {([4, 3] as const).map((m) => (
              <Button key={m} small color={mode === m ? 'red' : 'paper'} aria-pressed={mode === m} onClick={() => setMode(m)}>
                {m}인 마작
              </Button>
            ))}
          </div>
        </div>

        {error && (
          <div style={{ marginTop: 16 }}>
            <Note error>{error}</Note>
          </div>
        )}
        {!data && !error && (
          <p className="muted" role="status" style={{ marginTop: 16 }}>
            불러오는 중입니다.
          </p>
        )}
        {data && <StatsBody data={data} />}

        <Button color="paper" block onClick={onBack} style={{ marginTop: 18 }}>
          돌아가기
        </Button>
      </Paper>
    </main>
  );
}

function StatsBody({ data }: { data: StatsResponse }) {
  if (data.games === 0) {
    return (
      <p className="muted" style={{ marginTop: 16, fontSize: 19 }}>
        아직 {data.mode}인 마작 기록이 없습니다. 반장전을 마치면 여기에 표시됩니다.
      </p>
    );
  }
  const avg = averageRank(data.recent);
  return (
    <>
      <div className="stat-tiles">
        <StatTile label="판 수" value={`${data.games}판`} />
        <StatTile label="1위율" value={formatRate(data.firstRate)} />
        <StatTile label="화료율" value={formatRate(data.winRate)} />
        <StatTile label="방총율" value={formatRate(data.dealInRate)} />
      </div>

      <h2 className="section-title" style={{ marginTop: 22 }}>
        최근 전적 <span className="muted" style={{ fontSize: 17 }}>최근 {data.recent.length}판{avg !== null && ` · 평균 ${avg.toFixed(2)}위`}</span>
      </h2>
      <RankChart data={data} />

      <h2 className="section-title" style={{ marginTop: 22 }}>
        달성한 역
      </h2>
      {data.yaku.length === 0 ? (
        <p className="muted">아직 화료 기록이 없습니다.</p>
      ) : (
        <table className="stat-table">
          <thead>
            <tr>
              <th scope="col">역</th>
              <th scope="col" style={{ textAlign: 'right' }}>
                횟수
              </th>
            </tr>
          </thead>
          <tbody>
            {yakuRows(data.yaku).map((y) => (
              <tr key={y.id}>
                <td>{y.name}</td>
                <td style={{ textAlign: 'right' }}>{y.count}회</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

function StatTile({ label, value }: { label: string; value: string }) {
  return (
    <div className="stat-tile">
      <div className="muted" style={{ fontSize: 17 }}>
        {label}
      </div>
      <div style={{ fontSize: 30, lineHeight: 1.1 }}>{value}</div>
    </div>
  );
}

const W = 560;
const H = 190;
const PLOT = { left: 58, top: 20, width: W - 58 - 20, height: H - 20 - 36 };
const dateText = (t: number) => new Date(t).toLocaleDateString('ko-KR', { month: 'numeric', day: 'numeric' });

/** 최근 전적: 게임별 최종 순위 선 그래프 (한 줄이므로 범례 없음, 점에 올리면 설명) */
function RankChart({ data }: { data: StatsResponse }) {
  const [hover, setHover] = useState<RankPoint | null>(null);
  const [asTable, setAsTable] = useState(false);
  const pts = rankPoints(data.recent, data.mode, PLOT);
  const ranks = Array.from({ length: data.mode }, (_, i) => i + 1);
  const rankY = (r: number) => PLOT.top + (PLOT.height * (r - 1)) / (data.mode - 1);

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
        <Button small color="ghost" aria-pressed={asTable} onClick={() => setAsTable((v) => !v)}>
          {asTable ? '그래프로 보기' : '표로 보기'}
        </Button>
      </div>
      {asTable ? (
        <table className="stat-table">
          <thead>
            <tr>
              <th scope="col">날짜</th>
              <th scope="col">순위</th>
              <th scope="col" style={{ textAlign: 'right' }}>
                점수
              </th>
            </tr>
          </thead>
          <tbody>
            {data.recent.map((g) => (
              <tr key={g.gameId}>
                <td>{dateText(g.endedAt)}</td>
                <td>{g.rank}위</td>
                <td style={{ textAlign: 'right' }}>{formatScore(g.score)}점</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="rank-chart">
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`최근 ${data.recent.length}판 순위 그래프`} onMouseLeave={() => setHover(null)}>
            {ranks.map((r) => (
              <g key={r}>
                <line x1={PLOT.left} x2={PLOT.left + PLOT.width} y1={rankY(r)} y2={rankY(r)} stroke="rgba(43,29,18,0.14)" strokeWidth={1} />
                <text x={PLOT.left - 10} y={rankY(r) + 7} textAnchor="end" fill="var(--ink-soft)" fontSize={22}>
                  {r}위
                </text>
              </g>
            ))}
            <text x={PLOT.left} y={H - 6} fill="var(--ink-soft)" fontSize={19}>
              이전
            </text>
            <text x={PLOT.left + PLOT.width} y={H - 6} textAnchor="end" fill="var(--ink-soft)" fontSize={19}>
              최근
            </text>
            {hover && <line x1={hover.x} x2={hover.x} y1={PLOT.top} y2={PLOT.top + PLOT.height} stroke="rgba(43,29,18,0.35)" strokeWidth={1} />}
            {pts.length > 1 && (
              <polyline
                points={pts.map((p) => `${p.x},${p.y}`).join(' ')}
                fill="none"
                stroke="var(--pop-blue)"
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            )}
            {pts.map((p) => (
              <g key={p.gameId}>
                <circle cx={p.x} cy={p.y} r={hover === p ? 6 : 4.5} fill="var(--pop-blue)" stroke="var(--paper)" strokeWidth={2} />
                {/* 점보다 넓은 마우스 영역 */}
                <circle cx={p.x} cy={p.y} r={14} fill="transparent" onMouseEnter={() => setHover(p)} onFocus={() => setHover(p)} onBlur={() => setHover(null)} tabIndex={0}>
                  <title>{`${dateText(p.endedAt)} · ${p.rank}위 · ${formatScore(p.score)}점`}</title>
                </circle>
              </g>
            ))}
          </svg>
          {hover && (
            <div
              className="chart-tip"
              style={{ left: `${(hover.x / W) * 100}%`, top: `${(hover.y / H) * 100}%` }}
              role="status"
            >
              <strong>{hover.rank}위</strong> {formatScore(hover.score)}점
              <div className="muted" style={{ fontSize: 15 }}>
                {dateText(hover.endedAt)}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
