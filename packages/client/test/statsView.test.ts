import { describe, expect, it } from 'vitest';
import { averageRank, formatRate, rankPoints, yakuRows } from '../src/stats/statsView.js';

const plot = { left: 10, top: 20, width: 100, height: 60 };
const g = (rank: number, i: number) => ({ gameId: `g${i}`, endedAt: i, rank, score: 30000 - rank * 1000 });

describe('전적 화면 계산', () => {
  it('비율 표시', () => {
    expect(formatRate(null)).toBe('—');
    expect(formatRate(0)).toBe('0.0%');
    expect(formatRate(0.2345)).toBe('23.5%');
    expect(formatRate(1)).toBe('100.0%');
  });

  it('그래프: 최근 판이 오른쪽, 1위가 위, 꼴찌가 아래', () => {
    const recent = [g(1, 3), g(4, 2), g(2, 1)]; // 서버는 최근 것부터
    const pts = rankPoints(recent, 4, plot);
    expect(pts.map((p) => p.gameId)).toEqual(['g1', 'g2', 'g3']);
    expect(pts.map((p) => p.x)).toEqual([10, 60, 110]);
    expect(pts[2]!.y).toBe(20); // 1위
    expect(pts[1]!.y).toBe(80); // 4위
    expect(pts[0]!.y).toBe(40); // 2위
  });

  it('그래프: 3인은 3위가 맨 아래, 한 판이면 가운데', () => {
    const pts = rankPoints([g(3, 1)], 3, plot);
    expect(pts).toHaveLength(1);
    expect(pts[0]).toMatchObject({ x: 60, y: 80 });
  });

  it('역 목록: 이름 붙여 많은 순', () => {
    const rows = yakuRows([{ id: 'tanyao', count: 2 }, { id: 'riichi', count: 5 }, { id: 'new_yaku', count: 1 }]);
    expect(rows).toEqual([
      { id: 'riichi', name: '리치', count: 5 },
      { id: 'tanyao', name: '탕야오', count: 2 },
      { id: 'new_yaku', name: 'new_yaku', count: 1 }, // 모르는 ID는 그대로
    ]);
  });

  it('평균 순위', () => {
    expect(averageRank([])).toBeNull();
    expect(averageRank([g(1, 1), g(2, 2)])).toBe(1.5);
  });
});
