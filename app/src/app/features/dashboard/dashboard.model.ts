/** Committee dashboard: yearly totals from the server (no personal data). */

export interface TypeCount {
  type: string;
  count: number;
}

export interface CategoryCount {
  category: string;
  count: number;
}

export interface BlockDues {
  block: string;
  flats: number;
  paidMonths: number;
  pendingFlats: number;
}

export interface Dashboard {
  fy: string;
  currentFy: string;
  months: string[];
  generatedAt: string;
  tampered: number;
  applications: {
    total: number;
    byMonth: number[];
    byType: TypeCount[];
    pending: number;
    approved: number;
    rejected: number;
  };
  complaints: {
    total: number;
    open: number;
    resolved: number;
    rejected: number;
    byMonth: number[];
    byCategory: CategoryCount[];
    avgDays: number | null;
    rated: number;
    avgRating: number | null;
  };
  dues: {
    flats: number;
    dueCount: number;
    collected: number;
    amounts: { monthly: number; yearly: number };
    paidFlatMonths: number;
    dueFlatMonths: number;
    pendingFlats: number;
    paidByMonth: number[];
    byBlock: BlockDues[];
  };
}

/** Whole-number percentage, or null when there is nothing to divide by. */
export function percent(part: number, whole: number): number | null {
  return whole > 0 ? Math.round((part / whole) * 100) : null;
}

/**
 * Clean axis ticks from 0 to at least `max`: steps of 1, 2, 2.5 or 5 x 10^n,
 * about `count` of them. Always at least [0, 1].
 */
export function niceTicks(max: number, count = 4): number[] {
  if (!(max > 0)) return [0, 1];
  const raw = max / count;
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).filter((s) => s < 1 || Number.isInteger(s)).find((s) => s >= raw) ?? 10 * pow;
  const whole = Math.max(1, step);
  const ticks: number[] = [];
  for (let v = 0; v < max + whole; v += whole) {
    ticks.push(Math.round(v * 100) / 100);
    if (v >= max) break;
  }
  return ticks;
}

/** 1,284 / 12.9K / 4.2L style compact numbers for axis ticks (Indian lakh / crore). */
export function compact(n: number): string {
  if (n >= 1e7) return trim(n / 1e7) + 'Cr';
  if (n >= 1e5) return trim(n / 1e5) + 'L';
  if (n >= 1e4) return trim(n / 1e3) + 'K';
  return n.toLocaleString('en-IN');
}

function trim(v: number): string {
  return (Math.round(v * 10) / 10).toString();
}
