import { compact, niceTicks, percent } from './dashboard.model';

describe('dashboard model', () => {
  it('makes clean ticks', () => {
    expect(niceTicks(0)).toEqual([0, 1]);
    expect(niceTicks(3)).toEqual([0, 1, 2, 3]);
    expect(niceTicks(7)).toEqual([0, 2, 4, 6, 8]);
    expect(niceTicks(168)).toEqual([0, 50, 100, 150, 200]);
    expect(niceTicks(100)).toEqual([0, 25, 50, 75, 100]);
    const t = niceTicks(37);
    expect(t[0]).toBe(0);
    expect(t[t.length - 1]).toBeGreaterThanOrEqual(37);
  });

  it('formats', () => {
    expect(percent(1, 3)).toBe(33);
    expect(percent(1, 0)).toBeNull();
    expect(compact(950)).toBe('950');
    expect(compact(12500)).toBe('12.5K');
    expect(compact(226800)).toBe('2.3L');
    expect(compact(22680000)).toBe('2.3Cr');
  });
});
