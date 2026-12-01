import type { StatsResponse } from '@riichi/protocol';
import { yakuName } from '@riichi/rules';

/** 전적 화면 표시용 계산 (화면 없이 테스트) */

/** 0.234 → "23.4%", 없으면 "—" */
export const formatRate = (r: number | null): string => (r === null ? '—' : `${(Math.round(r * 1000) / 10).toFixed(1)}%`);

export const formatScore = (n: number): string => n.toLocaleString('ko-KR');

export interface RankPoint {
  x: number;
  y: number;
  rank: number;
  score: number;
  endedAt: number;
  gameId: string;
}

/**
 * 최근 전적 그래프 좌표: 왼쪽이 오래된 판, 오른쪽이 최근 판. 1위가 위.
 * plot = 그림 영역(px). 한 판뿐이면 가운데.
 */
export function rankPoints(recent: StatsResponse['recent'], mode: 3 | 4, plot: { left: number; top: number; width: number; height: number }): RankPoint[] {
  const games = [...recent].reverse();
  const n = games.length;
  return games.map((g, i) => ({
    x: plot.left + (n === 1 ? plot.width / 2 : (plot.width * i) / (n - 1)),
    y: plot.top + (plot.height * (g.rank - 1)) / (mode - 1),
    rank: g.rank,
    score: g.score,
    endedAt: g.endedAt,
    gameId: g.gameId,
  }));
}

/** 달성한 역: 이름 붙여 많은 순 (같으면 이름순) */
export function yakuRows(yaku: StatsResponse['yaku']): { id: string; name: string; count: number }[] {
  return yaku.map((y) => ({ ...y, name: yakuName(y.id) })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'ko'));
}

export function averageRank(recent: StatsResponse['recent']): number | null {
  return recent.length ? recent.reduce((a, g) => a + g.rank, 0) / recent.length : null;
}
