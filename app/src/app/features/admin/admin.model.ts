/** Types and pure helpers for the admin screens (settings, audit log, system status). */

export type ApprovalRule = 'ANY' | 'BOTH';

export interface SettingsValues {
  approvalRule: ApprovalRule;
  autoApproveResidents: boolean;
  liftDeposit: number;
  detailedEmails: boolean;
  ownerMonthly: number;
  tenantMonthly: number;
  yearlyDiscountMonths: number;
  upiId: string;
  upiName: string;
  photoRetentionDays: number;
  maxUploadMb: number;
  appUrl: string;
}

export interface SettingsResponse {
  values: SettingsValues;
  defaultAppUrl: string;
  updatedAt: Record<string, string>;
  changed?: string[];
}

export type SettingKey = keyof SettingsValues;

/** Number limits; the server checks the same ranges. */
export const NUMBER_LIMITS: Partial<Record<SettingKey, { min: number; max: number }>> = {
  liftDeposit: { min: 0, max: 100000 },
  ownerMonthly: { min: 0, max: 1000000 },
  tenantMonthly: { min: 0, max: 1000000 },
  yearlyDiscountMonths: { min: 0, max: 11 },
  photoRetentionDays: { min: 30, max: 3650 },
  maxUploadMb: { min: 1, max: 2 },
};

export const APP_URL_PATTERN = /^https:\/\/[a-z0-9.-]+(:[0-9]{2,5})?(\/[^\s<>"']*)?$/i;

/** A UPI ID such as society@okaxis; the server checks the same pattern. */
export const UPI_ID_PATTERN = /^[A-Za-z0-9._-]{2,64}@[A-Za-z][A-Za-z0-9]{1,31}$/;

/** Only the settings whose value differs from the saved one. */
export function changedSettings(saved: SettingsValues, edited: SettingsValues): Partial<SettingsValues> {
  const out: Partial<Record<SettingKey, unknown>> = {};
  (Object.keys(saved) as SettingKey[]).forEach((key) => {
    let value: unknown = edited[key];
    if (key === 'appUrl') value = String(value ?? '').trim().replace(/\/+$/, '');
    if (key === 'upiId') value = String(value ?? '').trim();
    if (key === 'upiName') value = String(value ?? '').trim().replace(/\s+/g, ' ');
    if (typeof saved[key] === 'number') value = Number(value);
    if (value !== saved[key]) out[key] = value;
  });
  return out as Partial<SettingsValues>;
}

export interface AuditEntry {
  ts: string;
  actor: string;
  actorEmail: string;
  role: string;
  action: string;
  appNo: string;
  result: string;
  details: unknown;
}

export interface AuditPage {
  items: AuditEntry[];
  total: number;
  page: number;
  pageSize: number;
  actions: string[];
}

export interface AuditFilters {
  action?: string;
  appNo?: string;
  email?: string;
  result?: string;
  from?: string;
  to?: string;
}

/** Drops empty filters so the request only carries what was chosen. */
export function cleanFilters(f: AuditFilters): AuditFilters {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(f)) {
    const t = typeof v === 'string' ? v.trim() : '';
    if (t) out[k] = t;
  }
  return out as AuditFilters;
}

/** "export_applications" -> "Export applications". */
export function actionLabel(action: string): string {
  const s = action.replace(/_/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Flattens audit details into readable "key: value" lines. */
export function detailLines(details: unknown, prefix = ''): string[] {
  if (details === null || details === undefined || details === '') return [];
  if (typeof details !== 'object') return [prefix ? `${prefix}: ${String(details)}` : String(details)];
  if (Array.isArray(details)) {
    if (details.every((d) => d === null || typeof d !== 'object')) {
      return [`${prefix || 'items'}: ${details.join(', ')}`];
    }
    return details.flatMap((d, i) => detailLines(d, `${prefix}[${i + 1}]`));
  }
  const obj = details as Record<string, unknown>;
  const keys = Object.keys(obj);
  if (keys.length === 2 && 'from' in obj && 'to' in obj) {
    return [`${prefix}: ${String(obj['from'])} → ${String(obj['to'])}`];
  }
  return keys.flatMap((k) => detailLines(obj[k], prefix ? `${prefix}.${k}` : k));
}

export interface SheetTab {
  name: string;
  ok: boolean;
  /** Not created yet (made on first use). */
  missing?: boolean;
  rows: number;
  problem: string;
}

export interface SystemStatus {
  checkedAt: string;
  keys: { present: boolean; version: string; backupShownAt: string };
  spreadsheet: { private: boolean; tabs: SheetTab[] };
  drive: { folderSet: boolean; private: boolean; documents: number; bytes: number };
  retention: { trigger: boolean; lastRun: { at: string; deleted: number } | null; days: number };
  email: { remainingToday: number };
  users: { total: number; pending: number; admins: number };
  audit: { entries: number; notOkLast24h: number; lastBackup: string };
}

export interface IntegrityFailure {
  tab: string;
  row: number;
  id: string;
  /** Plain columns of a failed maintenance payment, as they are now in the Sheet. */
  dues?: { flatNo: string; fy: string; months: string[]; amount: number; status: string };
  /** Set in the app once the admin repaired it. */
  repaired?: 'review' | 'void';
}

export interface IntegrityResult {
  checked: number;
  failed: IntegrityFailure[];
  checkedAt: string;
}

export type CheckLevel = 'ok' | 'warn' | 'bad';

export interface Check {
  id: string;
  level: CheckLevel;
  /** i18n key and params for the line. */
  key: string;
  params?: Record<string, string | number>;
}

const DAY = 86400000;

/** Turns the status into a list of checks, worst first. `now` is for tests. */
export function statusChecks(s: SystemStatus, now = Date.now()): Check[] {
  const checks: Check[] = [];
  checks.push(s.keys.present
    ? { id: 'keys', level: 'ok', key: 'sys.keys.ok', params: { v: s.keys.version } }
    : { id: 'keys', level: 'bad', key: 'sys.keys.bad' });
  if (!s.keys.backupShownAt) checks.push({ id: 'keyBackup', level: 'warn', key: 'sys.keyBackup.none' });
  checks.push({ id: 'sheetPrivate', level: s.spreadsheet.private ? 'ok' : 'bad', key: s.spreadsheet.private ? 'sys.sheet.private' : 'sys.sheet.shared' });
  const badTabs = s.spreadsheet.tabs.filter((t) => !t.ok);
  checks.push(badTabs.length
    ? { id: 'tabs', level: 'bad', key: 'sys.tabs.bad', params: { tabs: badTabs.map((t) => t.name).join(', ') } }
    : { id: 'tabs', level: 'ok', key: 'sys.tabs.ok', params: { n: s.spreadsheet.tabs.length } });
  if (!s.drive.folderSet) {
    checks.push({ id: 'folder', level: 'bad', key: 'sys.folder.none' });
  } else {
    checks.push({ id: 'folder', level: s.drive.private ? 'ok' : 'bad', key: s.drive.private ? 'sys.folder.private' : 'sys.folder.shared' });
  }
  if (!s.retention.trigger) {
    checks.push({ id: 'retention', level: 'warn', key: 'sys.retention.noTrigger' });
  } else if (!s.retention.lastRun) {
    checks.push({ id: 'retention', level: 'warn', key: 'sys.retention.never' });
  } else {
    const age = now - Date.parse(s.retention.lastRun.at);
    checks.push(age > 3 * DAY
      ? { id: 'retention', level: 'warn', key: 'sys.retention.stale', params: { days: Math.floor(age / DAY) } }
      : { id: 'retention', level: 'ok', key: 'sys.retention.ok', params: { n: s.retention.lastRun.deleted } });
  }
  checks.push({ id: 'mail', level: s.email.remainingToday < 10 ? 'warn' : 'ok', key: 'sys.mail', params: { n: s.email.remainingToday } });
  checks.push(s.users.admins < 1
    ? { id: 'admins', level: 'bad', key: 'sys.admins.none' }
    : { id: 'admins', level: 'ok', key: 'sys.admins', params: { n: s.users.admins } });
  if (s.users.pending) checks.push({ id: 'pending', level: 'warn', key: 'sys.pending', params: { n: s.users.pending } });
  if (!s.audit.lastBackup) {
    checks.push({ id: 'backup', level: 'warn', key: 'sys.backup.never' });
  } else {
    const age = Math.floor((now - Date.parse(s.audit.lastBackup)) / DAY);
    checks.push({ id: 'backup', level: age > 31 ? 'warn' : 'ok', key: 'sys.backup.age', params: { days: age } });
  }
  if (s.audit.notOkLast24h) checks.push({ id: 'failures', level: 'warn', key: 'sys.failures', params: { n: s.audit.notOkLast24h } });
  const rank: Record<CheckLevel, number> = { bad: 0, warn: 1, ok: 2 };
  return checks.sort((a, b) => rank[a.level] - rank[b.level]);
}

export function bytesText(bytes: number): string {
  if (bytes >= 1073741824) return `${(bytes / 1073741824).toFixed(1)} GB`;
  if (bytes >= 1048576) return `${(bytes / 1048576).toFixed(1)} MB`;
  return `${Math.round(bytes / 1024)} KB`;
}

/** IST date and time for display, e.g. "9 Dec 2026, 14:05". */
export function istText(iso: string): string {
  if (!iso) return '';
  const d = new Date(Date.parse(iso) + 330 * 60000);
  if (isNaN(d.getTime())) return iso;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCDate()} ${months[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}
