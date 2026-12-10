/** Types and pure helpers for the migration from the old Google Form. */
import { APPLICATION_TYPES, formType } from '../applications/form-config';

export type TabType = 'skip' | 'column' | string;

export interface MigrationTab {
  name: string;
  headers: string[];
  rows: number;
  /** The tab's headings changed since the plan was made. */
  changed: boolean;
  type: TabType;
  cols: string[];
  defaultStatus: string;
  /** For a tab holding several types: the column that says which, and what each value means. */
  typeCol?: number;
  typeValues?: string[];
  typeMap?: Record<string, string>;
}

export interface MigrationPlanView {
  sourceId: string;
  sourceName: string;
  stickersIssued: boolean;
  saved: boolean;
  tabs: MigrationTab[];
}

export interface MigrationTotals {
  rows?: number;
  imported: number;
  already?: number;
  skipped: number;
  ignored: number;
  files: number;
  filesFailed: number;
}

export interface MigrationProblem {
  tab: string;
  reason: string;
  rows: number[];
  count: number;
}

export interface MigrationState {
  lastRunAt?: string;
  doneAt?: string;
  archivedAt?: string;
}

export interface MigrationInfo {
  plan: MigrationPlanView | null;
  error: string;
  state: MigrationState;
  report: { tabs: Record<string, MigrationTotals>; problems: MigrationProblem[] };
}

export interface MigrationRunResult {
  done: boolean;
  dryRun: boolean;
  tabs: Record<string, MigrationTotals>;
  problems: MigrationProblem[];
}

export interface ArchiveResult {
  archivedAt: string;
  tabs: number;
  uploadsTrashed: number;
  trashFailed: number;
  name: string;
}

export const CORE_TARGETS = ['legacy', 'ignore', 'timestamp', 'email', 'name', 'mobile', 'flatNo', 'block', 'status', 'remarks'];

export interface TargetOption {
  value: string;
  /** i18n key, or a literal label when `literal` is set. */
  label: string;
  literal?: boolean;
}

/** Application types a tab can produce. */
export function tabTypes(tab: MigrationTab): string[] {
  if (tab.type === 'skip') return [];
  if (tab.type !== 'column') return [tab.type];
  const out: string[] = [];
  Object.values(tab.typeMap ?? {}).forEach((t) => {
    if (t !== 'skip' && !out.includes(t)) out.push(t);
  });
  return out;
}

/** What a column of this tab can fill. */
export function targetOptions(tab: MigrationTab): TargetOption[] {
  const types = tabTypes(tab);
  const many = types.length > 1;
  const opts: TargetOption[] = CORE_TARGETS.map((v) => ({ value: v, label: 'mig.t.' + v }));
  const seen = new Set<string>();
  types.forEach((t) => {
    const f = formType(t);
    if (!f) return;
    f.fields.forEach((x) => {
      if (seen.has('f:' + x.key)) return;
      seen.add('f:' + x.key);
      opts.push({ value: 'f:' + x.key, label: (many ? f.label + ': ' : '') + x.label, literal: true });
    });
    f.files.forEach((x) => {
      if (seen.has('file:' + x.key)) return;
      seen.add('file:' + x.key);
      opts.push({ value: 'file:' + x.key, label: (many ? f.label + ': ' : '') + x.label + ' (upload)', literal: true });
    });
  });
  opts.push({ value: 'file:any', label: 'mig.t.fileAny' });
  return opts;
}

export function statusOptions(tab: MigrationTab): string[] {
  const types = tabTypes(tab);
  return types.length === 1 && types[0] === 'issue' ? ['Pending', 'In Progress', 'Resolved', 'Rejected'] : ['Pending', 'Approved', 'Rejected'];
}

export const TYPE_CHOICES = (): string[] => ['skip', ...APPLICATION_TYPES, 'column'];

/** The plan in the shape migrationSavePlan expects. */
export function planPayload(plan: MigrationPlanView): { stickersIssued: boolean; tabs: Record<string, unknown> } {
  const tabs: Record<string, unknown> = {};
  plan.tabs.forEach((t) => {
    const entry: Record<string, unknown> = { type: t.type, cols: [...t.cols], defaultStatus: t.defaultStatus };
    if (t.type === 'column') {
      entry['typeCol'] = t.typeCol ?? -1;
      entry['typeMap'] = { ...(t.typeMap ?? {}) };
    }
    tabs[t.name] = entry;
  });
  return { stickersIssued: plan.stickersIssued, tabs };
}

/** Rows list for display: "3, 7, 9 and 12 more". */
export function rowList(p: MigrationProblem): { rows: string; more: number } {
  return { rows: p.rows.filter((r) => r > 0).join(', '), more: Math.max(0, p.count - p.rows.length) };
}

export function sumTotals(tabs: Record<string, MigrationTotals>): MigrationTotals {
  const out: MigrationTotals = { rows: 0, imported: 0, already: 0, skipped: 0, ignored: 0, files: 0, filesFailed: 0 };
  Object.values(tabs).forEach((t) => {
    out.rows! += t.rows ?? 0;
    out.imported += t.imported;
    out.already! += t.already ?? 0;
    out.skipped += t.skipped;
    out.ignored += t.ignored;
    out.files += t.files;
    out.filesFailed += t.filesFailed;
  });
  return out;
}

/** Checks the plan before saving; returns i18n keys with params for each problem. */
export function planProblems(plan: MigrationPlanView): { key: string; params: Record<string, string> }[] {
  const out: { key: string; params: Record<string, string> }[] = [];
  const importing = plan.tabs.filter((t) => t.type !== 'skip');
  if (!importing.length) out.push({ key: 'mig.err.noTab', params: {} });
  importing.forEach((t) => {
    if (!t.cols.includes('timestamp')) out.push({ key: 'mig.err.timestamp', params: { tab: t.name } });
    if (!t.cols.includes('flatNo')) out.push({ key: 'mig.err.flat', params: { tab: t.name } });
    if (t.type === 'column' && (t.typeCol === undefined || t.typeCol < 0)) out.push({ key: 'mig.err.typeCol', params: { tab: t.name } });
    const counts: Record<string, number> = {};
    t.cols.forEach((c) => {
      if (c !== 'legacy' && c !== 'ignore' && !c.startsWith('file:')) counts[c] = (counts[c] ?? 0) + 1;
    });
    Object.entries(counts).filter(([, n]) => n > 1).forEach(([c]) => out.push({ key: 'mig.err.twice', params: { tab: t.name, target: c } }));
  });
  return out;
}
