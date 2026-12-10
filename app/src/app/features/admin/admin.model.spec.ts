import { SettingsValues, SystemStatus, actionLabel, bytesText, changedSettings, cleanFilters, detailLines, istText, statusChecks } from './admin.model';

const saved: SettingsValues = {
  approvalRule: 'ANY',
  autoApproveResidents: true,
  liftDeposit: 3000,
  detailedEmails: true,
  ownerMonthly: 3000,
  tenantMonthly: 3500,
  yearlyDiscountMonths: 1,
  upiId: '',
  upiName: '',
  photoRetentionDays: 365,
  maxUploadMb: 2,
  appUrl: '',
};

function status(over: Partial<SystemStatus> = {}): SystemStatus {
  return {
    checkedAt: '2026-12-09T10:00:00.000Z',
    keys: { present: true, version: 'v1', backupShownAt: '2026-01-01T00:00:00.000Z' },
    spreadsheet: { private: true, tabs: [{ name: 'Users', ok: true, rows: 3, problem: '' }] },
    drive: { folderSet: true, private: true, documents: 2, bytes: 2048 },
    retention: { trigger: true, lastRun: { at: '2026-12-09T00:00:00.000Z', deleted: 1 }, days: 365 },
    email: { remainingToday: 90 },
    users: { total: 3, pending: 0, admins: 1 },
    audit: { entries: 10, notOkLast24h: 0, lastBackup: '2026-12-01T00:00:00.000Z' },
    ...over,
  };
}
const NOW = Date.parse('2026-12-09T12:00:00.000Z');

describe('admin model', () => {
  it('changedSettings returns only real changes, with numbers and trimmed address', () => {
    expect(changedSettings(saved, { ...saved })).toEqual({});
    const edited = { ...saved, liftDeposit: '3500' as unknown as number, appUrl: ' https://x.org/app/ ', detailedEmails: true };
    expect(changedSettings(saved, edited)).toEqual({ liftDeposit: 3500, appUrl: 'https://x.org/app' });
    expect(changedSettings(saved, { ...saved, approvalRule: 'BOTH' })).toEqual({ approvalRule: 'BOTH' });
  });

  it('cleanFilters drops empty values', () => {
    expect(cleanFilters({ action: '', appNo: ' AB-00001 ', email: undefined })).toEqual({ appNo: 'AB-00001' });
  });

  it('actionLabel and detailLines make entries readable', () => {
    expect(actionLabel('export_applications')).toBe('Export applications');
    expect(detailLines(null)).toEqual([]);
    expect(detailLines({ liftDeposit: { from: '3000', to: '4500' }, checked: 4 })).toEqual(['liftDeposit: 3000 → 4500', 'checked: 4']);
    expect(detailLines({ months: ['2026-04', '2026-05'] })).toEqual(['months: 2026-04, 2026-05']);
    expect(detailLines({ failed: [{ tab: 'Users' }] })).toEqual(['failed[1].tab: Users']);
    expect(detailLines('text')).toEqual(['text']);
  });

  it('statusChecks: healthy system is all ok', () => {
    const checks = statusChecks(status(), NOW);
    expect(checks.every((c) => c.level === 'ok')).toBeTrue();
    expect(checks.find((c) => c.id === 'retention')?.params).toEqual({ n: 1 });
  });

  it('statusChecks: problems first, then warnings', () => {
    const checks = statusChecks(status({
      spreadsheet: { private: false, tabs: [{ name: 'Dues', ok: false, rows: 0, problem: 'unexpected header row' }] },
      retention: { trigger: true, lastRun: { at: '2026-12-01T00:00:00.000Z', deleted: 0 }, days: 365 },
      users: { total: 3, pending: 2, admins: 1 },
      audit: { entries: 10, notOkLast24h: 3, lastBackup: '' },
    }), NOW);
    expect(checks[0].level).toBe('bad');
    expect(checks.filter((c) => c.level === 'bad').map((c) => c.id).sort()).toEqual(['sheetPrivate', 'tabs']);
    expect(checks.find((c) => c.id === 'tabs')?.params).toEqual({ tabs: 'Dues' });
    expect(checks.find((c) => c.id === 'retention')).toEqual(jasmine.objectContaining({ level: 'warn', key: 'sys.retention.stale', params: { days: 8 } }));
    expect(checks.find((c) => c.id === 'pending')?.level).toBe('warn');
    expect(checks.find((c) => c.id === 'backup')?.key).toBe('sys.backup.never');
    expect(checks.find((c) => c.id === 'failures')?.params).toEqual({ n: 3 });
    const order = checks.map((c) => c.level);
    expect(order.indexOf('ok')).toBeGreaterThan(order.lastIndexOf('warn'));
  });

  it('statusChecks: missing keys, folder and trigger', () => {
    const checks = statusChecks(status({
      keys: { present: false, version: 'v1', backupShownAt: '' },
      drive: { folderSet: false, private: false, documents: 0, bytes: 0 },
      retention: { trigger: false, lastRun: null, days: 365 },
    }), NOW);
    const by = (id: string) => checks.find((c) => c.id === id);
    expect(by('keys')?.level).toBe('bad');
    expect(by('keyBackup')?.level).toBe('warn');
    expect(by('folder')?.key).toBe('sys.folder.none');
    expect(by('retention')?.key).toBe('sys.retention.noTrigger');
  });

  it('formats bytes and IST times', () => {
    expect(bytesText(2048)).toBe('2 KB');
    expect(bytesText(5 * 1048576)).toBe('5.0 MB');
    expect(istText('2026-12-09T08:35:00.000Z')).toBe('9 Dec 2026, 14:05');
    expect(istText('')).toBe('');
  });
});
