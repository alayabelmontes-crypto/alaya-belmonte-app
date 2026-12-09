// The JSON directly (not form-config.ts) to avoid an import cycle with formats.ts.
import config from '../../features/applications/form-config.json';

/**
 * The society's flats, from form-config.json ("society"): blocks A, B, C,
 * floors 1-14, 4 flats per floor. Flat numbers are "<block>-<floor><unit>":
 * A-101 ... A-104 on floor 1, A-1401 ... A-1404 on floor 14. The server
 * builds the same list and refuses any other flat number.
 */
export const SOCIETY: { name: string; blocks: string[]; floors: number; flatsPerFloor: number } = config.society;

export interface Floor {
  block: string;
  floor: number;
  flats: string[];
}

export function flatNo(block: string, floor: number, unit: number): string {
  return `${block}-${floor}${String(unit).padStart(2, '0')}`;
}

/** Every floor of every block, top floor first (as in a lift panel). */
export const FLOORS: readonly Floor[] = SOCIETY.blocks.flatMap((block) =>
  Array.from({ length: SOCIETY.floors }, (_, i) => SOCIETY.floors - i).map((floor) => ({
    block,
    floor,
    flats: Array.from({ length: SOCIETY.flatsPerFloor }, (_, u) => flatNo(block, floor, u + 1)),
  })),
);

export const FLATS: readonly string[] = SOCIETY.blocks.flatMap((block) =>
  Array.from({ length: SOCIETY.floors }, (_, f) =>
    Array.from({ length: SOCIETY.flatsPerFloor }, (_, u) => flatNo(block, f + 1, u + 1)),
  ).flat(),
);

/** "a 101", "A101", "a-101" -> "A-101" (not checked). */
export function normaliseFlat(value: string): string {
  const v = (value ?? '').toUpperCase().replace(/\s+/g, '');
  const m = /^([A-Z])-?(\d{3,4})$/.exec(v);
  return m ? `${m[1]}-${m[2]}` : v;
}

export function isFlat(value: string): boolean {
  return FLATS.includes(value);
}

/** Matches a search like "1203", "a12", "B-3" against a flat number. */
export function flatMatches(flat: string, query: string): boolean {
  const q = query.toUpperCase().replace(/[\s-]/g, '');
  return !q || flat.replace('-', '').includes(q);
}
