import { FLATS, FLOORS, flatMatches, flatNo, isFlat, normaliseFlat } from './society';

describe('society flats', () => {
  it('has 3 blocks x 14 floors x 4 flats', () => {
    expect(FLATS.length).toBe(168);
    expect(FLOORS.length).toBe(42);
    expect(FLATS[0]).toBe('A-101');
    expect(FLATS[FLATS.length - 1]).toBe('C-1404');
  });

  it('lists the top floor first', () => {
    expect(FLOORS[0]).toEqual({ block: 'A', floor: 14, flats: ['A-1401', 'A-1402', 'A-1403', 'A-1404'] });
  });

  it('builds and checks flat numbers', () => {
    expect(flatNo('B', 3, 2)).toBe('B-302');
    expect(isFlat('B-302')).toBeTrue();
    expect(isFlat('B-305')).toBeFalse();
    expect(isFlat('D-101')).toBeFalse();
    expect(isFlat('A-1501')).toBeFalse();
  });

  it('normalises typed flat numbers', () => {
    expect(normaliseFlat(' a 101 ')).toBe('A-101');
    expect(normaliseFlat('c1404')).toBe('C-1404');
    expect(normaliseFlat('b-302')).toBe('B-302');
  });

  it('searches across blocks', () => {
    const hits = FLATS.filter((f) => flatMatches(f, '1203'));
    expect(hits).toEqual(['A-1203', 'B-1203', 'C-1203']);
    expect(flatMatches('B-302', 'b-30')).toBeTrue();
    expect(flatMatches('B-302', '')).toBeTrue();
  });
});
